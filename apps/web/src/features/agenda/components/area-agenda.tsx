"use client";

import { somarDias, textoJanelaAgendamento, type AgendaDoDia, type ResumoMesAgenda } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { avisar } from "@/components/ui/avisos";
import { IconeInformacao, IconeLixeira, IconeMais, IconeSetaBaixo } from "@/components/ui/icones";
import { Aviso, Botao, BotaoIcone, Carregando, CampoTexto } from "@/components/ui/primitivos";
import { FolhaAgendamento } from "@/features/agendamentos/components/area-agendamentos";
import { rotuloMes, semanasDoMes } from "@/features/agendar/lib/fluxo-agendar";
import { usePerfilProfissionalDoDono } from "@/features/profissional/hooks/use-perfil-profissional-do-dono";
import { adicionarBloqueioAgenda, removerBloqueioAgenda } from "@/features/profissional/lib/api-perfil-profissional";
import { abrirAgendarCliente, ouvirAgendamentoCriado } from "@/features/agendar/lib/abrir-agendar";
import { buscarAgendaDoDia, buscarResumoDoMes } from "../lib/api-agenda";
import { ConfiguracaoAgenda, type ConfiguracaoDaAgenda } from "./configuracao-agenda";
import { arrumarDia, mesDe, mesVizinho, textoBloqueio, tituloDoDia, type BloqueioDoDia } from "../lib/apresentacao-agenda";
import { ListaAgenda } from "./lista-agenda";
import { AbasAgenda, CabecalhoAgenda, CartaoAgenda, LinhaAgendamento, VazioAgenda } from "./visual-agenda";

type Modo = "dia" | "proximos" | "mes" | "anteriores";

// Visões da operação: o dia, os próximos, o mês e o histórico (anteriores) — como no protótipo aprovado.
const MODOS: ReadonlyArray<readonly [Modo, string]> = [
  ["dia", "Dia"],
  ["proximos", "Próximos"],
  ["mes", "Mês"],
  ["anteriores", "Histórico"],
];

export type SecaoAgenda = "agenda" | ConfiguracaoDaAgenda;

// Navegação INTERNA da área: a operação (Agenda) e a configuração dela, uma de cada vez.
export const SECOES_AGENDA: ReadonlyArray<{ id: SecaoAgenda; rotulo: string }> = [
  { id: "agenda", rotulo: "Agenda" },
  { id: "regras", rotulo: "Regras" },
  { id: "bloqueios", rotulo: "Bloqueios" },
  { id: "lembretes", rotulo: "Lembretes" },
];

/**
 * AGENDA — reservas e compromissos do profissional, separados do Perfil Profissional, na linguagem
 * visual do protótipo aprovado (`visual-agenda.tsx`, só desta área):
 * - Agenda: a operação — Dia (abre em HOJE), Próximos e Histórico (listas paginadas no servidor, do mais
 *   tarde ao mais cedo) e Mês;
 * - Regras, Bloqueios e Lembretes: como a agenda recebe reservas (`ConfiguracaoAgenda`).
 * Serviços, preços e os horários de atendimento continuam em cada atividade (área Profissional).
 * Detalhe e ações de cada agendamento são os da gestão (as ações vêm do servidor), na MESMA folha que
 * abre pela conversa; bloqueios usam as mesmas rotas da configuração.
 */
export function AreaAgenda({ secaoInicial = "agenda", aoAbrirProfissional }: { secaoInicial?: SecaoAgenda | undefined; aoAbrirProfissional?: (() => void) | undefined }) {
  const [secao, setSecao] = useState<SecaoAgenda>(secaoInicial);
  const [modo, setModo] = useState<Modo>("dia");
  const [data, setData] = useState<string | null>(null);

  function abrirDia(dia: string) {
    setData(dia);
    setModo("dia");
  }

  return (
    <div data-area-agenda className="flex flex-col gap-6">
      <CabecalhoAgenda
        titulo="Agenda"
        subtitulo="Seus atendimentos e como você recebe reservas. Serviços e horários de atendimento ficam em cada atividade."
        acao={
          // O profissional agenda um cliente (combinou direto com ele): começa escolhendo quem.
          <Botao data-agendar-cliente className="sm:!min-h-10" onClick={() => abrirAgendarCliente(null)}>
            <IconeMais className="h-4 w-4" /> Agendar
          </Botao>
        }
      />

      <AbasAgenda rotulo="Seções da Agenda" larga opcoes={SECOES_AGENDA.map((item) => [item.id, item.rotulo] as const)} valor={secao} aoMudar={setSecao} />

      {secao !== "agenda" && <ConfiguracaoAgenda parte={secao} aoAbrirProfissional={aoAbrirProfissional} />}

      {secao === "agenda" && (
        <>
          <LinhaDaJanela aoAbrirRegras={() => setSecao("regras")} />
          <AbasAgenda rotulo="Como ver a agenda" larga opcoes={MODOS} valor={modo} aoMudar={setModo} />
          {modo === "dia" && <VisaoDoDia data={data} aoMudarData={setData} aoVerProximos={() => setModo("proximos")} />}
          {modo === "proximos" && <ListaAgenda key="proximos" situacao="proximos" />}
          {modo === "anteriores" && <ListaAgenda key="anteriores" situacao="anteriores" />}
          {modo === "mes" && <VisaoDoMes dataInicial={data} aoAbrirDia={abrirDia} />}
        </>
      )}
    </div>
  );
}

/**
 * Uma linha só com o que LIMITA o cliente (até quando marca e em quais atividades), para ninguém achar
 * que a agenda quebrou porque os dias depois do limite estão cinza. Leitura do perfil e do "hoje" do
 * servidor; a regra continua sendo a do servidor.
 */
function LinhaDaJanela({ aoAbrirRegras }: { aoAbrirRegras: () => void }) {
  const { perfil } = usePerfilProfissionalDoDono();
  const [hoje, setHoje] = useState<string | null>(null);
  useEffect(() => {
    let ativo = true;
    void buscarAgendaDoDia().then((resposta) => ativo && resposta.ok && setHoje(resposta.dados.hoje));
    return () => {
      ativo = false;
    };
  }, []);
  if (!perfil || !hoje) return null;
  const recebendo = perfil.atividades.filter((atividade) => atividade.permiteAgendamento);
  const ultima = somarDias(hoje, perfil.agenda.janelaMaximaDias);
  return (
    <button type="button" data-linha-janela onClick={aoAbrirRegras} className="flex items-start gap-2 rounded-xl border border-borda bg-superficie px-4 py-3 text-left text-sm text-conteudo hover:border-marca/40">
      <IconeInformacao className="mt-0.5 h-4 w-4 shrink-0 text-marca" aria-hidden="true" />
      <span className="min-w-0">
        {recebendo.length > 0 && perfil.ativo ? (
          <>
            Clientes podem marcar até <b>{`${ultima.slice(8, 10)}/${ultima.slice(5, 7)}`}</b> ({textoJanelaAgendamento(perfil.agenda.janelaMaximaDias)}) em {recebendo.map((atividade) => atividade.nome).join(" e ")}.
          </>
        ) : (
          <>Nenhuma atividade está recebendo agendamentos agora.</>
        )}{" "}
        <span className="font-medium text-marca-forte">Regras</span>
      </span>
    </button>
  );
}

function VisaoDoDia({ data, aoMudarData, aoVerProximos }: { data: string | null; aoMudarData: (data: string) => void; aoVerProximos: () => void }) {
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

  async function remover(bloqueio: BloqueioDoDia) {
    const resposta = await removerBloqueioAgenda(bloqueio.id);
    if (!resposta.ok) return avisar.erro(resposta.mensagem);
    avisar.sucesso("Bloqueio removido");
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

      {bloqueando && <FormularioBloqueio data={agenda.data} aoFechar={() => setBloqueando(false)} aoBloquear={() => void carregar()} />}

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
function FormularioBloqueio({ data, aoFechar, aoBloquear }: { data: string; aoFechar: () => void; aoBloquear: () => void }) {
  const [diaInteiro, setDiaInteiro] = useState(false);
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function bloquear() {
    if (!diaInteiro && (!inicio || !fim)) return setErro("Informe o início e o fim do horário.");
    setEnviando(true);
    const resposta = await adicionarBloqueioAgenda({ dataInicio: data, ...(diaInteiro ? {} : { horaInicio: inicio, horaFim: fim }), ...(motivo.trim() ? { motivo } : {}) });
    setEnviando(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    avisar.sucesso("Bloqueio salvo");
    aoBloquear();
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
