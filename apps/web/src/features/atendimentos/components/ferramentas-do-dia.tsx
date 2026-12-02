"use client";

import { AVISO_ENCAIXE_COM_RISCO, formatarDuracaoMinutos, rotuloData, type AnaliseEncaixe, type Agendamento, type EntradaFila, type MinhaEntradaFila } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { avisar } from "@/components/ui/avisos";
import { Folha } from "@/components/ui/folha";
import { Aviso, Botao, Carregando, CampoSelecao, CampoTexto, EstadoVazio, Secao } from "@/components/ui/primitivos";
import { buscarAgenda } from "@/features/agenda/lib/api-agenda";
import { EscolherCliente } from "@/features/agendar/components/escolher-cliente";
import { IdentificarCliente } from "@/features/agendar/components/identificar-cliente";
import type { ClienteEscolhido } from "@/features/agendar/lib/agendar-cliente";
import type { ClienteDoAgendar } from "@/features/agendar/lib/fluxo-agendar";
import { buscarEquipePublica } from "@/features/equipe/lib/api-equipe";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { adicionarNaFila, analisarEncaixe, atenderDaFila, chamarProximo, minhasFilas, painelDaFila, pularDaFila, registrarEncaixe, registrarImprevisto, sairDaFila, trocarMinhaFila, trocarNaFila, type Porta } from "../lib/api-atendimentos";
import { ROTULO_SITUACAO_FILA_ESPERA } from "../lib/apresentacao-atendimento";

/** O que pode ser marcado na hora: as ofertas vigentes da empresa, ou os serviços da própria agenda. */
export type OpcaoDoDia = { id: string; servicoId: string; nome: string; profissional: string | null; vinculoId: string | null; precoCentavos: number; duracaoMinutos: number };

async function carregarOpcoes(empresaIdentidadeId: string | null): Promise<OpcaoDoDia[]> {
  if (empresaIdentidadeId) {
    const resposta = await buscarEquipePublica(empresaIdentidadeId);
    if (!resposta.ok) return [];
    return resposta.dados.servicos.flatMap((servico) =>
      servico.ofertas.map((oferta) => ({ id: oferta.id, servicoId: oferta.servicoId, nome: oferta.nome, profissional: oferta.profissional.nomeExibicao, vinculoId: oferta.vinculoId, precoCentavos: oferta.precoCentavos, duracaoMinutos: oferta.duracaoMinutos })),
    );
  }
  const resposta = await buscarAgenda();
  if (!resposta.ok) return [];
  return (resposta.dados.agenda?.atividades ?? []).flatMap((atividade) =>
    atividade.servicosOferecidos.filter((servico) => servico.ativo).map((servico) => ({ id: servico.id, servicoId: servico.id, nome: servico.nome, profissional: null, vinculoId: null, precoCentavos: servico.precoCentavos, duracaoMinutos: servico.duracaoMinutos })),
  );
}

function useOpcoesDoDia(empresaIdentidadeId: string | null) {
  const [opcoes, setOpcoes] = useState<OpcaoDoDia[] | null>(null);
  useEffect(() => {
    let ativo = true;
    void carregarOpcoes(empresaIdentidadeId).then((lista) => {
      if (ativo) setOpcoes(lista);
    });
    return () => {
      ativo = false;
    };
  }, [empresaIdentidadeId]);
  return opcoes;
}

function ListaDeOpcoes({ opcoes, aoEscolher }: { opcoes: OpcaoDoDia[] | null; aoEscolher: (opcao: OpcaoDoDia) => void }) {
  if (!opcoes) return <Carregando />;
  if (opcoes.length === 0) return <p className="text-sm text-conteudo-suave">Nenhum serviço disponível.</p>;
  return (
    <ul className="flex flex-col divide-y divide-borda rounded-jaa-compacto border border-borda" aria-label="Serviços">
      {opcoes.map((opcao) => (
        <li key={opcao.id}>
          <button type="button" data-opcao-do-dia={opcao.nome} onClick={() => aoEscolher(opcao)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-realce">
            <span className="min-w-0 text-conteudo">
              {opcao.nome}
              {opcao.profissional && <span className="text-conteudo-suave"> com {opcao.profissional}</span>}
            </span>
            <span className="shrink-0 text-conteudo-suave">
              {formatarPrecoCentavos(opcao.precoCentavos)} · {formatarDuracaoMinutos(opcao.duracaoMinutos)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * ENCAIXAR agora: cliente → serviço → o Jaaa diz se cabe. Cabe: confirma e pronto. Pode atrasar o próximo:
 * o aviso aparece e quem administra decide. O cliente tem conta no Jaaa OU não (só nome e telefone; nenhuma
 * identidade é inventada).
 */
export function FluxoEncaixe({ porta, empresaIdentidadeId, euIdentidadeId, aoFechar, aoCriar }: { porta: Porta; empresaIdentidadeId: string | null; euIdentidadeId: string; aoFechar: () => void; aoCriar: (agendamento: Agendamento) => void }) {
  const opcoes = useOpcoesDoDia(empresaIdentidadeId);
  // Com conta (Contatos/busca) OU sem conta (só nome e telefone): quem chegou sem hora marcada nem sempre tem Jaaa.
  const [cliente, setCliente] = useState<ClienteEscolhido | null>(null);
  const [escolha, setEscolha] = useState<ClienteEscolhido | null>(null);
  const [opcao, setOpcao] = useState<OpcaoDoDia | null>(null);
  const [analise, setAnalise] = useState<AnaliseEncaixe | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [idCliente] = useState(() => crypto.randomUUID());

  useEffect(() => {
    if (!opcao) return;
    let ativo = true;
    void analisarEncaixe(porta, opcao.id).then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) setAnalise(resposta.dados);
      else setErro(resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [porta, opcao]);

  async function confirmar(aceitarRisco: boolean) {
    if (!cliente || !opcao) return;
    setOcupado(true);
    setErro(null);
    const quem = cliente.tipo === "conta" ? { clienteIdentidadeId: cliente.identidadeId } : { clienteExterno: { nome: cliente.nome, ...(cliente.telefone ? { telefone: cliente.telefone } : {}) } };
    const resposta = await registrarEncaixe(porta, { idCliente, ...quem, servicoId: opcao.id, ...(aceitarRisco ? { aceitarRisco } : {}) });
    setOcupado(false);
    if (resposta.ok) {
      avisar.sucesso("Encaixe registrado");
      aoCriar(resposta.dados);
      aoFechar();
      return;
    }
    setErro(resposta.mensagem);
    const nova = await analisarEncaixe(porta, opcao.id);
    if (nova.ok) setAnalise(nova.dados);
  }

  const voltar = opcao ? () => (setOpcao(null), setAnalise(null), setErro(null)) : cliente ? () => setCliente(null) : null;

  return (
    <Folha rotulo="Encaixar" titulo="Encaixar agora" aoFechar={aoFechar} {...(voltar ? { aoVoltar: voltar, rotuloVoltar: "Voltar" } : {})}>
      <div data-fluxo-encaixe className="flex flex-col gap-3 pb-2">
        {!cliente && (
          <>
            <IdentificarCliente euIdentidadeId={euIdentidadeId} cliente={escolha} aoMudar={setEscolha} />
            <div className="flex justify-end">
              <Botao data-continuar-encaixe disabled={!escolha} onClick={() => setCliente(escolha)}>
                Continuar
              </Botao>
            </div>
          </>
        )}
        {cliente && !opcao && (
          <>
            <p className="text-sm text-conteudo">
              Para <span className="font-semibold">{cliente.nome}</span>
            </p>
            <ListaDeOpcoes opcoes={opcoes} aoEscolher={setOpcao} />
          </>
        )}
        {cliente && opcao && (
          <>
            <p className="text-sm text-conteudo">
              <span className="font-semibold">{opcao.nome}</span>
              {opcao.profissional && ` com ${opcao.profissional}`} para {cliente.nome}
              {analise ? ` · ${analise.hora}` : ""}
            </p>
            {!analise && !erro && <Carregando texto="Conferindo a agenda…" />}
            {analise?.situacao === "seguro" && <p data-encaixe-situacao="seguro" className="text-sm text-conteudo-suave">Cabe sem atrasar ninguém.</p>}
            {analise?.situacao === "risco" && (
              <Aviso tom="atencao">
                <span data-encaixe-situacao="risco">{AVISO_ENCAIXE_COM_RISCO}</span>
                {analise.proximoCompromisso ? ` Próximo às ${analise.proximoCompromisso}.` : ""}
              </Aviso>
            )}
            {analise?.situacao === "conflito" && (
              <Aviso tom="erro">
                <span data-encaixe-situacao="conflito">Ocupado agora. Coloque na fila ou escolha outro profissional.</span>
              </Aviso>
            )}
            {erro && <Aviso tom="erro">{erro}</Aviso>}
            {analise && analise.situacao !== "conflito" && (
              <Botao data-confirmar-encaixe larguraTotal carregando={ocupado} textoCarregando="Registrando…" onClick={() => void confirmar(analise.situacao === "risco")}>
                {analise.situacao === "risco" ? "Encaixar mesmo assim" : "Confirmar encaixe"}
              </Botao>
            )}
          </>
        )}
      </div>
    </Folha>
  );
}

/** FILA DE ESPERA de quem administra: chamar o próximo, pular, atender e pôr alguém que chegou. */
export function FilaDeEspera({ porta, empresaIdentidadeId, euIdentidadeId, aoAtender }: { porta: Porta; empresaIdentidadeId: string | null; euIdentidadeId: string; aoAtender: () => void }) {
  const [itens, setItens] = useState<EntradaFila[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [adicionando, setAdicionando] = useState(false);
  const [vinculoId, setVinculoId] = useState("");
  const [atendendo, setAtendendo] = useState<EntradaFila | null>(null);
  const opcoes = useOpcoesDoDia(empresaIdentidadeId);
  const profissionais = [...new Map((opcoes ?? []).filter((opcao) => opcao.vinculoId).map((opcao) => [opcao.vinculoId, opcao.profissional])).entries()];

  const buscar = useCallback(() => painelDaFila(porta), [porta]);

  useEffect(() => {
    let ativo = true;
    const ler = () =>
      void buscar().then((resposta) => {
        if (!ativo) return;
        if (resposta.ok) {
          setItens(resposta.dados.itens);
          setErro(null);
        } else setErro(resposta.mensagem);
      });
    ler();
    // A fila muda por quem está fora desta tela (o cliente entra e sai): relida enquanto a tela está à vista.
    const relogio = setInterval(() => {
      if (document.visibilityState === "visible") ler();
    }, 30_000);
    return () => {
      ativo = false;
      clearInterval(relogio);
    };
  }, [buscar]);

  async function aplicar(promessa: ReturnType<typeof painelDaFila>, aviso: string) {
    setOcupado(true);
    const resposta = await promessa;
    setOcupado(false);
    if (!resposta.ok) return avisar.erro(resposta.mensagem);
    setItens(resposta.dados.itens);
    avisar.sucesso(aviso);
  }

  return (
    <div data-fila-espera className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        {profissionais.length > 1 && (
          <div className="min-w-44 flex-1 sm:flex-none">
            <CampoSelecao id="fila-profissional" rotulo="Para quem atende" value={vinculoId} onChange={(evento) => setVinculoId(evento.target.value)}>
              <option value="">O próximo da fila</option>
              {profissionais.map(([id, nome]) => (
                <option key={id} value={id ?? ""}>
                  {nome}
                </option>
              ))}
            </CampoSelecao>
          </div>
        )}
        <Botao data-chamar-proximo disabled={ocupado} onClick={() => void aplicar(chamarProximo(porta, vinculoId || undefined), "Cliente chamado")}>
          Chamar próximo
        </Botao>
        <Botao data-adicionar-fila aparencia="secundario" onClick={() => setAdicionando(true)}>
          Colocar na fila
        </Botao>
      </div>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!itens && !erro && <Carregando texto="Carregando a fila…" />}
      {itens?.length === 0 && <EstadoVazio titulo="Ninguém esperando" descricao="Quem entrar na fila aparece aqui, na ordem de chegada." />}
      {itens && itens.length > 0 && (
        <ol className="flex flex-col gap-2" aria-label="Fila de espera">
          {itens.map((item) => (
            <li key={item.id} data-entrada-fila={item.id} data-situacao={item.situacao} className="flex flex-wrap items-center justify-between gap-2 rounded-jaa-compacto border border-borda p-3">
              <div className="flex min-w-0 flex-col">
                <span className="font-semibold text-conteudo [overflow-wrap:anywhere]">
                  {item.posicao}. {item.cliente.nomeExibicao}
                </span>
                <span className="text-sm text-conteudo-suave [overflow-wrap:anywhere]">
                  {item.servico.nome} · {item.profissionalDesejado ? `com ${item.profissionalDesejado.nomeExibicao}` : "qualquer profissional"}
                  {item.situacao === "chamado" ? ` · ${ROTULO_SITUACAO_FILA_ESPERA.chamado}` : ""}
                </span>
              </div>
              <div className="flex gap-2">
                <Botao data-atender-fila aparencia="secundario" disabled={ocupado} onClick={() => setAtendendo(item)}>
                  Atender
                </Botao>
                <Botao data-pular-fila aparencia="discreto" disabled={ocupado} onClick={() => void aplicar(pularDaFila(porta, item.id), "Retirado da fila")}>
                  Pular
                </Botao>
              </div>
            </li>
          ))}
        </ol>
      )}
      {adicionando && (
        <PorNaFila
          opcoes={opcoes}
          euIdentidadeId={euIdentidadeId}
          aoFechar={() => setAdicionando(false)}
          aoEnviar={async (cliente, opcao, flexivel) => {
            const resposta = await adicionarNaFila(porta, { clienteIdentidadeId: cliente.identidadeId, servicoId: opcao.servicoId, vinculoId: flexivel ? null : opcao.vinculoId });
            if (!resposta.ok) return resposta.mensagem;
            setItens(resposta.dados.itens);
            setAdicionando(false);
            avisar.sucesso("Colocado na fila");
            return null;
          }}
        />
      )}
      {atendendo && (
        <AtenderDaFila
          porta={porta}
          entrada={atendendo}
          opcoes={opcoes}
          aoFechar={() => setAtendendo(null)}
          aoTrocar={(novos) => {
            setItens(novos);
            setAtendendo(null);
          }}
          aoAtender={() => {
            setAtendendo(null);
            setItens((atual) => atual?.filter((item) => item.id !== atendendo.id) ?? null);
            aoAtender();
          }}
        />
      )}
    </div>
  );
}

function PorNaFila({ opcoes, euIdentidadeId, aoFechar, aoEnviar }: { opcoes: OpcaoDoDia[] | null; euIdentidadeId: string; aoFechar: () => void; aoEnviar: (cliente: ClienteDoAgendar, opcao: OpcaoDoDia, flexivel: boolean) => Promise<string | null> }) {
  const [cliente, setCliente] = useState<ClienteDoAgendar | null>(null);
  const [flexivel, setFlexivel] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const comProfissionais = opcoes?.some((opcao) => opcao.vinculoId) ?? false;
  return (
    <Folha rotulo="Colocar na fila" titulo="Colocar na fila" aoFechar={aoFechar} {...(cliente ? { aoVoltar: () => setCliente(null), rotuloVoltar: "Voltar" } : {})}>
      <div className="flex flex-col gap-3 pb-2">
        {!cliente && <EscolherCliente euIdentidadeId={euIdentidadeId} aoEscolher={setCliente} />}
        {cliente && (
          <>
            {comProfissionais && (
              <label className="flex min-h-11 items-center gap-2 text-sm text-conteudo sm:min-h-9">
                <input type="checkbox" checked={flexivel} onChange={(evento) => setFlexivel(evento.target.checked)} /> Pode ser qualquer profissional
              </label>
            )}
            <ListaDeOpcoes opcoes={opcoes} aoEscolher={(opcao) => void aoEnviar(cliente, opcao, flexivel).then(setErro)} />
            {erro && <Aviso tom="erro">{erro}</Aviso>}
          </>
        )}
      </div>
    </Folha>
  );
}

function AtenderDaFila({ porta, entrada, opcoes, aoFechar, aoAtender, aoTrocar }: { porta: Porta; entrada: EntradaFila; opcoes: OpcaoDoDia[] | null; aoFechar: () => void; aoAtender: () => void; aoTrocar: (itens: EntradaFila[]) => void }) {
  const candidatas = (opcoes ?? []).filter((opcao) => opcao.servicoId === entrada.servico.id && (!entrada.profissionalDesejado || opcao.vinculoId === entrada.profissionalDesejado.vinculoId));
  const [idCliente] = useState(() => crypto.randomUUID());
  const [risco, setRisco] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const outras = (opcoes ?? []).filter((opcao) => opcao.vinculoId && opcao.servicoId === entrada.servico.id && opcao.vinculoId !== entrada.profissionalDesejado?.vinculoId);

  async function trocar(vinculoId: string | null) {
    setOcupado(true);
    const resposta = await trocarNaFila(porta, entrada.id, vinculoId);
    setOcupado(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    avisar.sucesso("Fila atualizada");
    aoTrocar(resposta.dados.itens);
  }

  async function atender(vinculoId: string | null, aceitarRisco: boolean) {
    setOcupado(true);
    setErro(null);
    const resposta = await atenderDaFila(porta, entrada.id, { idCliente, ...(vinculoId ? { vinculoId } : {}), ...(aceitarRisco ? { aceitarRisco } : {}) });
    setOcupado(false);
    if (resposta.ok) {
      avisar.sucesso("Atendimento registrado");
      return aoAtender();
    }
    if (resposta.codigo === "ENCAIXE_COM_RISCO") return setRisco(vinculoId ?? "");
    setErro(resposta.mensagem);
  }

  return (
    <Folha rotulo="Atender da fila" titulo={`Atender ${entrada.cliente.nomeExibicao}`} aoFechar={aoFechar}>
      <div data-atender-da-fila className="flex flex-col gap-3 pb-2">
        <p className="text-sm text-conteudo">{entrada.servico.nome}</p>
        {risco !== null && <Aviso tom="atencao">{AVISO_ENCAIXE_COM_RISCO}</Aviso>}
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        {!opcoes && <Carregando />}
        {entrada.profissionalDesejado && (
          <p className="text-sm text-conteudo-suave">Esperando por {entrada.profissionalDesejado.nomeExibicao}.</p>
        )}
        {candidatas.map((opcao) => (
          <Botao key={opcao.id} data-atender-com={opcao.profissional ?? "eu"} aparencia={risco !== null ? "principal" : "secundario"} larguraTotal disabled={ocupado} onClick={() => void atender(opcao.vinculoId, risco !== null && risco === (opcao.vinculoId ?? ""))}>
            {risco !== null && risco === (opcao.vinculoId ?? "") ? "Atender mesmo assim" : opcao.profissional ? `Atender com ${opcao.profissional}` : "Atender agora"}
          </Botao>
        ))}
        {opcoes && candidatas.length === 0 && <p className="text-sm text-conteudo-suave">Nenhum profissional disponível para este serviço.</p>}
        {outras.length > 0 && (
          <div data-trocar-na-fila className="flex flex-col gap-2 border-t border-borda pt-3">
            <p className="text-sm font-semibold text-conteudo">Trocar quem ele espera</p>
            <p className="text-xs text-conteudo-suave">A posição na fila continua a mesma.</p>
            <div className="flex flex-wrap gap-2">
              {entrada.profissionalDesejado && (
                <Botao aparencia="discreto" data-fila-para="qualquer" disabled={ocupado} onClick={() => void trocar(null)}>
                  Qualquer profissional
                </Botao>
              )}
              {outras.map((opcao) => (
                <Botao key={opcao.id} aparencia="discreto" data-fila-para={opcao.profissional ?? ""} disabled={ocupado} onClick={() => void trocar(opcao.vinculoId)}>
                  {opcao.profissional}
                </Botao>
              ))}
            </div>
          </div>
        )}
      </div>
    </Folha>
  );
}

/**
 * IMPREVISTO: bloqueia o trecho e mostra quem é afetado. Nada é cancelado sozinho: cada atendimento continua
 * marcado até alguém decidir (abrir e reagendar, cancelar ou trocar o profissional). Pausa planejada não é aqui.
 */
export function FluxoImprevisto({ porta, hoje, profissionais, aoFechar, aoAbrirAgendamento }: { porta: Porta; hoje: string; profissionais: Array<{ vinculoId: string; nome: string }>; aoFechar: () => void; aoAbrirAgendamento: (id: string) => void }) {
  const [data, setData] = useState(hoje);
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [motivo, setMotivo] = useState("");
  const [vinculoId, setVinculoId] = useState("");
  const [afetados, setAfetados] = useState<Agendamento[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function registrar() {
    setOcupado(true);
    setErro(null);
    const resposta = await registrarImprevisto(porta, { data, ...(inicio ? { horaInicio: inicio } : {}), ...(fim ? { horaFim: fim } : {}), ...(motivo.trim() ? { motivo: motivo.trim() } : {}), ...(vinculoId ? { vinculoId } : {}) });
    setOcupado(false);
    if (resposta.ok) setAfetados(resposta.dados.afetados);
    else setErro(resposta.mensagem);
  }

  return (
    <Folha rotulo="Imprevisto" titulo="Imprevisto" aoFechar={aoFechar}>
      <div data-fluxo-imprevisto className="flex flex-col gap-3 pb-2">
        {afetados === null ? (
          <>
            <p className="text-sm text-conteudo-suave">Bloqueia o horário para novos agendamentos. Nada do que já está marcado é cancelado.</p>
            <CampoTexto id="imprevisto-data" rotulo="Data" type="date" value={data} min={hoje} onChange={(evento) => setData(evento.target.value)} />
            <div className="grid grid-cols-2 gap-2">
              <CampoTexto id="imprevisto-inicio" rotulo="De" type="time" value={inicio} onChange={(evento) => setInicio(evento.target.value)} />
              <CampoTexto id="imprevisto-fim" rotulo="Até" type="time" value={fim} onChange={(evento) => setFim(evento.target.value)} />
            </div>
            <p className="text-xs text-conteudo-suave">Sem horário, bloqueia o dia inteiro.</p>
            {profissionais.length > 0 && (
              <CampoSelecao id="imprevisto-profissional" rotulo="Quem" value={vinculoId} onChange={(evento) => setVinculoId(evento.target.value)}>
                <option value="">Toda a empresa</option>
                {profissionais.map((pessoa) => (
                  <option key={pessoa.vinculoId} value={pessoa.vinculoId}>
                    {pessoa.nome}
                  </option>
                ))}
              </CampoSelecao>
            )}
            <CampoTexto id="imprevisto-motivo" rotulo="Motivo (opcional)" maxLength={120} value={motivo} onChange={(evento) => setMotivo(evento.target.value)} />
            {erro && <Aviso tom="erro">{erro}</Aviso>}
            <Botao data-registrar-imprevisto larguraTotal carregando={ocupado} onClick={() => void registrar()}>
              Bloquear horário
            </Botao>
          </>
        ) : afetados.length === 0 ? (
          <>
            <p data-imprevisto-sem-afetados className="text-sm text-conteudo">Horário bloqueado. Nenhum atendimento afetado.</p>
            <Botao onClick={aoFechar}>Fechar</Botao>
          </>
        ) : (
          <>
            <p className="text-sm text-conteudo">Horário bloqueado. Atendimentos neste trecho continuam marcados; abra cada um para decidir.</p>
            <ul data-imprevisto-afetados className="flex flex-col divide-y divide-borda rounded-jaa-compacto border border-borda">
              {afetados.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => aoAbrirAgendamento(item.id)} className="flex min-h-11 w-full flex-col px-3 py-2 text-left text-sm hover:bg-realce">
                    <span className="text-conteudo">
                      {rotuloData(item.data)} · {item.hora} · {item.cliente.nomeExibicao}
                    </span>
                    <span className="text-xs text-conteudo-suave">
                      {item.servico.nome} · {item.profissional.nomeExibicao}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <Botao aparencia="secundario" onClick={aoFechar}>
              Fechar
            </Botao>
          </>
        )}
      </div>
    </Folha>
  );
}

/** As filas em que EU (cliente) estou: posição, sem nada sobre quem está na frente. Sem fila, não ocupa espaço. */
export function MinhasFilas() {
  const [itens, setItens] = useState<MinhaEntradaFila[]>([]);

  useEffect(() => {
    let ativo = true;
    void minhasFilas().then((resposta) => {
      if (ativo && resposta.ok) setItens(resposta.dados.itens);
    });
    return () => {
      ativo = false;
    };
  }, []);

  if (itens.length === 0) return null;
  return (
    <Secao titulo="Fila de espera">
      <ul data-minhas-filas className="flex flex-col gap-2">
        {itens.map((item) => (
          <li key={item.id} data-situacao={item.situacao} className="flex flex-wrap items-center justify-between gap-2 rounded-jaa-compacto border border-borda p-3">
            <div className="flex min-w-0 flex-col">
              <span className="font-semibold text-conteudo [overflow-wrap:anywhere]">
                {item.servico.nome} · {item.prestador.nomeExibicao}
              </span>
              <span className="text-sm text-conteudo-suave">{item.situacao === "chamado" ? "Chamaram você!" : `Posição ${item.posicao}${item.profissionalDesejado ? ` · com ${item.profissionalDesejado.nomeExibicao}` : ""}`}</span>
            </div>
            <TrocarMinhaFila item={item} aoTrocar={setItens} />
            <Botao
              aparencia="discreto"
              data-sair-fila
              onClick={() =>
                void sairDaFila(item.id).then((resposta) => {
                  if (resposta.ok) setItens(resposta.dados.itens);
                  else avisar.erro(resposta.mensagem);
                })
              }
            >
              Sair da fila
            </Botao>
          </li>
        ))}
      </ul>
    </Secao>
  );
}

/** O cliente muda quem espera, sem perder a posição. Só onde há equipe (agenda independente tem uma pessoa só). */
function TrocarMinhaFila({ item, aoTrocar }: { item: MinhaEntradaFila; aoTrocar: (itens: MinhaEntradaFila[]) => void }) {
  const [aberto, setAberto] = useState(false);
  const [opcoes, setOpcoes] = useState<Array<{ vinculoId: string; nome: string }> | null>(null);

  async function abrir() {
    setAberto(true);
    const resposta = await buscarEquipePublica(item.prestador.identidadeId);
    const doServico = resposta.ok ? resposta.dados.servicos.filter((servico) => servico.servicoId === item.servico.id).flatMap((servico) => servico.ofertas) : [];
    setOpcoes(doServico.filter((oferta) => oferta.vinculoId !== item.profissionalDesejado?.vinculoId).map((oferta) => ({ vinculoId: oferta.vinculoId, nome: oferta.profissional.nomeExibicao })));
  }

  async function trocar(vinculoId: string | null) {
    const resposta = await trocarMinhaFila(item.id, vinculoId);
    if (!resposta.ok) return avisar.erro(resposta.mensagem);
    setAberto(false);
    aoTrocar(resposta.dados.itens);
  }

  if (!aberto) {
    return (
      <Botao aparencia="discreto" data-trocar-minha-fila onClick={() => void abrir()}>
        Trocar profissional
      </Botao>
    );
  }
  if (!opcoes) return <Carregando />;
  return (
    <div className="flex w-full flex-wrap gap-2">
      {opcoes.length === 0 && !item.profissionalDesejado && <p className="text-sm text-conteudo-suave">Nenhum outro profissional faz este serviço.</p>}
      {item.profissionalDesejado && (
        <Botao aparencia="secundario" onClick={() => void trocar(null)}>
          Qualquer profissional
        </Botao>
      )}
      {opcoes.map((opcao) => (
        <Botao key={opcao.vinculoId} aparencia="secundario" onClick={() => void trocar(opcao.vinculoId)}>
          {opcao.nome}
        </Botao>
      ))}
    </div>
  );
}
