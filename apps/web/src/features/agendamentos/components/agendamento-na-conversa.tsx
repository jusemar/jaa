"use client";

import { formatarDuracaoMinutos, quandoCardAgendamento, tituloCardAgendamento, valorDoCardAgendamento, type PapelNoAgendamento, type ResumoAgendamentoNaConversa, type StatusAgendamento } from "@jaa/contratos";
import { useState, type ReactNode } from "react";
import { IconeCalendario } from "@/components/ui/icones";
import { FolhaAgendamento } from "./area-agendamentos";

/*
 * O AGENDAMENTO DENTRO DA CONVERSA — um card simples, no fluxo da conversa (do lado de quem marcou, como
 * uma mensagem): o status em palavras, o serviço, quando e quanto. Só uma ação: "Ver agendamento", que
 * abre o detalhe de sempre (histórico e as ações que o servidor permitir AGORA). Nada de botões de
 * cancelar/reagendar aqui: o card não decide nada.
 *
 * O resumo vem da mensagem e é sempre o estado ATUAL (o servidor republica o mesmo card quando o
 * agendamento muda): reagendado, a data muda aqui mesmo; cancelado, o card diz que foi cancelado.
 */

// Cor do ícone e do título: confirmado em destaque; cancelado e encerrados em tom neutro; falta em atenção.
const TOM: Record<StatusAgendamento, { icone: string; titulo: string }> = {
  confirmado: { icone: "bg-marca-suave text-marca", titulo: "text-conteudo" },
  cancelado: { icone: "bg-superficie-suave text-conteudo-suave", titulo: "text-conteudo-suave" },
  concluido: { icone: "bg-superficie-suave text-conteudo-suave", titulo: "text-conteudo" },
  nao_compareceu: { icone: "bg-aviso/10 text-aviso", titulo: "text-aviso" },
};

export function AgendamentoNaConversaApresentacao({ resumo, rodape, aoVer }: { resumo: ResumoAgendamentoNaConversa; rodape?: ReactNode; aoVer: () => void }) {
  const tom = TOM[resumo.status];
  const cancelado = resumo.status === "cancelado";
  return (
    <section data-card-agendamento={resumo.id} data-status={resumo.status} aria-label={tituloCardAgendamento(resumo.status, resumo.etapa)} className="flex w-full flex-col gap-3 rounded-jaa border border-borda bg-superficie p-3.5 shadow-balao">
      <h4 className="flex items-center gap-2.5 text-sm font-semibold">
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${tom.icone}`} aria-hidden="true">
          <IconeCalendario className="h-4 w-4" />
        </span>
        <span data-titulo-card className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${tom.titulo}`}>
          {tituloCardAgendamento(resumo.status, resumo.etapa)}
        </span>
      </h4>
      <dl className="flex flex-col gap-0.5 text-sm">
        <dt className="sr-only">Serviço</dt>
        <dd className="font-semibold text-conteudo [overflow-wrap:anywhere]">{resumo.servicoNome}</dd>
        <dt className="sr-only">Quando</dt>
        <dd data-quando className={cancelado ? "text-conteudo-suave line-through" : "text-conteudo"}>
          {quandoCardAgendamento(resumo)}
        </dd>
        <dt className="sr-only">Valor e duração</dt>
        <dd className="text-conteudo-suave">
          <span data-valor-card className="whitespace-nowrap">{valorDoCardAgendamento(resumo).principal}</span> · <span className="whitespace-nowrap">{formatarDuracaoMinutos(resumo.duracaoMinutos)}</span>
        </dd>
        {valorDoCardAgendamento(resumo).detalhe && <dd className="text-xs text-conteudo-suave">{valorDoCardAgendamento(resumo).detalhe}</dd>}
      </dl>
      <div className="flex items-end justify-between gap-2">
        <button
          type="button"
          data-ver-agendamento
          onClick={aoVer}
          className="inline-flex min-h-11 items-center rounded-full border border-borda px-4 text-sm font-semibold text-marca hover:bg-realce sm:min-h-9"
        >
          Ver agendamento
        </button>
        {rodape}
      </div>
    </section>
  );
}

/** O card com o detalhe: "Ver agendamento" abre a folha do lado de quem está vendo. */
export function AgendamentoNaConversa({ resumo, papel, rodape }: { resumo: ResumoAgendamentoNaConversa; papel: PapelNoAgendamento; rodape?: ReactNode }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <AgendamentoNaConversaApresentacao resumo={resumo} rodape={rodape} aoVer={() => setAberto(true)} />
      {/* O card se atualiza sozinho (o servidor republica a mensagem): o detalhe não precisa avisar ninguém. */}
      {aberto && <FolhaAgendamento papel={papel} agendamentoId={resumo.id} aoFechar={() => setAberto(false)} aoMudar={() => undefined} />}
    </>
  );
}
