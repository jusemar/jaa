"use client";

import { formatarDuracaoMinutos, type Agendamento, type HorarioDisponivel } from "@jaa/contratos";
import { useEffect, useState, type ReactNode } from "react";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { IconeBusca, IconeCheck, IconeMais, IconeSetaBaixo, IconeVoltar } from "@/components/ui/icones";
import { Aviso, Botao, BotaoIcone, Carregando, CampoTextoLongo } from "@/components/ui/primitivos";
import { buscarAgendaPublica, buscarDiasComHorarioDoProfissional, buscarHorariosDoProfissional, agendarCliente } from "@/features/agendar/lib/api-agendar";
import { agendarClienteNaEquipe, buscarEquipePublica, diasDaOferta, horariosDaOferta } from "@/features/equipe/lib/api-equipe";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import type { ResultadoApi } from "@/lib/api";
import {
  ROTULO_ETAPA,
  agruparPorGrupo,
  catalogoDaAgenda,
  catalogoDaEquipe,
  etapasDoFluxo,
  faixaDeDuracao,
  faixaDePreco,
  filtrarProfissionais,
  filtrarServicos,
  rotuloDiaCompleto,
  type CaminhoAgendar,
  type CatalogoParaAgendar,
  type ClienteEscolhido,
  type EtapaAgendar,
  type OpcaoAgendavel,
} from "../lib/agendar-cliente";
import { AVISO_HORARIO_OCUPADO, chaveDoMes, mesesDoCalendario, type DiasComHorario } from "../lib/fluxo-agendar";
import { Calendario } from "./calendario";
import { IdentificarCliente } from "./identificar-cliente";

/** De onde vêm serviços, horários e por qual porta se confirma. */
export type FonteAgendarCliente =
  // O dono da agenda (profissional independente, ou a empresa sem equipe) marca na PRÓPRIA agenda.
  | { tipo: "agenda"; titulo: string; eu: { identidadeId: string; nome: string; fotoUrl: string | null } }
  // A recepção da empresa marca pela EQUIPE (ofertas vigentes de cada vínculo ativo).
  | { tipo: "equipe"; titulo: string; empresaId: string; empresaIdentidadeId: string };

/**
 * AGENDAR CLIENTE — PÁGINA ampla (não folha nem modal), dentro da área Agenda ou Equipe: cabeçalho com voltar,
 * progresso das etapas, e cada etapa com o espaço que precisa (no horário: calendário à esquerda, horários à
 * direita, resumo embaixo com "Continuar"). Pelo SERVIÇO ou pelo PROFISSIONAL (equipe), com pesquisa e grupos.
 * O cliente pode ser alguém COM conta no Jaaa (busca) ou SEM conta (só nome e telefone opcional, sem criar nada).
 * Disponibilidade, preço e duração são sempre os do servidor; a confirmação confere tudo de novo.
 */
export function PaginaAgendarCliente({ fonte, euIdentidadeId, aoVoltar, aoAgendado }: { fonte: FonteAgendarCliente; euIdentidadeId: string; aoVoltar: () => void; aoAgendado?: (agendamento: Agendamento) => void }) {
  const comEquipe = fonte.tipo === "equipe";
  const [catalogo, setCatalogo] = useState<CatalogoParaAgendar | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [caminho, setCaminho] = useState<CaminhoAgendar>("servico");
  const etapas = etapasDoFluxo(comEquipe, caminho);
  const [etapa, setEtapa] = useState<EtapaAgendar>(etapas[0] ?? "servico");
  const [servicoChave, setServicoChave] = useState<string | null>(null);
  const [profissionalChave, setProfissionalChave] = useState<string | null>(null);
  const [opcao, setOpcao] = useState<OpcaoAgendavel | null>(null);
  const [indiceMes, setIndiceMes] = useState(0);
  const [dias, setDias] = useState<{ chave: string; dias: Exclude<DiasComHorario, null> } | null>(null);
  const [data, setData] = useState<string | null>(null);
  const [horarios, setHorarios] = useState<{ data: string; lista: HorarioDisponivel[] } | null>(null);
  const [horario, setHorario] = useState<HorarioDisponivel | null>(null);
  const [cliente, setCliente] = useState<ClienteEscolhido | null>(null);
  const [observacao, setObservacao] = useState("");
  const [idCliente, setIdCliente] = useState(() => crypto.randomUUID());
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmado, setConfirmado] = useState<Agendamento | null>(null);
  const [releitura, setReleitura] = useState(0);

  useEffect(() => {
    let ativo = true;
    void (async () => {
      if (fonte.tipo === "agenda") {
        const resposta = await buscarAgendaPublica(fonte.eu.identidadeId);
        if (!ativo) return;
        if (resposta.ok && resposta.dados.servicos.length > 0) setCatalogo(catalogoDaAgenda(resposta.dados, fonte.eu));
        else setErroCarga(resposta.ok || resposta.status === 404 ? "Nenhum serviço está recebendo agendamentos. Ative o agendamento em Agenda → Serviços." : resposta.mensagem);
      } else {
        const resposta = await buscarEquipePublica(fonte.empresaIdentidadeId);
        if (!ativo) return;
        if (resposta.ok) setCatalogo(catalogoDaEquipe(resposta.dados));
        else setErroCarga(resposta.status === 404 ? "Nenhum profissional com vínculo ativo está atendendo pela empresa." : resposta.mensagem);
      }
    })();
    return () => {
      ativo = false;
    };
  }, [fonte]);

  const meses = catalogo ? mesesDoCalendario(catalogo.primeiraData, catalogo.ultimaData) : [];
  const mesVisivel = meses[Math.min(indiceMes, Math.max(meses.length - 1, 0))];
  const chaveDias = etapa === "horario" && opcao && mesVisivel ? `${opcao.id}|${chaveDoMes(mesVisivel)}|${releitura}` : null;
  const diasDoMes: DiasComHorario = dias && dias.chave === chaveDias ? dias.dias : null;

  useEffect(() => {
    if (!chaveDias || !opcao || !mesVisivel) return;
    let ativo = true;
    const mes = chaveDoMes(mesVisivel);
    const pedido: Promise<ResultadoApi<{ datas: string[] }>> = fonte.tipo === "agenda" ? buscarDiasComHorarioDoProfissional(opcao.id, mes) : diasDaOferta({ quem: "empresa", empresaId: fonte.empresaId }, opcao.id, mes);
    void pedido.then((resposta) => {
      if (ativo) setDias({ chave: chaveDias, dias: resposta.ok ? new Set(resposta.dados.datas) : "erro" });
    });
    return () => {
      ativo = false;
    };
  }, [chaveDias, opcao, mesVisivel, fonte]);

  async function carregarHorarios(dia: string, alvo: OpcaoAgendavel) {
    setData(dia);
    setHorario(null);
    setHorarios(null);
    const resposta = fonte.tipo === "agenda" ? await buscarHorariosDoProfissional(alvo.id, dia) : await horariosDaOferta({ quem: "empresa", empresaId: fonte.empresaId }, alvo.id, dia);
    setHorarios({ data: dia, lista: resposta.ok ? resposta.dados.horarios : [] });
    if (!resposta.ok) setAviso(resposta.mensagem);
    else if (resposta.dados.horarios.length === 0) setReleitura((atual) => atual + 1);
  }

  const servico = catalogo?.servicos.find((item) => item.chave === servicoChave) ?? null;
  const profissional = catalogo?.profissionais.find((item) => item.chave === profissionalChave) ?? null;
  const indiceEtapa = etapas.indexOf(etapa);

  function irPara(proxima: EtapaAgendar) {
    setAviso(null);
    setEtapa(proxima);
  }
  function avancar() {
    const proxima = etapas[indiceEtapa + 1];
    if (proxima) irPara(proxima);
  }
  function voltar() {
    const anterior = etapas[indiceEtapa - 1];
    if (anterior) irPara(anterior);
    else aoVoltar();
  }
  function trocarCaminho(novo: CaminhoAgendar) {
    setCaminho(novo);
    setServicoChave(null);
    setProfissionalChave(null);
    setOpcao(null);
    setEtapa(etapasDoFluxo(comEquipe, novo)[0] ?? "servico");
  }
  function escolherOpcao(escolhida: OpcaoAgendavel) {
    // Trocar o que se agenda zera o horário (era daquele serviço/profissional); o cliente fica.
    if (escolhida.id !== opcao?.id) {
      setOpcao(escolhida);
      setData(null);
      setHorarios(null);
      setHorario(null);
      setIndiceMes(0);
    }
    irPara("horario");
  }

  async function confirmar() {
    if (!opcao || !horario || !cliente) return;
    setEnviando(true);
    setAviso(null);
    const base = { idCliente, inicio: horario.inicio, ...(observacao.trim() ? { observacao: observacao.trim() } : {}) };
    const quem = cliente.tipo === "conta" ? { clienteIdentidadeId: cliente.identidadeId } : { clienteExterno: { nome: cliente.nome, ...(cliente.telefone ? { telefone: cliente.telefone } : {}) } };
    const resposta = fonte.tipo === "agenda" ? await agendarCliente({ ...base, ...quem, servicoId: opcao.id }) : await agendarClienteNaEquipe(fonte.empresaId, { ...base, ...quem, ofertaId: opcao.id });
    setEnviando(false);
    if (resposta.ok) {
      setConfirmado(resposta.dados);
      aoAgendado?.(resposta.dados);
      return;
    }
    if (resposta.codigo === "HORARIO_INDISPONIVEL") {
      // Outra tentativa (outro horário), de volta aos horários do mesmo dia, com o motivo.
      setIdCliente(crypto.randomUUID());
      setAviso(AVISO_HORARIO_OCUPADO);
      setEtapa("horario");
      if (data) void carregarHorarios(data, opcao);
      return;
    }
    setAviso(resposta.mensagem);
  }

  function recomecar() {
    setConfirmado(null);
    setCliente(null);
    setObservacao("");
    setHorario(null);
    setHorarios(null);
    setData(null);
    setIdCliente(crypto.randomUUID());
    setEtapa(etapas[0] ?? "servico");
  }

  return (
    <div data-pagina-agendar-cliente data-etapa={confirmado ? "confirmado" : etapa} className="flex flex-col gap-5">
      <header className="flex items-start gap-2">
        <BotaoIcone data-voltar-agendar aria-label={confirmado ? "Sair do agendamento" : indiceEtapa <= 0 ? "Voltar à agenda" : "Etapa anterior"} title="Voltar" onClick={confirmado ? aoVoltar : voltar}>
          <IconeVoltar className="h-5 w-5" />
        </BotaoIcone>
        <div className="flex min-w-0 flex-col">
          <h2 className="fonte-display text-xl font-bold leading-tight text-conteudo">Agendar cliente</h2>
          <p className="truncate text-sm text-conteudo-suave">{fonte.titulo}</p>
        </div>
      </header>

      {!confirmado && <IndicadorEtapas etapas={etapas} atual={etapa} aoIr={(alvo) => etapas.indexOf(alvo) < indiceEtapa && irPara(alvo)} />}

      {erroCarga && <Aviso tom="erro">{erroCarga}</Aviso>}
      {!catalogo && !erroCarga && <Carregando texto="Carregando serviços…" />}
      {aviso && !confirmado && <Aviso tom="atencao">{aviso}</Aviso>}

      {catalogo && confirmado && <Confirmado agendamento={confirmado} aoNovo={recomecar} aoVoltar={aoVoltar} />}

      {catalogo && !confirmado && (
        <>
          {comEquipe && indiceEtapa === 0 && (
            <div role="radiogroup" aria-label="Como escolher" className="inline-flex w-fit gap-1 rounded-jaa-compacto bg-superficie-suave p-1">
              {(["servico", "profissional"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  role="radio"
                  aria-checked={caminho === item}
                  data-caminho={item}
                  onClick={() => trocarCaminho(item)}
                  className={`min-h-9 rounded-jaa-compacto px-3 text-sm font-medium ${caminho === item ? "bg-superficie text-conteudo shadow-suave" : "text-conteudo-suave hover:text-conteudo"}`}
                >
                  {item === "servico" ? "Pelo serviço" : "Pelo profissional"}
                </button>
              ))}
            </div>
          )}

          {/* Começou pelo profissional: quem vai atender continua à vista enquanto escolhe o serviço. */}
          {etapa === "servico" && caminho === "profissional" && profissional && (
            <div data-profissional-escolhido-resumo className="flex items-center gap-3 rounded-jaa border border-borda bg-superficie-suave px-3 py-2">
              <AvatarIdentidade identidade={{ identidadeId: profissional.identidadeId, nomeExibicao: profissional.nome, tipo: "pessoal" }} fotoUrl={profissional.fotoUrl} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-xs text-conteudo-suave">Profissional</span>
                <span className="truncate font-semibold text-conteudo">{profissional.nome}</span>
              </span>
              <Botao aparencia="discreto" className="!min-h-9" onClick={() => irPara("profissional")}>
                Trocar
              </Botao>
            </div>
          )}
          {etapa === "servico" && (
            <EtapaServico
              servicos={caminho === "profissional" && profissional ? servicosDoProfissional(profissional.opcoes) : catalogo.servicos}
              comEquipe={comEquipe && caminho === "servico"}
              selecionado={caminho === "profissional" ? (opcao?.id ?? null) : servicoChave}
              aoEscolher={(chave) => {
                if (caminho === "profissional" && profissional) {
                  const escolhida = profissional.opcoes.find((item) => item.id === chave);
                  if (escolhida) escolherOpcao(escolhida);
                  return;
                }
                setServicoChave(chave);
                const escolhido = catalogo.servicos.find((item) => item.chave === chave);
                // Agenda própria: o serviço já é a opção (um profissional só).
                if (!comEquipe && escolhido?.opcoes[0]) escolherOpcao(escolhido.opcoes[0]);
                else avancar();
              }}
            />
          )}

          {etapa === "profissional" && (
            <EtapaProfissional
              opcoes={caminho === "servico" && servico ? servico.opcoes.map((item) => ({ chave: item.id, nome: item.profissional.nome, fotoUrl: item.profissional.fotoUrl, identidadeId: item.profissional.identidadeId, detalhe: `${formatarPrecoCentavos(item.precoCentavos)} · ${formatarDuracaoMinutos(item.duracaoMinutos)}` })) : catalogo.profissionais.map((item) => ({ chave: item.chave, nome: item.nome, fotoUrl: item.fotoUrl, identidadeId: item.identidadeId, detalhe: item.opcoes.length === 1 ? "1 serviço" : `${item.opcoes.length} serviços` }))}
              selecionado={caminho === "servico" ? (opcao?.id ?? null) : profissionalChave}
              titulo={caminho === "servico" && servico ? `Quem vai atender: ${servico.nome}` : "Escolha o profissional"}
              aoEscolher={(chave) => {
                if (caminho === "servico" && servico) {
                  const escolhida = servico.opcoes.find((item) => item.id === chave);
                  if (escolhida) escolherOpcao(escolhida);
                  return;
                }
                if (chave !== profissionalChave) setOpcao(null);
                setProfissionalChave(chave);
                avancar();
              }}
            />
          )}

          {etapa === "horario" && opcao && (
            <section aria-label="Escolha o horário" className="flex flex-col gap-5">
              <div className="grid gap-6 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] md:gap-10">
                <Calendario
                  meses={meses}
                  indice={Math.min(indiceMes, Math.max(meses.length - 1, 0))}
                  aoMudarIndice={setIndiceMes}
                  primeiraData={catalogo.primeiraData}
                  ultimaData={catalogo.ultimaData}
                  dias={diasDoMes}
                  selecionada={data}
                  aoEscolher={(dia) => void carregarHorarios(dia, opcao)}
                />
                <div data-horarios-disponiveis className="flex min-w-0 flex-col gap-3">
                  <div className="flex flex-col">
                    <h3 className="text-base font-bold text-conteudo">Horários disponíveis</h3>
                    <p className="text-sm text-conteudo-suave">{data ? rotuloDiaCompleto(data) : "Escolha um dia com horário no calendário."}</p>
                  </div>
                  {data && !horarios && <Carregando texto="Procurando horários…" />}
                  {horarios && horarios.data === data && horarios.lista.length === 0 && <p className="text-sm text-conteudo-suave">Nenhum horário livre neste dia. Escolha outro.</p>}
                  {horarios && horarios.data === data && horarios.lista.length > 0 && (
                    <div role="radiogroup" aria-label={`Horários de ${rotuloDiaCompleto(data ?? "")}`} className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5">
                      {horarios.lista.map((item) => (
                        <button
                          key={item.inicio}
                          type="button"
                          role="radio"
                          aria-checked={horario?.inicio === item.inicio}
                          data-horario={item.hora}
                          onClick={() => setHorario(item)}
                          className={`min-h-11 rounded-jaa-compacto border text-sm font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-conteudo sm:min-h-10 ${horario?.inicio === item.inicio ? "border-marca bg-marca text-marca-conteudo" : "border-borda bg-superficie text-conteudo hover:border-marca hover:bg-marca-suave"}`}
                        >
                          {item.hora}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <Resumo opcao={opcao} quando={horario && data ? `${rotuloDiaCompleto(data)} às ${horario.hora}` : null} acao={<Botao data-continuar-agendar disabled={!horario} onClick={avancar}>Continuar</Botao>} />
            </section>
          )}

          {etapa === "cliente" && opcao && horario && data && (
            <section aria-label="Identificar cliente" className="flex flex-col gap-5">
              <IdentificarCliente euIdentidadeId={euIdentidadeId} cliente={cliente} aoMudar={setCliente} />
              <details className="text-sm">
                <summary className="cursor-pointer text-conteudo-suave hover:text-conteudo">Observação (opcional)</summary>
                <div className="mt-2 max-w-xl">
                  <CampoTextoLongo id="agendar-observacao" rotulo="Observação para o atendimento" compacto rows={2} maxLength={500} value={observacao} onChange={(evento) => setObservacao(evento.target.value)} />
                </div>
              </details>
              <Resumo
                opcao={opcao}
                quando={`${rotuloDiaCompleto(data)} às ${horario.hora}`}
                cliente={cliente}
                acao={
                  <Botao data-confirmar-agendar-cliente carregando={enviando} textoCarregando="Agendando…" disabled={!cliente || enviando} onClick={() => void confirmar()}>
                    <span className="sm:hidden">Confirmar</span>
                    <span className="hidden sm:inline">Confirmar agendamento</span>
                  </Botao>
                }
              />
            </section>
          )}
        </>
      )}
    </div>
  );
}

// Pelo profissional: os serviços DELE (as ofertas dele), no mesmo formato da lista de serviços.
function servicosDoProfissional(opcoes: readonly OpcaoAgendavel[]) {
  return opcoes.map((opcao) => ({ chave: opcao.id, nome: opcao.servicoNome, descricao: null, grupo: opcao.grupo, opcoes: [opcao] }));
}

/* ---------- Progresso ---------- */

function IndicadorEtapas({ etapas, atual, aoIr }: { etapas: readonly EtapaAgendar[]; atual: EtapaAgendar; aoIr: (etapa: EtapaAgendar) => void }) {
  const indiceAtual = etapas.indexOf(atual);
  return (
    <nav aria-label="Etapas do agendamento" className="border-b border-borda pb-3">
      {/* Celular: uma linha só, sem quebrar; a lista completa a partir de sm. */}
      <p className="text-sm text-conteudo-suave sm:hidden">
        Etapa {indiceAtual + 1} de {etapas.length} · <span className="font-bold text-conteudo">{ROTULO_ETAPA[atual]}</span>
      </p>
      <ol className="hidden flex-wrap items-center gap-x-2 gap-y-1 text-sm sm:flex">
        {etapas.map((etapa, indice) => {
          const feita = indice < indiceAtual;
          const corrente = indice === indiceAtual;
          return (
            <li key={etapa} className="flex items-center gap-2">
              {indice > 0 && <IconeSetaBaixo aria-hidden="true" className="h-3.5 w-3.5 -rotate-90 text-conteudo-suave" />}
              <button
                type="button"
                data-etapa-indicador={etapa}
                aria-current={corrente ? "step" : undefined}
                disabled={!feita}
                onClick={() => aoIr(etapa)}
                className={`flex min-h-9 items-center gap-1.5 rounded-jaa-compacto px-1.5 ${corrente ? "font-bold text-conteudo" : feita ? "font-medium text-marca-forte hover:underline" : "text-conteudo-suave"} disabled:cursor-default`}
              >
                {feita ? (
                  <IconeCheck aria-hidden="true" className="h-4 w-4" />
                ) : (
                  <span aria-hidden="true" className={`grid h-5 w-5 place-items-center rounded-full text-xs ${corrente ? "bg-marca text-marca-conteudo" : "border border-borda"}`}>
                    {indice + 1}
                  </span>
                )}
                {ROTULO_ETAPA[etapa]}
                {feita && <span className="sr-only">(concluída)</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/* ---------- Serviço ---------- */

function EtapaServico({
  servicos,
  comEquipe,
  selecionado,
  aoEscolher,
}: {
  servicos: ReadonlyArray<{ chave: string; nome: string; descricao: string | null; grupo: string | null; opcoes: OpcaoAgendavel[] }>;
  comEquipe: boolean;
  selecionado: string | null;
  aoEscolher: (chave: string) => void;
}) {
  const [termo, setTermo] = useState("");
  const [recolhidos, setRecolhidos] = useState<Set<string>>(new Set());
  const encontrados = filtrarServicos(servicos, termo);
  const grupos = agruparPorGrupo(encontrados);
  const pesquisando = termo.trim() !== "";
  const muitosGrupos = grupos.length > 1;
  return (
    <section aria-label="Escolha o serviço" className="flex flex-col gap-3">
      <Pesquisa id="agendar-pesquisa-servico" rotulo="Pesquisar serviço" valor={termo} aoMudar={setTermo} />
      {encontrados.length === 0 && <p className="text-sm text-conteudo-suave">{pesquisando ? `Nenhum serviço encontrado para “${termo.trim()}”.` : "Nenhum serviço disponível para agendar."}</p>}
      <div className="flex flex-col gap-4">
        {grupos.map((grupo) => {
          const nome = grupo.grupo ?? "Outros serviços";
          const aberto = pesquisando || !recolhidos.has(nome);
          return (
            <div key={nome} className="flex flex-col gap-2">
              {muitosGrupos && (
                <button
                  type="button"
                  aria-expanded={aberto}
                  onClick={() => setRecolhidos((atual) => (atual.has(nome) ? new Set([...atual].filter((item) => item !== nome)) : new Set([...atual, nome])))}
                  className="flex min-h-9 w-fit items-center gap-2 rounded-jaa-compacto pr-2 text-sm font-semibold text-conteudo hover:text-marca-forte"
                >
                  <IconeSetaBaixo aria-hidden="true" className={`h-4 w-4 text-conteudo-suave transition-transform motion-reduce:transition-none ${aberto ? "" : "-rotate-90"}`} />
                  {nome}
                  <span className="text-xs font-normal text-conteudo-suave">{grupo.itens.length}</span>
                </button>
              )}
              {aberto && (
                <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {grupo.itens.map((item) => (
                    <li key={item.chave}>
                      <button
                        type="button"
                        data-servico-agendar={item.nome}
                        aria-pressed={selecionado === item.chave}
                        onClick={() => aoEscolher(item.chave)}
                        className={`flex w-full min-w-0 flex-col gap-0.5 rounded-jaa border px-4 py-3 text-left hover:border-marca hover:bg-marca-suave/40 ${selecionado === item.chave ? "border-marca bg-marca-suave/40" : "border-borda bg-superficie"}`}
                      >
                        <span className="font-medium text-conteudo [overflow-wrap:anywhere]">{item.nome}</span>
                        <span className="text-sm text-conteudo-suave">
                          {faixaDePreco(item.opcoes, formatarPrecoCentavos)} · {faixaDeDuracao(item.opcoes)}
                          {comEquipe && ` · ${item.opcoes.length === 1 ? item.opcoes[0]?.profissional.nome : `${item.opcoes.length} profissionais`}`}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ---------- Profissional ---------- */

function EtapaProfissional({
  opcoes,
  selecionado,
  titulo,
  aoEscolher,
}: {
  opcoes: ReadonlyArray<{ chave: string; nome: string; fotoUrl: string | null; identidadeId: string; detalhe: string }>;
  selecionado: string | null;
  titulo: string;
  aoEscolher: (chave: string) => void;
}) {
  const [termo, setTermo] = useState("");
  const encontrados = filtrarProfissionais(opcoes, termo);
  return (
    <section aria-label="Escolha o profissional" className="flex flex-col gap-3">
      <h3 className="text-base font-bold text-conteudo">{titulo}</h3>
      {opcoes.length > 5 && <Pesquisa id="agendar-pesquisa-profissional" rotulo="Pesquisar profissional" valor={termo} aoMudar={setTermo} />}
      {encontrados.length === 0 && <p className="text-sm text-conteudo-suave">{termo.trim() ? `Nenhum profissional encontrado para “${termo.trim()}”.` : "Nenhum profissional faz este serviço agora."}</p>}
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {encontrados.map((item) => (
          <li key={item.chave}>
            <button
              type="button"
              data-profissional-agendar={item.nome}
              aria-pressed={selecionado === item.chave}
              onClick={() => aoEscolher(item.chave)}
              className={`flex w-full items-center gap-3 rounded-jaa border px-3 py-2.5 text-left hover:border-marca hover:bg-marca-suave/40 ${selecionado === item.chave ? "border-marca bg-marca-suave/40" : "border-borda bg-superficie"}`}
            >
              <AvatarIdentidade identidade={{ identidadeId: item.identidadeId, nomeExibicao: item.nome, tipo: "pessoal" }} fotoUrl={item.fotoUrl} />
              <span className="flex min-w-0 flex-col">
                <span className="font-medium text-conteudo [overflow-wrap:anywhere]">{item.nome}</span>
                <span className="text-sm text-conteudo-suave">{item.detalhe}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Pesquisa({ id, rotulo, valor, aoMudar }: { id: string; rotulo: string; valor: string; aoMudar: (valor: string) => void }) {
  return (
    <label htmlFor={id} className="relative w-full sm:max-w-sm">
      <span className="sr-only">{rotulo}</span>
      <IconeBusca aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-conteudo-suave" />
      <input
        id={id}
        type="search"
        value={valor}
        onChange={(evento) => aoMudar(evento.target.value)}
        placeholder={rotulo}
        className="min-h-11 w-full rounded-jaa-compacto border border-borda bg-superficie pl-9 pr-3 text-base text-conteudo placeholder:text-conteudo-suave/60 sm:min-h-9 sm:text-sm"
      />
    </label>
  );
}

/* ---------- Resumo inferior ---------- */

function Resumo({ opcao, quando, cliente = null, acao }: { opcao: OpcaoAgendavel; quando: string | null; cliente?: ClienteEscolhido | null; acao: ReactNode }) {
  return (
    <div data-resumo-agendar className="sticky bottom-0 -mx-1 flex items-center gap-3 border-t border-borda bg-superficie px-1 py-2 sm:py-3">
      <span className="hidden sm:block">
        <AvatarIdentidade identidade={{ identidadeId: opcao.profissional.identidadeId, nomeExibicao: opcao.profissional.nome, tipo: "pessoal" }} fotoUrl={opcao.profissional.fotoUrl} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-semibold text-conteudo sm:whitespace-normal">
          {opcao.profissional.nome}
          <span className="font-bold tabular-nums sm:hidden"> · {formatarPrecoCentavos(opcao.precoCentavos)}</span>
        </span>
        <span className="line-clamp-2 text-xs text-conteudo-suave sm:text-sm">
          {opcao.servicoNome} · {formatarDuracaoMinutos(opcao.duracaoMinutos)}
          {quando && ` · ${quando}`}
          {cliente && ` · ${cliente.tipo === "conta" ? cliente.nome : `${cliente.nome} (sem conta)`}`}
        </span>
      </div>
      <span className="hidden text-base font-bold tabular-nums text-conteudo sm:inline">{formatarPrecoCentavos(opcao.precoCentavos)}</span>
      <div className="shrink-0">{acao}</div>
    </div>
  );
}

/* ---------- Confirmado ---------- */

function Confirmado({ agendamento, aoNovo, aoVoltar }: { agendamento: Agendamento; aoNovo: () => void; aoVoltar: () => void }) {
  const cliente = agendamento.clienteExterno ? `${agendamento.clienteExterno.nome} (sem conta no Jaaa)` : agendamento.cliente.nomeExibicao;
  return (
    <section data-agendamento-confirmado-pagina aria-live="polite" className="flex max-w-xl flex-col gap-4 rounded-jaa border border-borda p-5">
      <p className="flex items-center gap-2 text-lg font-bold text-conteudo">
        <IconeCheck aria-hidden="true" className="h-5 w-5 text-marca" /> Agendamento confirmado
      </p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-conteudo-suave">Cliente</dt>
        <dd className="text-conteudo [overflow-wrap:anywhere]">{cliente}</dd>
        <dt className="text-conteudo-suave">Serviço</dt>
        <dd className="text-conteudo">
          {agendamento.servico.nome} · {formatarDuracaoMinutos(agendamento.servico.duracaoMinutos)}
        </dd>
        <dt className="text-conteudo-suave">Profissional</dt>
        <dd className="text-conteudo">{agendamento.profissional.nomeExibicao}</dd>
        <dt className="text-conteudo-suave">Quando</dt>
        <dd className="text-conteudo">
          {rotuloDiaCompleto(agendamento.data)} às {agendamento.hora}
        </dd>
        <dt className="text-conteudo-suave">Valor</dt>
        <dd className="text-conteudo">{formatarPrecoCentavos(agendamento.servico.precoCentavos)}</dd>
      </dl>
      {agendamento.clienteExterno && <p className="text-xs text-conteudo-suave">Cliente sem conta: não recebe avisos nem lembretes pelo Jaaa.</p>}
      <div className="flex flex-wrap gap-2">
        <Botao data-agendar-outro onClick={aoNovo}>
          <IconeMais className="h-4 w-4" /> Agendar outro cliente
        </Botao>
        <Botao aparencia="secundario" onClick={aoVoltar}>
          Voltar à agenda
        </Botao>
      </div>
    </section>
  );
}
