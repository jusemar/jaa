"use client";

import { dataLocalDoInstante, somarDias, textoJanelaAgendamento, type AgendaDaIdentidade, type AgendaDoDia, type ResumoMesAgenda } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { avisar } from "@/components/ui/avisos";
import { IconeInformacao, IconeLixeira, IconeMais, IconeSetaBaixo } from "@/components/ui/icones";
import { Aviso, Botao, BotaoIcone, Carregando, CampoTexto } from "@/components/ui/primitivos";
import { FolhaAgendamento } from "@/features/agendamentos/components/area-agendamentos";
import { rotuloMes, semanasDoMes } from "@/features/agendar/lib/fluxo-agendar";
import { ouvirAgendamentoCriado } from "@/features/agendar/lib/abrir-agendar";
import { PaginaAgendarCliente } from "@/features/agendar/components/pagina-agendar-cliente";
import { mudarAgendamento } from "@/features/agendamentos/lib/api-agendamentos";
import { AcaoRapida } from "@/features/atendimentos/components/acao-rapida";
import { executarAcaoPrincipal } from "@/features/atendimentos/components/operacao-do-atendimento";
import { AVISO_DA_ACAO, ROTULO_ACAO_PRINCIPAL, acaoRapida, type AcaoPrincipal } from "@/features/atendimentos/lib/apresentacao-atendimento";
import { useAgendaDaIdentidade } from "../hooks/use-agenda-da-identidade";
import { adicionarBloqueio, ativarAgenda, buscarAgendaDoDia, buscarResumoDoMes, removerBloqueio } from "../lib/api-agenda";
import { FilaDeEspera, FluxoEncaixe, FluxoImprevisto } from "@/features/atendimentos/components/ferramentas-do-dia";
import { chavePreferenciasServicos } from "../lib/preferencias-servicos";
import { ServicosDaAgenda } from "./servicos-da-agenda";
import { ConfiguracaoAgenda, type ConfiguracaoDaAgenda } from "./configuracao-agenda";
import { arrumarDia, mesDe, mesVizinho, textoBloqueio, tituloDoDia, type BloqueioDoDia } from "../lib/apresentacao-agenda";
import { ListaAgenda } from "./lista-agenda";
import { AgendaUnificada } from "@/features/equipe/components/agenda-equipe";
import { useAgendaAtualizada } from "../hooks/use-agenda-atualizada";
import { AbasAgenda, CabecalhoAgenda, CartaoAgenda, LinhaAgendamento, VazioAgenda } from "./visual-agenda";

type Modo = "dia" | "proximos" | "mes" | "anteriores";

// Visões da operação: o dia, os próximos, o mês e o histórico (anteriores) — como no protótipo aprovado.
const MODOS: ReadonlyArray<readonly [Modo, string]> = [
  ["dia", "Dia"],
  ["proximos", "Próximos"],
  ["mes", "Mês"],
  ["anteriores", "Histórico"],
];

export type SecaoAgenda = "agenda" | "fila" | "atividades" | ConfiguracaoDaAgenda;

// Navegação INTERNA da área: a operação (Agenda), o que ela oferece (Serviços; id interno "atividades") e a configuração, uma de cada vez.
export const SECOES_AGENDA: ReadonlyArray<{ id: SecaoAgenda; rotulo: string }> = [
  { id: "agenda", rotulo: "Agenda" },
  { id: "fila", rotulo: "Fila" },
  { id: "atividades", rotulo: "Serviços" },
  { id: "regras", rotulo: "Regras" },
  { id: "bloqueios", rotulo: "Bloqueios" },
  { id: "lembretes", rotulo: "Lembretes" },
];

/**
 * AGENDA — a agenda da identidade PESSOAL (com ou sem Perfil Profissional: é uma só, pelas rotas
 * `/agenda/...`), na linguagem visual do protótipo aprovado (`visual-agenda.tsx`, só desta área):
 * - Agenda: a operação — Dia (abre em HOJE), Próximos e Histórico (listas paginadas no servidor, do mais
 *   tarde ao mais cedo) e Mês;
 * - Serviços: o que a agenda oferece, com o serviço como item principal e a atividade como categoria (com os horários dela);
 * - Regras, Bloqueios e Lembretes: como a agenda recebe reservas (`ConfiguracaoAgenda`).
 * A agenda é lida UMA vez aqui e repassada; desativada, tudo continua acessível (histórico, próximos,
 * configuração) com o aviso e o "Reativar Agenda". Detalhe e ações de cada agendamento são os da gestão
 * (as ações vêm do servidor), na MESMA folha que abre pela conversa.
 */
export function AreaAgenda({
  euIdentidadeId,
  euNome = "",
  euFotoUrl = null,
  identidadePessoalId = null,
  secaoInicial = "agenda",
  recemAtivada = false,
  equipe = null,
}: {
  /*
   * Empresa com EQUIPE: a Agenda é UNIFICADA — os atendimentos dos profissionais pela empresa (por profissional,
   * "Todos os profissionais" ou um só) e os diretos da agenda dela; a fila e o "Agendar cliente" são os da empresa.
   */
  equipe?: { empresaId: string; empresaIdentidadeId: string; fusoHorario: string } | null;
  euIdentidadeId: string;
  // Quem é o dono desta agenda (aparece no resumo do "Agendar cliente").
  euNome?: string;
  euFotoUrl?: string | null;
  // A conta (sua identidade pessoal): com a atuante, nomeia as preferências de tela guardadas no navegador.
  identidadePessoalId?: string | null;
  secaoInicial?: SecaoAgenda | undefined;
  recemAtivada?: boolean;
}) {
  const { agenda, erroCarga, erroAcao, pendente, aplicar, adotar } = useAgendaDaIdentidade();
  const [secao, setSecao] = useState<SecaoAgenda>(secaoInicial);
  const [modo, setModo] = useState<Modo>("dia");
  const [data, setData] = useState<string | null>(null);
  const [encaixando, setEncaixando] = useState(false);
  const [imprevisto, setImprevisto] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  const [versaoDia, setVersaoDia] = useState(0);
  const [paginaServicos, setPaginaServicos] = useState(false);
  // "Agendar" (cliente novo): página ampla no lugar da área. Pela conversa, o cliente já vem escolhido (outro fluxo).
  const [agendandoCliente, setAgendandoCliente] = useState(false);

  function abrirDia(dia: string) {
    setData(dia);
    setModo("dia");
  }

  if (agenda === undefined) return erroCarga ? <Aviso tom="erro">{erroCarga}</Aviso> : <Carregando texto="Carregando a agenda…" />;
  if (agendandoCliente && equipe) {
    return (
      <PaginaAgendarCliente
        fonte={{ tipo: "equipe", titulo: euNome, empresaId: equipe.empresaId, empresaIdentidadeId: equipe.empresaIdentidadeId }}
        euIdentidadeId={equipe.empresaIdentidadeId}
        aoVoltar={() => {
          setAgendandoCliente(false);
          setVersaoDia((atual) => atual + 1);
        }}
      />
    );
  }
  if (agenda === null && equipe) {
    // Empresa com equipe que ainda não ativou a agenda própria: os atendimentos da equipe continuam aqui.
    return (
      <div data-area-agenda="unificada-sem-agenda" className="flex flex-col gap-6">
        <CabecalhoAgenda
          titulo="Agenda"
          subtitulo="Gerencie os atendimentos da sua empresa."
          acao={
            <Botao data-agendar-cliente className="sm:!min-h-10" onClick={() => setAgendandoCliente(true)}>
              <IconeMais className="h-4 w-4" /> Agendar cliente
            </Botao>
          }
        />
        <AgendaUnificada key={versaoDia} empresaId={equipe.empresaId} empresaIdentidadeId={equipe.empresaIdentidadeId} fusoPadrao={equipe.fusoHorario} />
        <Aviso>
          Serviços, regras, bloqueios e lembretes da empresa aparecem aqui depois de ativar a Agenda.{" "}
          <button type="button" className="font-medium underline" onClick={() => void aplicar(ativarAgenda(), { sucesso: "Agenda ativada", chave: "agenda-ativar" })}>
            Ativar Agenda
          </button>
        </Aviso>
      </div>
    );
  }
  if (agenda === null) {
    // Sem agenda (ex.: aberta por um link antigo): o mesmo convite do Perfil, sem desvio.
    return (
      <div data-area-agenda="sem-agenda" className="flex flex-col gap-6">
        <CabecalhoAgenda titulo="Agenda" />
        <VazioAgenda
          titulo="Agenda"
          texto="Organize seus horários e receba agendamentos diretamente pelo Jaaa."
          acao={
            <Botao data-ativar-agenda carregando={pendente === "agenda-ativar"} textoCarregando="Ativando…" onClick={() => void aplicar(ativarAgenda(), { sucesso: "Agenda ativada", chave: "agenda-ativar" }).then((nova) => nova && setSecao("atividades"))}>
              Ativar Agenda
            </Botao>
          }
        />
      </div>
    );
  }

  const props = { agenda, aplicar, pendente };
  if (agendandoCliente) {
    return (
      <PaginaAgendarCliente
        fonte={{ tipo: "agenda", titulo: euNome, eu: { identidadeId: euIdentidadeId, nome: euNome, fotoUrl: euFotoUrl } }}
        euIdentidadeId={euIdentidadeId}
        aoVoltar={() => {
          setAgendandoCliente(false);
          setVersaoDia((atual) => atual + 1);
        }}
      />
    );
  }
  // Página de Horários e agendamento aberta (dentro de Serviços): ela tem o próprio cabeçalho; o da área e as abas
  // saem de cena (no MESMO lugar da árvore, para Serviços não ser remontado e perder a página).
  const emPagina = paginaServicos && secao === "atividades";
  // Imprevisto, Encaixar e Agendar são da OPERAÇÃO: aparecem na Agenda e na Fila, não competem com Serviços nem com a configuração.
  const acoesDaOperacao = secao === "agenda" || secao === "fila";
  return (
    <div data-area-agenda className="flex flex-col gap-6">
      {!emPagina && <CabecalhoAgenda
        titulo="Agenda"
        subtitulo={equipe ? "Gerencie os atendimentos da sua empresa." : "Seus atendimentos, o que você oferece e como recebe reservas."}
        acao={
          // Empresa com equipe: Imprevisto e Encaixar ficam na barra da agenda unificada; aqui, só "Agendar cliente".
          equipe && acoesDaOperacao ? (
            <Botao data-agendar-cliente className="sm:!min-h-10" onClick={() => setAgendandoCliente(true)}>
              <IconeMais className="h-4 w-4" /> Agendar cliente
            </Botao>
          ) : (
          // O dono da agenda agenda um cliente (combinou direto com ele): começa escolhendo quem.
          agenda.ativa && acoesDaOperacao && (
            <div className="flex flex-wrap gap-2">
              <Botao data-imprevisto aparencia="discreto" className="sm:!min-h-10" onClick={() => setImprevisto(true)}>
                Imprevisto
              </Botao>
              <Botao data-encaixar aparencia="secundario" className="sm:!min-h-10" onClick={() => setEncaixando(true)}>
                Encaixar
              </Botao>
              <Botao data-agendar-cliente className="sm:!min-h-10" onClick={() => setAgendandoCliente(true)}>
                <IconeMais className="h-4 w-4" /> Agendar
              </Botao>
            </div>
          ))
        }
      />}

      {!agenda.ativa && !emPagina && (
        <div data-agenda-desativada role="status" className="flex flex-col gap-3 rounded-xl border border-borda bg-superficie-suave px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="flex flex-col">
            <span className="text-sm font-bold text-conteudo">Agenda desativada</span>
            <span className="text-sm text-conteudo-suave">Novos agendamentos não estão disponíveis.</span>
          </span>
          <Botao data-reativar-agenda aparencia="secundario" carregando={pendente === "agenda-ativar"} textoCarregando="Reativando…" disabled={pendente !== null} onClick={() => void aplicar(ativarAgenda(), { sucesso: "Agenda reativada", chave: "agenda-ativar" })}>
            Reativar Agenda
          </Botao>
        </div>
      )}

      {!emPagina && <AbasAgenda rotulo="Seções da Agenda" larga opcoes={SECOES_AGENDA.map((item) => [item.id, item.rotulo] as const)} valor={secao} aoMudar={setSecao} />}

      {secao === "atividades" && (
        <ServicosDaAgenda
          {...props}
          erroAcao={erroAcao}
          recemAtivada={recemAtivada}
          aoMudarPagina={setPaginaServicos}
          aoAbrirRegras={() => setSecao("regras")}
          chavePreferencias={identidadePessoalId ? chavePreferenciasServicos(identidadePessoalId, euIdentidadeId) : null}
        />
      )}
      {/* Só Serviços usa a largura toda (lista gerencial); as outras seções mantêm a coluna de leitura de sempre. */}
      <div className={secao === "atividades" || (equipe && secao === "agenda") ? "contents" : "flex w-full max-w-3xl flex-col gap-6"}>
      {/* A fila é UMA por agenda: com equipe, a da empresa (profissional específico ou qualquer um). */}
      {secao === "fila" &&
        (equipe ? (
          <FilaDeEspera porta="equipe" empresaIdentidadeId={equipe.empresaIdentidadeId} euIdentidadeId={equipe.empresaIdentidadeId} aoAtender={() => setVersaoDia((atual) => atual + 1)} />
        ) : (
          <FilaDeEspera porta="agenda" empresaIdentidadeId={null} euIdentidadeId={euIdentidadeId} aoAtender={() => setVersaoDia((atual) => atual + 1)} />
        ))}
      {encaixando && <FluxoEncaixe porta="agenda" empresaIdentidadeId={null} euIdentidadeId={euIdentidadeId} aoFechar={() => setEncaixando(false)} aoCriar={() => setVersaoDia((atual) => atual + 1)} />}
      {imprevisto && (
        <FluxoImprevisto
          porta="agenda"
          hoje={dataLocalDoInstante(new Date(), agenda.fusoHorario)}
          profissionais={[]}
          aoFechar={() => {
            setImprevisto(false);
            setVersaoDia((atual) => atual + 1);
          }}
          aoAbrirAgendamento={(id) => {
            setImprevisto(false);
            setAberto(id);
          }}
        />
      )}
      {aberto && <FolhaAgendamento papel="profissional" agendamentoId={aberto} aoFechar={() => setAberto(null)} aoMudar={() => setVersaoDia((atual) => atual + 1)} />}
      {secao !== "agenda" && secao !== "fila" && secao !== "atividades" && <ConfiguracaoAgenda parte={secao} {...props} erroAcao={erroAcao} aoIrParaAtividades={() => setSecao("atividades")} />}

      {secao === "agenda" && equipe && (
        <>
          <LinhaDaJanela agenda={agenda} aoAbrirRegras={() => setSecao("regras")} aoAbrirAtividades={() => setSecao("atividades")} />
          <AgendaUnificada key={versaoDia} empresaId={equipe.empresaId} empresaIdentidadeId={equipe.empresaIdentidadeId} fusoPadrao={agenda.fusoHorario} />
        </>
      )}
      {secao === "agenda" && !equipe && (
        <>
          <LinhaDaJanela agenda={agenda} aoAbrirRegras={() => setSecao("regras")} aoAbrirAtividades={() => setSecao("atividades")} />
          <AbasAgenda rotulo="Como ver a agenda" larga opcoes={MODOS} valor={modo} aoMudar={setModo} />
          {modo === "dia" && <VisaoDoDia key={versaoDia} data={data} aoMudarData={setData} aoVerProximos={() => setModo("proximos")} aoMudarAgenda={adotar} />}
          {modo === "proximos" && <ListaAgenda key="proximos" situacao="proximos" />}
          {modo === "anteriores" && <ListaAgenda key="anteriores" situacao="anteriores" />}
          {modo === "mes" && <VisaoDoMes dataInicial={data} aoAbrirDia={abrirDia} />}
        </>
      )}
      </div>
    </div>
  );
}

/**
 * Uma linha só com o que LIMITA o cliente (até quando marca e em quais atividades), para ninguém achar
 * que a agenda quebrou porque os dias depois do limite estão cinza. Leitura da agenda e do "hoje" do
 * servidor; a regra continua sendo a do servidor. Sem atividade ainda: o convite para criar a primeira.
 */
function LinhaDaJanela({ agenda, aoAbrirRegras, aoAbrirAtividades }: { agenda: AgendaDaIdentidade; aoAbrirRegras: () => void; aoAbrirAtividades: () => void }) {
  const [hoje, setHoje] = useState<string | null>(null);
  useEffect(() => {
    let ativo = true;
    void buscarAgendaDoDia().then((resposta) => ativo && resposta.ok && setHoje(resposta.dados.hoje));
    return () => {
      ativo = false;
    };
  }, []);
  if (agenda.atividades.length === 0) {
    return (
      <VazioAgenda
        titulo="Cadastre seu primeiro serviço"
        texto="Informe nome, preço e duração. Os clientes agendam nos horários que você definir."
        acao={
          <Botao data-criar-primeira-atividade onClick={aoAbrirAtividades}>
            <IconeMais className="h-4 w-4" /> Cadastrar serviço
          </Botao>
        }
      />
    );
  }
  if (!hoje) return null;
  const recebendo = agenda.atividades.filter((atividade) => atividade.permiteAgendamento);
  const ultima = somarDias(hoje, agenda.janelaMaximaDias);
  return (
    <button type="button" data-linha-janela onClick={aoAbrirRegras} className="flex items-start gap-2 rounded-xl border border-borda bg-superficie px-4 py-3 text-left text-sm text-conteudo hover:border-marca/40">
      <IconeInformacao className="mt-0.5 h-4 w-4 shrink-0 text-marca" aria-hidden="true" />
      <span className="min-w-0">
        {recebendo.length > 0 && agenda.ativa ? (
          <>
            Clientes podem marcar até <b>{`${ultima.slice(8, 10)}/${ultima.slice(5, 7)}`}</b> ({textoJanelaAgendamento(agenda.janelaMaximaDias)}) em {recebendo.map((atividade) => atividade.nome).join(" e ")}.
          </>
        ) : (
          <>Nenhum serviço está recebendo agendamentos agora.</>
        )}{" "}
        <span className="font-medium text-marca-forte">Regras</span>
      </span>
    </button>
  );
}

function VisaoDoDia({
  data,
  aoMudarData,
  aoVerProximos,
  aoMudarAgenda,
}: {
  data: string | null;
  aoMudarData: (data: string) => void;
  aoVerProximos: () => void;
  // Bloqueio feito/removido aqui: a seção Bloqueios (mesma agenda) já mostra o novo estado.
  aoMudarAgenda: (agenda: AgendaDaIdentidade | null) => void;
}) {
  const [agenda, setAgenda] = useState<AgendaDoDia | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const [bloqueando, setBloqueando] = useState(false);

  const carregar = useCallback(async () => {
    const resposta = await buscarAgendaDoDia(data ?? undefined);
    if (!resposta.ok) return setErro(resposta.mensagem);
    setErro(null);
    setAgenda(resposta.dados);
  }, [data]);

  useEffect(() => {
    void Promise.resolve().then(carregar);
    // Agendou alguém pelo "+ Agendar" (ou pela conversa): o dia aberto se atualiza.
    return ouvirAgendamentoCriado(() => void carregar());
  }, [carregar]);
  // A empresa (ou outra tela) mudou um atendimento desta agenda: o dia acompanha sem F5.
  useAgendaAtualizada(() => void carregar());

  async function remover(bloqueio: BloqueioDoDia) {
    const resposta = await removerBloqueio(bloqueio.id);
    if (!resposta.ok) return avisar.erro(resposta.mensagem);
    avisar.sucesso("Bloqueio removido");
    aoMudarAgenda(resposta.dados.agenda);
    void carregar();
  }

  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!agenda || (data && agenda.data !== data)) return <Carregando texto="Carregando o dia…" />;

  const { diaInteiro, itens } = arrumarDia(agenda);
  const ehHoje = agenda.data === agenda.hoje;
  const vazio = agenda.agendamentos.length === 0;
  const seta = "grid h-11 w-11 shrink-0 place-items-center rounded-lg text-conteudo hover:bg-superficie-suave sm:h-9 sm:w-9";

  return (
    <section aria-labelledby="titulo-do-dia" className="flex flex-col gap-3">
      <CartaoAgenda className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Dia anterior" className={seta} onClick={() => aoMudarData(somarDias(agenda.data, -1))}>
            <IconeSetaBaixo className="h-4 w-4 rotate-90" />
          </button>
          <h2 id="titulo-do-dia" data-titulo-dia className="fonte-display min-w-0 flex-1 text-center text-base font-bold text-conteudo first-letter:uppercase sm:min-w-48">
            {tituloDoDia(agenda.data, agenda.hoje)}
          </h2>
          <button type="button" aria-label="Próximo dia" className={seta} onClick={() => aoMudarData(somarDias(agenda.data, 1))}>
            <IconeSetaBaixo className="h-4 w-4 -rotate-90" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!ehHoje && (
            <Botao aparencia="discreto" onClick={() => aoMudarData(agenda.hoje)}>
              Voltar para hoje
            </Botao>
          )}
          <label className="flex items-center gap-2 text-sm text-conteudo-suave">
            <span className="sr-only">Ir para a data</span>
            <input type="date" value={agenda.data} onChange={(evento) => evento.target.value && aoMudarData(evento.target.value)} className="min-h-11 rounded-lg border border-borda bg-superficie px-2 text-sm text-conteudo sm:min-h-9" />
          </label>
        </div>
      </CartaoAgenda>

      {bloqueando && (
        <FormularioBloqueio
          data={agenda.data}
          aoFechar={() => setBloqueando(false)}
          aoBloquear={(nova) => {
            aoMudarAgenda(nova);
            void carregar();
          }}
        />
      )}

      {diaInteiro.map((bloqueio) => (
        <div key={bloqueio.id} data-bloqueio-dia className="flex items-center gap-3 rounded-xl bg-perigo/10 px-4 py-3 text-sm text-perigo">
          <span className="min-w-0 flex-1 font-medium">Bloqueado: {textoBloqueio(bloqueio)}</span>
          <BotaoIcone aria-label={`Remover: ${textoBloqueio(bloqueio)}`} title="Remover bloqueio" onClick={() => void remover(bloqueio)}>
            <IconeLixeira className="h-4 w-4" />
          </BotaoIcone>
        </div>
      ))}

      {vazio && diaInteiro.length === 0 && (
        <VazioAgenda
          titulo={ehHoje ? "Nenhum atendimento hoje" : "Nenhum atendimento neste dia"}
          texto="Quando um cliente marcar, o horário aparece aqui."
          // O dia seguinte já está na seta "›" logo acima: aqui, só o caminho para o que vem.
          acao={
            <Botao aparencia="secundario" onClick={aoVerProximos}>
              Ver próximos atendimentos
            </Botao>
          }
        />
      )}

      {itens.length > 0 && (
        <ol className="flex flex-col gap-3" aria-label="Atendimentos e bloqueios do dia">
          {itens.map((item) =>
            item.tipo === "agendamento" ? (
              <li key={item.agendamento.id}>
                <LinhaAgendamento agendamento={item.agendamento} aoAbrir={() => setAbertoId(item.agendamento.id)} />
                {acaoRapida(item.agendamento) && (
                  <div className="mt-1 flex justify-end">
                    <AcaoRapida
                      rotulo={ROTULO_ACAO_PRINCIPAL[acaoRapida(item.agendamento) as AcaoPrincipal]}
                      ocupado={false}
                      aoTocar={() => {
                        const acao = acaoRapida(item.agendamento) as AcaoPrincipal;
                        void executarAcaoPrincipal(acao, "profissional", item.agendamento.id, () => mudarAgendamento("profissional", item.agendamento.id, "concluir")).then((resposta) => {
                          if (!resposta.ok) return avisar.erro(resposta.mensagem);
                          avisar.sucesso(AVISO_DA_ACAO[acao]);
                          void carregar();
                        });
                      }}
                    />
                  </div>
                )}
              </li>
            ) : (
              <li key={item.bloqueio.id} data-bloqueio-horario className="flex items-center gap-4 rounded-xl bg-perigo/5 px-4 py-3">
                <span className="w-14 shrink-0 text-center">
                  <span className="fonte-display block text-base font-bold leading-none text-perigo">{item.bloqueio.horaInicio}</span>
                  <span className="mt-1 block text-xs text-conteudo-suave">até {item.bloqueio.horaFim}</span>
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-medium text-perigo">Bloqueado · {textoBloqueio(item.bloqueio)}</span>
                </span>
                <BotaoIcone aria-label={`Remover: ${textoBloqueio(item.bloqueio)} ${item.bloqueio.horaInicio}`} title="Remover bloqueio" onClick={() => void remover(item.bloqueio)}>
                  <IconeLixeira className="h-4 w-4" />
                </BotaoIcone>
              </li>
            ),
          )}
        </ol>
      )}

      {!bloqueando && (
        <div>
          <Botao aparencia="discreto" onClick={() => setBloqueando(true)}>
            Bloquear horário{ehHoje ? " hoje" : ""}
          </Botao>
        </div>
      )}

      {abertoId && <FolhaAgendamento papel="profissional" agendamentoId={abertoId} aoFechar={() => setAbertoId(null)} aoMudar={() => void carregar()} />}
    </section>
  );
}

/** Bloqueio rápido NESTE dia (dia inteiro ou um horário). Férias e períodos longos: seção Bloqueios. */
function FormularioBloqueio({ data, aoFechar, aoBloquear }: { data: string; aoFechar: () => void; aoBloquear: (agenda: AgendaDaIdentidade | null) => void }) {
  const [diaInteiro, setDiaInteiro] = useState(false);
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function bloquear() {
    if (!diaInteiro && (!inicio || !fim)) return setErro("Informe o início e o fim do horário.");
    setEnviando(true);
    const resposta = await adicionarBloqueio({ dataInicio: data, ...(diaInteiro ? {} : { horaInicio: inicio, horaFim: fim }), ...(motivo.trim() ? { motivo } : {}) });
    setEnviando(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    avisar.sucesso("Bloqueio salvo");
    aoBloquear(resposta.dados.agenda);
    aoFechar();
  }

  return (
    <CartaoAgenda>
      <form
        aria-label="Bloquear horário"
        className="flex flex-col gap-3 p-4"
        onSubmit={(evento) => {
          evento.preventDefault();
          void bloquear();
        }}
      >
        <div role="radiogroup" aria-label="O que bloquear" className="flex flex-wrap gap-2">
          {(
            [
              [false, "Só um horário"],
              [true, "Dia inteiro"],
            ] as const
          ).map(([valor, rotulo]) => (
            <button
              key={rotulo}
              type="button"
              role="radio"
              aria-checked={diaInteiro === valor}
              onClick={() => setDiaInteiro(valor)}
              className={`inline-flex min-h-11 items-center rounded-full border px-3 text-sm font-medium sm:min-h-9 ${diaInteiro === valor ? "border-marca bg-marca-suave text-marca" : "border-borda bg-superficie text-conteudo-suave"}`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        {!diaInteiro && (
          <div className="grid grid-cols-2 gap-3">
            <CampoTexto id="agenda-bloqueio-inicio" type="time" rotulo="Das" value={inicio} onChange={(evento) => setInicio(evento.target.value)} />
            <CampoTexto id="agenda-bloqueio-fim" type="time" rotulo="Até" value={fim} onChange={(evento) => setFim(evento.target.value)} />
          </div>
        )}
        <CampoTexto id="agenda-bloqueio-motivo" rotulo="Motivo (opcional, só você vê)" placeholder="Ex.: compromisso" maxLength={80} value={motivo} onChange={(evento) => setMotivo(evento.target.value)} />
        {erro && (
          <p role="alert" className="text-xs text-perigo">
            {erro}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Botao type="submit" carregando={enviando} disabled={enviando}>
            Bloquear
          </Botao>
          <Botao aparencia="discreto" disabled={enviando} onClick={aoFechar}>
            Cancelar
          </Botao>
        </div>
      </form>
    </CartaoAgenda>
  );
}

function VisaoDoMes({ dataInicial, aoAbrirDia }: { dataInicial: string | null; aoAbrirDia: (data: string) => void }) {
  const [mes, setMes] = useState<string | null>(dataInicial ? mesDe(dataInicial) : null);
  const [resumo, setResumo] = useState<ResumoMesAgenda | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    void (async () => {
      // Sem mês escolhido: o mês de HOJE no fuso do profissional (o servidor sabe qual é).
      let alvo = mes;
      if (!alvo) {
        const hoje = await buscarAgendaDoDia();
        if (!hoje.ok) {
          if (ativo) setErro(hoje.mensagem);
          return;
        }
        alvo = mesDe(hoje.dados.hoje);
      }
      const resposta = await buscarResumoDoMes(alvo);
      if (!ativo) return;
      if (resposta.ok) {
        setErro(null);
        setResumo(resposta.dados);
        if (!mes) setMes(alvo);
      } else setErro(resposta.mensagem);
    })();
    return () => {
      ativo = false;
    };
  }, [mes]);

  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!resumo || (mes && resumo.mes !== mes)) return <Carregando texto="Carregando o mês…" />;
  const porDia = new Map(resumo.dias.map((dia) => [dia.data, dia]));
  const [ano, numero] = [Number(resumo.mes.slice(0, 4)), Number(resumo.mes.slice(5, 7))];
  const seta = "grid h-11 w-11 place-items-center rounded-lg text-conteudo hover:bg-superficie-suave";

  return (
    <CartaoAgenda className="flex flex-col gap-3 p-4">
      <section aria-label={rotuloMes({ ano, mes: numero })} className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <button type="button" aria-label="Mês anterior" className={seta} onClick={() => setMes(mesVizinho(resumo.mes, -1))}>
            <IconeSetaBaixo className="h-4 w-4 rotate-90" />
          </button>
          <h2 className="fonte-display text-base font-bold text-conteudo" aria-live="polite">
            {rotuloMes({ ano, mes: numero })}
          </h2>
          <button type="button" aria-label="Próximo mês" className={seta} onClick={() => setMes(mesVizinho(resumo.mes, 1))}>
            <IconeSetaBaixo className="h-4 w-4 -rotate-90" />
          </button>
        </div>
        <div role="grid" className="grid grid-cols-7 gap-1 text-center">
          {["D", "S", "T", "Q", "Q", "S", "S"].map((letra, posicao) => (
            <span key={posicao} role="columnheader" className="text-xs font-medium text-conteudo-suave">
              {letra}
            </span>
          ))}
          {semanasDoMes({ ano, mes: numero })
            .flat()
            .map((data, posicao) => {
              if (!data) return <span key={posicao} aria-hidden="true" />;
              const dia = porDia.get(data);
              const quantos = dia?.agendamentos ?? 0;
              const bloqueado = dia?.bloqueio === "dia";
              const parcial = dia?.bloqueio === "parcial";
              const rotulo = `${Number(data.slice(8, 10))}${quantos > 0 ? `, ${quantos} ${quantos === 1 ? "atendimento" : "atendimentos"}` : ""}${bloqueado ? ", bloqueado" : parcial ? ", com bloqueio" : ""}`;
              return (
                <button
                  key={data}
                  type="button"
                  role="gridcell"
                  data-dia-mes={data}
                  aria-label={rotulo}
                  onClick={() => aoAbrirDia(data)}
                  className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-sm transition hover:bg-superficie-suave ${data === resumo.hoje ? "ring-2 ring-ouro" : ""} ${
                    bloqueado ? "bg-perigo/15 text-perigo" : parcial ? "bg-perigo/5 text-conteudo" : "text-conteudo"
                  }`}
                >
                  <span className={quantos > 0 ? "font-bold" : ""}>{Number(data.slice(8, 10))}</span>
                  {quantos > 0 && <span className="rounded-full bg-marca px-1.5 text-[10px] font-bold leading-4 text-marca-conteudo">{quantos}</span>}
                </button>
              );
            })}
        </div>
        <ul aria-label="Legenda" className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-conteudo-suave">
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="rounded-full bg-marca px-1.5 text-[10px] font-bold leading-4 text-marca-conteudo">2</span> Atendimentos marcados
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-3 w-3 rounded bg-perigo/15" /> Dia bloqueado
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-3 w-3 rounded bg-perigo/5 ring-1 ring-perigo/20" /> Bloqueio em parte do dia
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-3 w-3 rounded ring-2 ring-ouro" /> Hoje
          </li>
        </ul>
        <p className="text-xs text-conteudo-suave">Toque num dia para ver os atendimentos e bloquear horários.</p>
      </section>
    </CartaoAgenda>
  );
}
