"use client";

import { somarDias, type AgendaDoDia, type ResumoMesAgenda } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { avisar } from "@/components/ui/avisos";
import { IconeLixeira, IconeSetaBaixo } from "@/components/ui/icones";
import { Aviso, Botao, BotaoIcone, Cartao, Carregando, CampoTexto, EstadoVazio, Selo } from "@/components/ui/primitivos";
import { AreaAgendamentos, FolhaAgendamento } from "@/features/agendamentos/components/area-agendamentos";
import { ROTULO_STATUS_AGENDAMENTO, TOM_STATUS } from "@/features/agendamentos/lib/apresentacao-agendamentos";
import { rotuloMes, semanasDoMes } from "@/features/agendar/lib/fluxo-agendar";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { adicionarBloqueioAgenda, removerBloqueioAgenda } from "@/features/profissional/lib/api-perfil-profissional";
import { abrirAgendarCliente, ouvirAgendamentoCriado } from "@/features/agendar/lib/abrir-agendar";
import { buscarAgendaDoDia, buscarResumoDoMes } from "../lib/api-agenda";
import { ConfiguracaoAgenda, type ConfiguracaoDaAgenda } from "./configuracao-agenda";
import { arrumarDia, linhaServico, mesDe, mesVizinho, textoBloqueio, tituloDoDia, type BloqueioDoDia } from "../lib/apresentacao-agenda";

type Modo = "dia" | "proximos" | "mes";

export type SecaoAgenda = "agenda" | ConfiguracaoDaAgenda;

// Navegação INTERNA da área: a operação (Agenda) e a configuração dela, uma de cada vez.
export const SECOES_AGENDA: ReadonlyArray<{ id: SecaoAgenda; rotulo: string }> = [
  { id: "agenda", rotulo: "Agenda" },
  { id: "regras", rotulo: "Regras" },
  { id: "bloqueios", rotulo: "Bloqueios" },
  { id: "lembretes", rotulo: "Lembretes" },
];

/**
 * AGENDA — reservas e compromissos do profissional, separados do Perfil Profissional:
 * - Agenda: a operação do dia a dia (abre em HOJE): quem ele atende, quando, e o que está bloqueado;
 * - Regras, Bloqueios e Lembretes: como a agenda recebe reservas (`ConfiguracaoAgenda`).
 * Serviços, preços e os horários de atendimento continuam em cada atividade (área Profissional).
 * Detalhe e ações de cada agendamento são os da gestão (as ações vêm do servidor); bloqueios usam as
 * mesmas rotas da configuração.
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
    <div data-area-agenda className="flex flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-xl font-bold text-conteudo">Agenda</h1>
          <p className="text-sm text-conteudo-suave">Seus atendimentos e como você recebe reservas. Serviços e horários de atendimento ficam em cada atividade.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* O profissional agenda um cliente (combinou direto com ele): começa escolhendo quem. */}
          <Botao data-agendar-cliente onClick={() => abrirAgendarCliente(null)}>
            + Agendar
          </Botao>
        </div>
      </header>

      <div role="tablist" aria-label="Seções da Agenda" className="-mx-1 flex overflow-x-auto border-b border-borda">
        {SECOES_AGENDA.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            data-secao-agenda={item.id}
            aria-selected={secao === item.id}
            onClick={() => setSecao(item.id)}
            className={`flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-sm ${
              secao === item.id ? "border-marca font-bold text-conteudo" : "border-transparent text-conteudo-suave hover:text-conteudo"
            }`}
          >
            {item.rotulo}
          </button>
        ))}
      </div>

      {secao !== "agenda" && <ConfiguracaoAgenda parte={secao} aoAbrirProfissional={aoAbrirProfissional} />}

      {secao === "agenda" && (
      <div role="tablist" aria-label="Como ver a agenda" className="flex gap-2">
        {(
          [
            ["dia", "Dia"],
            ["proximos", "Próximos"],
            ["mes", "Mês"],
          ] as const
        ).map(([valor, rotulo]) => (
          <button
            key={valor}
            type="button"
            role="tab"
            aria-selected={modo === valor}
            onClick={() => setModo(valor)}
            className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium sm:min-h-9 ${
              modo === valor ? "border-marca bg-marca-suave text-marca" : "border-borda bg-superficie text-conteudo-suave hover:text-conteudo"
            }`}
          >
            {rotulo}
          </button>
        ))}
      </div>
      )}

      {secao === "agenda" && modo === "dia" && <VisaoDoDia data={data} aoMudarData={setData} aoVerProximos={() => setModo("proximos")} />}
      {secao === "agenda" && modo === "proximos" && <AreaAgendamentos papel="profissional" titulo="Próximos atendimentos" descricao="Do mais cedo ao mais tarde. Em Anteriores, os que já passaram ou foram cancelados." />}
      {secao === "agenda" && modo === "mes" && <VisaoDoMes dataInicial={data} aoAbrirDia={abrirDia} />}
    </div>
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

  return (
    <section aria-labelledby="titulo-do-dia" className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <BotaoIcone aria-label="Dia anterior" onClick={() => aoMudarData(somarDias(agenda.data, -1))}>
          <IconeSetaBaixo className="h-4 w-4 rotate-90" />
        </BotaoIcone>
        <h2 id="titulo-do-dia" data-titulo-dia className="min-w-0 flex-1 text-center text-base font-bold text-conteudo first-letter:uppercase">
          {tituloDoDia(agenda.data, agenda.hoje)}
        </h2>
        <BotaoIcone aria-label="Próximo dia" onClick={() => aoMudarData(somarDias(agenda.data, 1))}>
          <IconeSetaBaixo className="h-4 w-4 -rotate-90" />
        </BotaoIcone>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {!ehHoje && (
            <Botao aparencia="discreto" onClick={() => aoMudarData(agenda.hoje)}>
              Voltar para hoje
            </Botao>
          )}
          <label className="flex items-center gap-2 text-sm text-conteudo-suave">
            <span className="sr-only">Ir para a data</span>
            <input type="date" value={agenda.data} onChange={(evento) => evento.target.value && aoMudarData(evento.target.value)} className="min-h-11 rounded-jaa-compacto border border-borda bg-superficie px-2 text-sm text-conteudo sm:min-h-9" />
          </label>
        </div>
        {!bloqueando && (
          <Botao aparencia="secundario" onClick={() => setBloqueando(true)}>
            Bloquear horário
          </Botao>
        )}
      </div>

      {bloqueando && <FormularioBloqueio data={agenda.data} aoFechar={() => setBloqueando(false)} aoBloquear={() => void carregar()} />}

      {diaInteiro.map((bloqueio) => (
        <div key={bloqueio.id} data-bloqueio-dia className="flex items-center justify-between gap-2 rounded-jaa-compacto border border-aviso/30 bg-aviso/5 p-3">
          <span className="text-sm font-medium text-aviso">{textoBloqueio(bloqueio)}</span>
          <BotaoIcone aria-label={`Remover: ${textoBloqueio(bloqueio)}`} title="Remover bloqueio" onClick={() => void remover(bloqueio)}>
            <IconeLixeira className="h-4 w-4" />
          </BotaoIcone>
        </div>
      ))}

      {vazio && diaInteiro.length === 0 && (
        <EstadoVazio
          titulo={ehHoje ? "Nenhum agendamento para hoje" : "Nenhum agendamento neste dia"}
          descricao="Quando um cliente marcar, o horário aparece aqui."
          // O dia seguinte já está na seta "›" logo acima: aqui, só o caminho para o que vem.
          acao={
            <Botao aparencia="secundario" onClick={aoVerProximos}>
              Ver próximos atendimentos
            </Botao>
          }
        />
      )}

      {itens.length > 0 && (
        <ol className="flex flex-col gap-2" aria-label="Atendimentos e bloqueios do dia">
          {itens.map((item) =>
            item.tipo === "agendamento" ? (
              <li key={item.agendamento.id}>
                <button type="button" data-agendamento-agenda={item.agendamento.id} onClick={() => setAbertoId(item.agendamento.id)} className="block w-full text-left">
                  <Cartao className={`flex items-start gap-4 p-4 hover:bg-realce ${item.agendamento.status === "cancelado" ? "opacity-60" : ""}`}>
                    <span className="w-14 shrink-0 text-base font-bold text-conteudo">{item.agendamento.hora}</span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate font-bold text-conteudo">{item.agendamento.cliente.nomeExibicao}</span>
                      <span className="text-sm text-conteudo-suave">{linhaServico(item.agendamento, formatarPrecoCentavos)}</span>
                    </span>
                    <Selo tom={TOM_STATUS[item.agendamento.status]}>{ROTULO_STATUS_AGENDAMENTO[item.agendamento.status]}</Selo>
                  </Cartao>
                </button>
              </li>
            ) : (
              <li key={item.bloqueio.id} data-bloqueio-horario className="flex items-center gap-4 rounded-jaa-compacto border border-dashed border-borda bg-superficie-suave px-4 py-3">
                <span className="w-14 shrink-0 text-sm font-bold text-conteudo-suave">{item.bloqueio.horaInicio}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-medium text-conteudo">{textoBloqueio(item.bloqueio)}</span>
                  <span className="text-xs text-conteudo-suave">
                    {item.bloqueio.horaInicio}–{item.bloqueio.horaFim}
                  </span>
                </span>
                <BotaoIcone aria-label={`Remover: ${textoBloqueio(item.bloqueio)} ${item.bloqueio.horaInicio}`} title="Remover bloqueio" onClick={() => void remover(item.bloqueio)}>
                  <IconeLixeira className="h-4 w-4" />
                </BotaoIcone>
              </li>
            ),
          )}
        </ol>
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
    <Cartao>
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
    </Cartao>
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

  return (
    <section aria-label={rotuloMes({ ano, mes: numero })} className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <BotaoIcone aria-label="Mês anterior" onClick={() => setMes(mesVizinho(resumo.mes, -1))}>
          <IconeSetaBaixo className="h-4 w-4 rotate-90" />
        </BotaoIcone>
        <h2 className="flex-1 text-center text-base font-bold text-conteudo">{rotuloMes({ ano, mes: numero })}</h2>
        <BotaoIcone aria-label="Próximo mês" onClick={() => setMes(mesVizinho(resumo.mes, 1))}>
          <IconeSetaBaixo className="h-4 w-4 -rotate-90" />
        </BotaoIcone>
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
            const rotulo = `${Number(data.slice(8, 10))}${quantos > 0 ? `, ${quantos} ${quantos === 1 ? "atendimento" : "atendimentos"}` : ""}${bloqueado ? ", bloqueado" : dia?.bloqueio === "parcial" ? ", com bloqueio" : ""}`;
            return (
              <button
                key={data}
                type="button"
                role="gridcell"
                data-dia-mes={data}
                aria-label={rotulo}
                onClick={() => aoAbrirDia(data)}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-jaa-compacto border text-sm hover:bg-realce ${
                  data === resumo.hoje ? "border-marca" : "border-transparent"
                } ${bloqueado ? "bg-superficie-suave text-conteudo-suave line-through" : "text-conteudo"}`}
              >
                <span className={quantos > 0 ? "font-bold" : ""}>{Number(data.slice(8, 10))}</span>
                {quantos > 0 && <span className="rounded-full bg-marca px-1.5 text-[10px] font-bold leading-4 text-marca-conteudo">{quantos}</span>}
                {!quantos && dia?.bloqueio === "parcial" && <span className="h-1.5 w-1.5 rounded-full bg-aviso" aria-hidden="true" />}
              </button>
            );
          })}
      </div>
      <p className="text-xs text-conteudo-suave">Número = atendimentos marcados. Riscado = dia bloqueado; ponto = bloqueio de horário. Toque num dia para ver.</p>
    </section>
  );
}
