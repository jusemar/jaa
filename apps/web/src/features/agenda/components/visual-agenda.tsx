"use client";

import { SeloEstado } from "@/features/atendimentos/components/selo-estado";
import { ROTULO_STATUS_AGENDAMENTO, formatarDuracaoMinutos, horarioLocal, type Agendamento, type StatusAgendamento } from "@jaa/contratos";
import type { ReactNode } from "react";
import { IconeSetaBaixo } from "@/components/ui/icones";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { paginasVisiveis, textoIntervalo } from "../lib/apresentacao-agenda";

/*
 * LINGUAGEM VISUAL DA AGENDA — a do protótipo aprovado (pixel-perfect-replica), SÓ para a área Agenda.
 * O protótipo usa os MESMOS tokens do Jaaa (cores, Sora/Manrope, raio); o que muda é a composição:
 * cabeçalho grande em Sora, abas em controle segmentado, cartões `rounded-2xl` com borda, a linha do
 * agendamento com a hora em destaque e uma barra de estado, selos com contorno e vazio tracejado.
 *
 * Estas peças vivem AQUI e só a Agenda as usa: nenhum token global nem componente compartilhado mudou —
 * o Mensageiro, o Perfil e a folha do agendamento (que também abre pela conversa) continuam iguais.
 */

export function CabecalhoAgenda({ titulo, subtitulo, acao }: { titulo: string; subtitulo?: ReactNode; acao?: ReactNode }) {
  return (
    <header data-cabecalho-agenda className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="fonte-display text-2xl font-bold tracking-[-0.01em] text-conteudo md:text-3xl">{titulo}</h1>
        {subtitulo && <p className="mt-1 max-w-xl text-sm text-conteudo-suave">{subtitulo}</p>}
      </div>
      {acao}
    </header>
  );
}

/** Abas em CONTROLE SEGMENTADO: fundo suave, a escolhida em superfície branca com sombra. */
export function AbasAgenda<T extends string>({ rotulo, opcoes, valor, aoMudar, larga = false }: { rotulo: string; opcoes: ReadonlyArray<readonly [T, string]>; valor: T; aoMudar: (valor: T) => void; larga?: boolean }) {
  return (
    <div role="tablist" aria-label={rotulo} className={`flex gap-1 overflow-x-auto rounded-lg bg-superficie-suave p-1 ${larga ? "w-full md:w-auto md:self-start" : "self-start"}`}>
      {opcoes.map(([id, texto]) => (
        <button
          key={id}
          type="button"
          role="tab"
          data-aba-agenda={id}
          aria-selected={valor === id}
          onClick={() => aoMudar(id)}
          className={`inline-flex min-h-11 flex-1 items-center justify-center whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors sm:min-h-9 md:flex-none ${
            valor === id ? "bg-superficie text-conteudo shadow-cartao" : "text-conteudo-suave hover:text-conteudo"
          }`}
        >
          {texto}
        </button>
      ))}
    </div>
  );
}

export function CartaoAgenda({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-borda bg-superficie ${className}`}>{children}</div>;
}

// Selo com CONTORNO, um tom por estado (texto + cor: o estado nunca depende só da cor).
const SELO_STATUS: Record<StatusAgendamento, string> = {
  confirmado: "border-marca/30 bg-marca-suave text-marca-suave-conteudo",
  concluido: "border-borda bg-superficie-suave text-conteudo",
  cancelado: "border-perigo/30 bg-perigo/10 text-perigo",
  nao_compareceu: "border-aviso/40 bg-ouro/20 text-aviso",
};

export function SeloStatusAgenda({ status }: { status: StatusAgendamento }) {
  return <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${SELO_STATUS[status]}`}>{ROTULO_STATUS_AGENDAMENTO[status]}</span>;
}

/**
 * Um agendamento na Agenda: a hora em destaque (e até quando), uma barra de estado, quem é o cliente,
 * o selo e o serviço · duração · preço. A observação do cliente, se houver, numa linha.
 */
export function LinhaAgendamento({ agendamento, aoAbrir, comProfissional = false }: { agendamento: Agendamento; aoAbrir: () => void; comProfissional?: boolean }) {
  const inativo = agendamento.status === "cancelado" || agendamento.status === "nao_compareceu";
  const ate = horarioLocal(new Date(agendamento.fim), agendamento.fusoHorario).hora;
  return (
    <button
      type="button"
      data-agendamento-agenda={agendamento.id}
      onClick={aoAbrir}
      className="flex w-full gap-4 rounded-2xl border border-borda bg-superficie p-4 text-left transition hover:border-marca/40 hover:shadow-cartao"
    >
      <span className="w-14 shrink-0 text-center">
        <span className="fonte-display block text-lg font-bold leading-none text-conteudo">{agendamento.hora}</span>
        <span className="mt-1 block text-xs text-conteudo-suave">até {ate}</span>
      </span>
      <span aria-hidden="true" className={`w-1 shrink-0 rounded-full ${inativo ? "bg-borda" : "bg-marca"}`} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <span className={`font-semibold ${agendamento.status === "cancelado" ? "text-conteudo-suave line-through" : "text-conteudo"}`}>{agendamento.cliente.nomeExibicao}</span>
          {/* Um selo só, com texto + ícone + cor: agendado, cliente chegou, em atendimento, concluído… */}
          <SeloEstado agendamento={agendamento} />
        </span>
        <span className="truncate text-sm text-conteudo-suave">
          {agendamento.servico.nome} · {formatarDuracaoMinutos(agendamento.servico.duracaoMinutos)} · {formatarPrecoCentavos(agendamento.servico.precoCentavos)}
        </span>
        {/* Agenda unificada da empresa: quem atende (ou "agenda da empresa", nos diretos). */}
        {comProfissional && <span className="truncate text-xs text-conteudo-suave">{agendamento.papel === "empresa" ? `Com ${agendamento.profissional.nomeExibicao}` : "Agenda da empresa"}</span>}
        {agendamento.observacao && <span className="truncate text-xs italic text-conteudo-suave">“{agendamento.observacao}”</span>}
      </span>
    </button>
  );
}

export function VazioAgenda({ titulo, texto, acao }: { titulo?: string; texto: string; acao?: ReactNode }) {
  return (
    <div data-vazio-agenda className="rounded-2xl border border-dashed border-borda p-8 text-center">
      {titulo && <p className="font-medium text-conteudo">{titulo}</p>}
      <p className="text-sm text-conteudo-suave">{texto}</p>
      {acao && <div className="mt-4 flex justify-center">{acao}</div>}
    </div>
  );
}

export const OPCOES_ITENS_POR_PAGINA = [10, 20, 50] as const;

/**
 * Paginação leve: "Mostrando 11–20 de 25", itens por página (10/20/50) e, no desktop, os números com
 * "…"; no celular, só anterior/próxima e "Página 2 de 3" (nada de números espremidos).
 */
export function PaginacaoAgenda({
  pagina,
  totalPaginas,
  total,
  porPagina,
  quantosNaPagina,
  aoMudarPagina,
  aoMudarPorPagina,
}: {
  pagina: number;
  totalPaginas: number;
  total: number;
  porPagina: number;
  quantosNaPagina: number;
  aoMudarPagina: (pagina: number) => void;
  aoMudarPorPagina: (porPagina: number) => void;
}) {
  const botaoSeta = "grid h-11 w-11 place-items-center rounded-lg border border-borda bg-superficie text-conteudo hover:bg-superficie-suave disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9";
  return (
    <nav aria-label="Paginação dos agendamentos" data-paginacao-agenda className="flex flex-col gap-3 border-t border-borda pt-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-conteudo-suave">
        <span aria-live="polite">{textoIntervalo(pagina, porPagina, quantosNaPagina, total)}</span>
        <label className="flex items-center gap-2">
          <span>Itens por página</span>
          <select
            data-itens-por-pagina
            value={porPagina}
            onChange={(evento) => aoMudarPorPagina(Number(evento.target.value))}
            className="min-h-11 rounded-lg border border-borda bg-superficie px-2 text-sm font-medium text-conteudo sm:min-h-9"
          >
            {OPCOES_ITENS_POR_PAGINA.map((opcao) => (
              <option key={opcao} value={opcao}>
                {opcao}
              </option>
            ))}
          </select>
        </label>
      </div>
      {totalPaginas > 1 && (
        <div className="flex items-center justify-between gap-2 sm:justify-end">
          <button type="button" aria-label="Página anterior" disabled={pagina === 0} onClick={() => aoMudarPagina(pagina - 1)} className={botaoSeta}>
            <IconeSetaBaixo className="h-4 w-4 rotate-90" />
          </button>
          <span className="text-sm text-conteudo sm:hidden">
            Página {pagina + 1} de {totalPaginas}
          </span>
          <ol className="hidden items-center gap-1 sm:flex">
            {paginasVisiveis(pagina, totalPaginas).map((item, indice) =>
              item === "…" ? (
                <li key={`salto-${indice}`} aria-hidden="true" className="px-1 text-sm text-conteudo-suave">
                  …
                </li>
              ) : (
                <li key={item}>
                  <button
                    type="button"
                    data-pagina={item}
                    aria-label={`Página ${item + 1}`}
                    aria-current={item === pagina ? "page" : undefined}
                    onClick={() => aoMudarPagina(item)}
                    className={`grid h-9 min-w-9 place-items-center rounded-lg px-2 text-sm font-medium ${item === pagina ? "bg-marca text-marca-conteudo" : "text-conteudo hover:bg-superficie-suave"}`}
                  >
                    {item + 1}
                  </button>
                </li>
              ),
            )}
          </ol>
          <button type="button" aria-label="Próxima página" disabled={pagina >= totalPaginas - 1} onClick={() => aoMudarPagina(pagina + 1)} className={botaoSeta}>
            <IconeSetaBaixo className="h-4 w-4 -rotate-90" />
          </button>
        </div>
      )}
    </nav>
  );
}
