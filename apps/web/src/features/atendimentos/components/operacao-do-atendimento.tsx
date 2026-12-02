"use client";

import { AVISO_ENCAIXE_COM_RISCO, ROTULO_STATUS_AGENDAMENTO, formatarDuracaoMinutos, instanteDoHorarioLocal, minutosDoDia, rotuloData, type Agendamento, type DetalheAgendamento, type FormaPagamentoCliente, type HistoricoCliente, type ObservacaoInterna, type PapelNoAgendamento } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { avisar } from "@/components/ui/avisos";
import { Aviso, Botao, Carregando, CampoTexto, CampoTextoLongo } from "@/components/ui/primitivos";
import { buscarAgenda } from "@/features/agenda/lib/api-agenda";
import { buscarEquipePublica } from "@/features/equipe/lib/api-equipe";
import { FinanceiroDoAtendimento, PainelConcluir, PainelDesconto } from "@/features/financeiro/components/financeiro-do-atendimento";
import { formatarPrecoCentavos, interpretarPrecoDigitado } from "@/features/produtos/lib/precos";
import { adicionarExtra, adicionarObservacao, antecipar, avisarAtraso, avisarQueCheguei, historicoDoCliente, iniciarAtendimento, listarObservacoes, portaDoPapel, registrarChegada, responderExtra, responderOferta, trocarProfissional, type Porta } from "../lib/api-atendimentos";
import { AVISO_DA_ACAO, ROTULO_ACAO_PRINCIPAL, acaoPrincipal, horaValida, textoAtraso, type AcaoPrincipal } from "../lib/apresentacao-atendimento";

type Painel = "extra" | "antecipar" | "trocar" | "observacoes" | "historico" | "desconto" | "concluir";

/** A próxima ação do dia, de um toque. `concluir` sai pela rota antiga de sempre. */
export function executarAcaoPrincipal(acao: AcaoPrincipal, papel: PapelNoAgendamento, id: string, concluir: () => Promise<{ ok: true; dados: DetalheAgendamento } | { ok: false; mensagem: string }>) {
  const porta = portaDoPapel(papel);
  if (acao === "cheguei") return avisarQueCheguei(id);
  if (acao === "registrar_chegada") return registrarChegada(porta, id);
  if (acao === "iniciar") return iniciarAtendimento(porta, id);
  return concluir();
}

/**
 * A OPERAÇÃO dentro da folha do agendamento: em que etapa está, UMA ação principal e, sob "Mais", o que é
 * eventual. Sem caixas de confirmação para o que é rotina: só o risco ao próximo cliente pede uma decisão.
 */
export function OperacaoDoAtendimento({ papel, agendamento, adotar, concluir, aoAgendarRetorno }: { papel: PapelNoAgendamento; agendamento: Agendamento; adotar: (novo: DetalheAgendamento, aviso: string) => void; concluir: (formaPagamento?: FormaPagamentoCliente) => Promise<{ ok: true; dados: DetalheAgendamento } | { ok: false; mensagem: string }>; aoAgendarRetorno: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  const [painel, setPainel] = useState<Painel | null>(null);
  const [mais, setMais] = useState(false);
  const operacao = agendamento.operacao;
  if (!operacao) return null;

  const porta = portaDoPapel(papel);
  const principal = acaoPrincipal(agendamento);
  const atraso = textoAtraso(operacao.atrasoMinutos, papel);
  const cliente = papel === "cliente";
  const quemAdministra = !cliente;
  const podeExtra = operacao.acoes.includes("servico_extra");
  const podeAntecipar = operacao.acoes.includes("antecipar");
  const podeTrocar = operacao.acoes.includes("trocar_profissional");
  const emAberto = agendamento.status === "confirmado";

  async function executar(promessa: Promise<{ ok: true; dados: DetalheAgendamento } | { ok: false; mensagem: string }>, aviso: string) {
    setOcupado(true);
    const resposta = await promessa;
    setOcupado(false);
    if (!resposta.ok) return avisar.erro(resposta.mensagem);
    setPainel(null);
    adotar(resposta.dados, aviso);
  }

  if (painel) {
    // Feito: fecha o painel e mostra o atendimento atualizado.
    const aoFeito = (novo: DetalheAgendamento, aviso: string) => {
      setPainel(null);
      adotar(novo, aviso);
    };
    return (
      <div data-painel-operacao={painel} className="flex flex-col gap-3 rounded-jaa-compacto border border-borda p-3">
        {painel === "extra" && <PainelExtra papel={papel} agendamento={agendamento} aoFeito={aoFeito} aoFechar={() => setPainel(null)} />}
        {painel === "antecipar" && <PainelAntecipar porta={porta} agendamento={agendamento} aoFeito={aoFeito} aoFechar={() => setPainel(null)} />}
        {painel === "trocar" && <PainelTrocar agendamento={agendamento} aoFeito={aoFeito} aoFechar={() => setPainel(null)} />}
        {painel === "observacoes" && <PainelObservacoes porta={porta} agendamentoId={agendamento.id} aoFechar={() => setPainel(null)} />}
        {painel === "historico" && <PainelHistorico porta={porta} clienteId={agendamento.cliente.identidadeId} aoFechar={() => setPainel(null)} />}
        {painel === "desconto" && <PainelDesconto porta={porta} agendamento={agendamento} aoFeito={aoFeito} aoFechar={() => setPainel(null)} />}
        {painel === "concluir" && <PainelConcluir agendamento={agendamento} concluir={concluir} aoFeito={aoFeito} aoFechar={() => setPainel(null)} />}
      </div>
    );
  }

  const pendente = operacao.ofertaPendente;
  const extrasPendentes = operacao.extras.filter((extra) => extra.situacao === "pendente");
  const autorizados = operacao.extras.filter((extra) => extra.situacao === "autorizado");

  return (
    <div data-operacao-atendimento data-etapa={operacao.etapa} className="flex flex-col gap-3">
      {atraso && <p data-atraso className="text-sm text-aviso">{atraso}</p>}

      {operacao.encaixe && quemAdministra && <p className="text-xs text-conteudo-suave">Encaixe{operacao.riscoAceito ? " · com risco de atrasar o próximo" : ""}</p>}
      {operacao.profissionalOriginal && <p className="text-xs text-conteudo-suave">Marcado originalmente com {operacao.profissionalOriginal}.</p>}

      {pendente && cliente && (
        <div data-oferta-cliente className="flex flex-col gap-2 rounded-jaa-compacto border border-marca bg-marca-suave p-3">
          <p className="text-sm text-conteudo">{pendente.tipo === "antecipar" ? `Seu atendimento pode ser às ${pendente.novaHora}. Quer antecipar?` : `Pode ser com ${pendente.profissionalNome}?`}</p>
          <div className="flex flex-wrap gap-2">
            <Botao data-aceitar-oferta disabled={ocupado} onClick={() => void executar(responderOferta(agendamento.id, pendente.id, true), "Combinado")}>
              {pendente.tipo === "antecipar" ? "Antecipar" : "Pode ser"}
            </Botao>
            <Botao aparencia="secundario" disabled={ocupado} onClick={() => void executar(responderOferta(agendamento.id, pendente.id, false), "Mantido como estava")}>
              Manter como está
            </Botao>
          </div>
        </div>
      )}
      {pendente && quemAdministra && <p data-oferta-aguardando className="text-sm text-conteudo-suave">Aguardando o cliente responder: {pendente.tipo === "antecipar" ? `antecipar para ${pendente.novaHora}` : `atender com ${pendente.profissionalNome}`}.</p>}

      {extrasPendentes.map((extra) =>
        cliente ? (
          <div key={extra.id} data-extra-cliente className="flex flex-col gap-2 rounded-jaa-compacto border border-marca bg-marca-suave p-3">
            <p className="text-sm text-conteudo">
              Adicionar {extra.nome} por {formatarPrecoCentavos(extra.precoCentavos)}?
            </p>
            <div className="flex flex-wrap gap-2">
              <Botao data-autorizar-extra disabled={ocupado} onClick={() => void executar(responderExtra(agendamento.id, extra.id, true), "Serviço adicionado")}>
                Autorizar
              </Botao>
              <Botao aparencia="secundario" disabled={ocupado} onClick={() => void executar(responderExtra(agendamento.id, extra.id, false), "Serviço recusado")}>
                Agora não
              </Botao>
            </div>
          </div>
        ) : (
          <p key={extra.id} className="text-sm text-conteudo-suave">
            {extra.nome}: aguardando o cliente autorizar.
          </p>
        ),
      )}

      {autorizados.length > 0 && (
        <dl data-extras className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
          {autorizados.map((extra) => (
            <div key={extra.id} className="contents">
              <dt className="text-conteudo-suave">+ {extra.nome}</dt>
              <dd className="text-conteudo">{formatarPrecoCentavos(extra.precoCentavos)}</dd>
            </div>
          ))}
          <dt className="font-semibold text-conteudo">Total</dt>
          <dd className="font-semibold text-conteudo">{formatarPrecoCentavos(operacao.totalCentavos)}</dd>
        </dl>
      )}

      <FinanceiroDoAtendimento porta={porta} papel={papel} agendamento={agendamento} ocupado={ocupado} executar={executar} />

      {operacao.motivoCancelamento && <p className="text-sm text-conteudo-suave">Motivo: {operacao.motivoCancelamento}</p>}

      {principal && (
        <Botao data-acao-principal={principal} larguraTotal carregando={ocupado} textoCarregando="Registrando…" onClick={() => (principal === "concluir" && operacao.financeiro ? setPainel("concluir") : void executar(executarAcaoPrincipal(principal, papel, agendamento.id, () => concluir()), AVISO_DA_ACAO[principal]))}>
          {ROTULO_ACAO_PRINCIPAL[principal]}
        </Botao>
      )}

      {operacao.acoes.includes("agendar_retorno") && (
        <Botao data-agendar-retorno aparencia="secundario" larguraTotal onClick={aoAgendarRetorno}>
          Agendar retorno
        </Botao>
      )}

      {quemAdministra && (
        <div className="flex flex-col gap-2">
          <button type="button" aria-expanded={mais} data-mais-operacao onClick={() => setMais((atual) => !atual)} className="min-h-11 self-start text-sm font-medium text-marca sm:min-h-9">
            {mais ? "Menos opções" : "Mais opções"}
          </button>
          {mais && (
            <div className="flex flex-wrap gap-2">
              {podeExtra && <AcaoMenor rotulo="Serviço extra" dado="extra" aoTocar={() => setPainel("extra")} />}
              {operacao.financeiro?.podeConcederDesconto && <AcaoMenor rotulo="Desconto" dado="desconto" aoTocar={() => setPainel("desconto")} />}
              {podeAntecipar && <AcaoMenor rotulo="Antecipar" dado="antecipar" aoTocar={() => setPainel("antecipar")} />}
              {podeTrocar && <AcaoMenor rotulo="Trocar profissional" dado="trocar" aoTocar={() => setPainel("trocar")} />}
              {/* Cliente sem conta não tem como receber aviso nem tem histórico no Jaaa. */}
              {emAberto && operacao.etapa !== "em_atendimento" && !agendamento.clienteExterno && <AcaoMenor rotulo="Avisar atraso" dado="avisar-atraso" aoTocar={() => void executar(avisarAtraso(porta, agendamento.id), "Cliente avisado")} />}
              <AcaoMenor rotulo="Observações" dado="observacoes" aoTocar={() => setPainel("observacoes")} />
              {!agendamento.clienteExterno && <AcaoMenor rotulo="Histórico do cliente" dado="historico" aoTocar={() => setPainel("historico")} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AcaoMenor({ rotulo, dado, aoTocar }: { rotulo: string; dado: string; aoTocar: () => void }) {
  return (
    <button type="button" data-acao-menor={dado} onClick={aoTocar} className="inline-flex min-h-11 items-center rounded-full border border-borda px-3 text-sm font-medium text-conteudo hover:bg-realce sm:min-h-9">
      {rotulo}
    </button>
  );
}

function Voltar({ aoFechar }: { aoFechar: () => void }) {
  return (
    <Botao aparencia="discreto" onClick={aoFechar}>
      Voltar
    </Botao>
  );
}

type OpcaoExtra = { id: string; nome: string; precoCentavos: number; duracaoMinutos: number };

/** Mesmo profissional: as ofertas dele nesta empresa, ou os serviços da própria agenda. */
function PainelExtra({ papel, agendamento, aoFeito, aoFechar }: { papel: PapelNoAgendamento; agendamento: Agendamento; aoFeito: (novo: DetalheAgendamento, aviso: string) => void; aoFechar: () => void }) {
  const [opcoes, setOpcoes] = useState<OpcaoExtra[] | null>(null);
  const [escolhida, setEscolhida] = useState<OpcaoExtra | null>(null);
  const [valor, setValor] = useState("");
  const [risco, setRisco] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const porta = portaDoPapel(papel);
  const empresaId = agendamento.empresa?.identidadeId ?? null;
  const profissionalId = agendamento.profissional.identidadeId;

  useEffect(() => {
    let ativo = true;
    const buscar: Promise<OpcaoExtra[]> = empresaId
      ? buscarEquipePublica(empresaId).then((resposta) => (resposta.ok ? (resposta.dados.profissionais.find((pessoa) => pessoa.identidadeId === profissionalId)?.ofertas ?? []) : []))
      : buscarAgenda().then((resposta) => (resposta.ok ? (resposta.dados.agenda?.atividades.flatMap((atividade) => atividade.servicosOferecidos.filter((servico) => servico.ativo)) ?? []) : []));
    void buscar.then((lista) => {
      if (ativo) setOpcoes(lista);
    });
    return () => {
      ativo = false;
    };
  }, [empresaId, profissionalId]);

  async function enviar(autorizacao: "presencial" | "pedir", aceitarRisco: boolean) {
    if (!escolhida) return;
    const reais = valor.trim() ? interpretarPrecoDigitado(valor) : null;
    if (valor.trim() && (reais === null || reais < 1)) return setErro("Informe um valor válido.");
    setOcupado(true);
    setErro(null);
    const resposta = await adicionarExtra(porta, agendamento.id, { servicoId: escolhida.id, autorizacao, ...(reais ? { precoCentavos: reais } : {}), ...(aceitarRisco ? { aceitarRisco } : {}) });
    setOcupado(false);
    if (resposta.ok) return aoFeito(resposta.dados, autorizacao === "presencial" ? "Serviço adicionado" : "Pedido enviado ao cliente");
    if (resposta.codigo === "ENCAIXE_COM_RISCO") return setRisco(true);
    setErro(resposta.mensagem);
  }

  return (
    <>
      <h3 className="text-sm font-bold text-conteudo">Serviço extra</h3>
      <p className="text-xs text-conteudo-suave">Com o mesmo profissional. Com outro, marque outro atendimento.</p>
      {!opcoes && <Carregando />}
      {opcoes?.length === 0 && <p className="text-sm text-conteudo-suave">Nenhum outro serviço disponível.</p>}
      {opcoes && opcoes.length > 0 && !escolhida && (
        <ul className="flex flex-col divide-y divide-borda rounded-jaa-compacto border border-borda">
          {opcoes.map((opcao) => (
            <li key={opcao.id}>
              <button type="button" data-extra-opcao={opcao.nome} onClick={() => setEscolhida(opcao)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-realce">
                <span className="text-conteudo">{opcao.nome}</span>
                <span className="shrink-0 text-conteudo-suave">
                  {formatarPrecoCentavos(opcao.precoCentavos)} · {formatarDuracaoMinutos(opcao.duracaoMinutos)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {escolhida && (
        <>
          <p className="text-sm text-conteudo">
            <span className="font-semibold">{escolhida.nome}</span> · {formatarDuracaoMinutos(escolhida.duracaoMinutos)}
          </p>
          <CampoTexto id="valor-extra" rotulo="Valor (opcional)" inputMode="decimal" placeholder={(escolhida.precoCentavos / 100).toFixed(2).replace(".", ",")} value={valor} onChange={(evento) => setValor(evento.target.value)} />
          {risco && <Aviso tom="atencao">{AVISO_ENCAIXE_COM_RISCO}</Aviso>}
          {erro && <Aviso tom="erro">{erro}</Aviso>}
          <div className="flex flex-wrap gap-2">
            <Botao data-extra-presencial carregando={ocupado} onClick={() => void enviar("presencial", risco)}>
              {risco ? "Adicionar mesmo assim" : "Cliente autorizou aqui"}
            </Botao>
            <Botao data-extra-pedir aparencia="secundario" disabled={ocupado} onClick={() => void enviar("pedir", risco)}>
              Pedir pelo Jaaa
            </Botao>
          </div>
        </>
      )}
      <div>
        <Voltar aoFechar={aoFechar} />
      </div>
    </>
  );
}

function PainelAntecipar({ porta, agendamento, aoFeito, aoFechar }: { porta: Porta; agendamento: Agendamento; aoFeito: (novo: DetalheAgendamento, aviso: string) => void; aoFechar: () => void }) {
  const [hora, setHora] = useState("");
  const [presencial, setPresencial] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar(inicio: string) {
    setOcupado(true);
    setErro(null);
    const resposta = await antecipar(porta, agendamento.id, inicio, presencial);
    setOcupado(false);
    if (resposta.ok) aoFeito(resposta.dados, resposta.dados.agendamento.operacao?.ofertaPendente ? "Oferta enviada ao cliente" : "Horário antecipado");
    else setErro(resposta.mensagem);
  }

  const noDia = horaValida(hora) ? instanteDoHorarioLocal(agendamento.data, minutosDoDia(hora), agendamento.fusoHorario).toISOString() : null;
  return (
    <>
      <h3 className="text-sm font-bold text-conteudo">Antecipar</h3>
      <p className="text-xs text-conteudo-suave">Sem o cliente aqui, ele recebe a oferta e decide. O horário dele só muda se aceitar.</p>
      <CampoTexto id="hora-antecipar" rotulo="Novo horário" type="time" value={hora} onChange={(evento) => setHora(evento.target.value)} />
      <label className="flex min-h-11 items-center gap-2 text-sm text-conteudo sm:min-h-9">
        <input type="checkbox" checked={presencial} onChange={(evento) => setPresencial(evento.target.checked)} /> O cliente está aqui e concordou
      </label>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <div className="flex flex-wrap gap-2">
        <Botao data-confirmar-antecipar disabled={!noDia} carregando={ocupado} onClick={() => noDia && void enviar(noDia)}>
          Antecipar
        </Botao>
        <Voltar aoFechar={aoFechar} />
      </div>
    </>
  );
}

function PainelTrocar({ agendamento, aoFeito, aoFechar }: { agendamento: Agendamento; aoFeito: (novo: DetalheAgendamento, aviso: string) => void; aoFechar: () => void }) {
  const [opcoes, setOpcoes] = useState<Array<{ vinculoId: string; nome: string }> | null>(null);
  const [presencial, setPresencial] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const empresaId = agendamento.empresa?.identidadeId ?? null;
  const servicoNome = agendamento.servico.nome;
  const atual = agendamento.profissional.identidadeId;
  const aceitaOutro = agendamento.operacao?.aceitaOutroProfissional ?? false;

  useEffect(() => {
    if (!empresaId) return;
    let ativo = true;
    void buscarEquipePublica(empresaId).then((resposta) => {
      if (!ativo) return;
      const doServico = resposta.ok ? resposta.dados.servicos.filter((servico) => servico.nome === servicoNome).flatMap((servico) => servico.ofertas) : [];
      setOpcoes(doServico.filter((oferta) => oferta.profissional.identidadeId !== atual).map((oferta) => ({ vinculoId: oferta.vinculoId, nome: oferta.profissional.nomeExibicao })));
    });
    return () => {
      ativo = false;
    };
  }, [empresaId, servicoNome, atual]);

  async function trocar(vinculoId: string) {
    setOcupado(true);
    setErro(null);
    const resposta = await trocarProfissional(agendamento.id, vinculoId, presencial);
    setOcupado(false);
    if (resposta.ok) aoFeito(resposta.dados, resposta.dados.agendamento.operacao?.ofertaPendente ? "Pedido enviado ao cliente" : "Profissional trocado");
    else setErro(resposta.mensagem);
  }

  return (
    <>
      <h3 className="text-sm font-bold text-conteudo">Trocar profissional</h3>
      <p className="text-xs text-conteudo-suave">{aceitaOutro ? "O cliente aceita qualquer profissional." : "O cliente escolheu este profissional: a troca precisa do aceite dele."}</p>
      {!opcoes && <Carregando />}
      {opcoes?.length === 0 && <p className="text-sm text-conteudo-suave">Nenhum outro profissional faz este serviço.</p>}
      {!aceitaOutro && opcoes && opcoes.length > 0 && (
        <label className="flex min-h-11 items-center gap-2 text-sm text-conteudo sm:min-h-9">
          <input type="checkbox" checked={presencial} onChange={(evento) => setPresencial(evento.target.checked)} /> O cliente está aqui e concordou
        </label>
      )}
      {opcoes?.map((opcao) => (
        <Botao key={opcao.vinculoId} data-trocar-para={opcao.nome} aparencia="secundario" larguraTotal disabled={ocupado} onClick={() => void trocar(opcao.vinculoId)}>
          Atender com {opcao.nome}
        </Botao>
      ))}
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <div>
        <Voltar aoFechar={aoFechar} />
      </div>
    </>
  );
}

function PainelObservacoes({ porta, agendamentoId, aoFechar }: { porta: Porta; agendamentoId: string; aoFechar: () => void }) {
  const [itens, setItens] = useState<ObservacaoInterna[] | null>(null);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    void listarObservacoes(porta, agendamentoId).then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) setItens(resposta.dados.itens);
      else setErro(resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [porta, agendamentoId]);

  async function salvar() {
    setOcupado(true);
    const resposta = await adicionarObservacao(porta, agendamentoId, texto);
    setOcupado(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    setItens(resposta.dados.itens);
    setTexto("");
    setErro(null);
  }

  return (
    <>
      <h3 className="text-sm font-bold text-conteudo">Observações internas</h3>
      <p className="text-xs text-conteudo-suave">O cliente não vê.</p>
      {!itens && !erro && <Carregando />}
      {itens?.map((nota) => (
        <p key={nota.id} className="whitespace-pre-line text-sm text-conteudo [overflow-wrap:anywhere]">
          {nota.texto}
        </p>
      ))}
      <CampoTextoLongo id="nova-observacao" rotulo="Nova observação" maxLength={500} value={texto} onChange={(evento) => setTexto(evento.target.value)} />
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <div className="flex flex-wrap gap-2">
        <Botao data-salvar-observacao disabled={!texto.trim()} carregando={ocupado} onClick={() => void salvar()}>
          Salvar
        </Botao>
        <Voltar aoFechar={aoFechar} />
      </div>
    </>
  );
}

function PainelHistorico({ porta, clienteId, aoFechar }: { porta: Porta; clienteId: string; aoFechar: () => void }) {
  const [paginas, setPaginas] = useState<HistoricoCliente | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    void historicoDoCliente(porta, clienteId, 0).then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) setPaginas(resposta.dados);
      else setErro(resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [porta, clienteId]);

  async function maisItens() {
    if (!paginas) return;
    const resposta = await historicoDoCliente(porta, clienteId, paginas.pagina + 1);
    if (resposta.ok) setPaginas({ ...resposta.dados, itens: [...paginas.itens, ...resposta.dados.itens] });
    else setErro(resposta.mensagem);
  }

  return (
    <>
      <h3 className="text-sm font-bold text-conteudo">Histórico do cliente</h3>
      <p className="text-xs text-conteudo-suave">Só os atendimentos dele com você.</p>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!paginas && !erro && <Carregando />}
      <ul data-historico-cliente className="flex flex-col gap-2">
        {paginas?.itens.map(({ agendamento, observacoes }) => (
          <li key={agendamento.id} className="flex flex-col gap-0.5 border-l-2 border-borda pl-3 text-sm">
            <span className="text-conteudo">
              {rotuloData(agendamento.data)} · {agendamento.hora} · {agendamento.servico.nome}
            </span>
            <span className="text-xs text-conteudo-suave">
              {ROTULO_STATUS_AGENDAMENTO[agendamento.status]} · com {agendamento.profissional.nomeExibicao}
            </span>
            {observacoes.map((nota) => (
              <span key={nota.id} className="whitespace-pre-line text-xs text-conteudo-suave [overflow-wrap:anywhere]">
                “{nota.texto}”
              </span>
            ))}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {paginas?.temMais && (
          <Botao aparencia="secundario" onClick={() => void maisItens()}>
            Ver mais
          </Botao>
        )}
        <Voltar aoFechar={aoFechar} />
      </div>
    </>
  );
}
