"use client";

import type { Agendamento, EtapaAtendimento } from "@jaa/contratos";
import type { ComponentType } from "react";
import { IconeCalendario, IconeCheck, IconeCliente, IconeFechar, IconeInformacao, IconeRelogio } from "@/components/ui/icones";
import { ROTULO_ESTADO_ADMIN, TOM_ESTADO, etapaVisivel } from "../lib/apresentacao-atendimento";

const ICONE: Record<EtapaAtendimento, ComponentType<{ className?: string }>> = {
  agendado: IconeCalendario,
  chegou: IconeCliente,
  em_atendimento: IconeRelogio,
  concluido: IconeCheck,
  cancelado: IconeFechar,
  nao_compareceu: IconeInformacao,
};

const CLASSE: Record<(typeof TOM_ESTADO)[EtapaAtendimento], string> = {
  marca: "border-marca/30 bg-marca-suave text-marca-suave-conteudo",
  atencao: "border-ouro/60 bg-ouro/20 text-conteudo",
  ativo: "border-marca bg-marca text-marca-conteudo",
  neutro: "border-borda bg-superficie-suave text-conteudo",
  perigo: "border-perigo/30 bg-perigo/10 text-perigo",
  aviso: "border-aviso/40 bg-ouro/10 text-aviso",
};

/**
 * O ESTADO do atendimento para quem administra (empresa e profissional): texto + ícone + cor, a mesma
 * hierarquia em toda a agenda (agendado, cliente chegou, em atendimento, concluído, cancelado, não compareceu).
 */
export function SeloEstado({ agendamento, className = "" }: { agendamento: Pick<Agendamento, "status" | "operacao">; className?: string }) {
  const etapa = etapaVisivel(agendamento);
  const Icone = ICONE[etapa];
  return (
    <span data-estado-atendimento={etapa} className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold ${CLASSE[TOM_ESTADO[etapa]]} ${className}`}>
      <Icone className="h-3.5 w-3.5" aria-hidden="true" />
      {ROTULO_ESTADO_ADMIN[etapa]}
    </span>
  );
}
