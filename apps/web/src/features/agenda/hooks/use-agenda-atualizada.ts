"use client";

import { EVENTO_AGENDA_ATUALIZADA, eventoAgendaAtualizadaSchema } from "@jaa/contratos";
import { useEffect, useRef } from "react";
import { obterClienteRealtime } from "@/lib/realtime/cliente-realtime";

/**
 * A OPERAÇÃO de um atendimento mudou do outro lado (a empresa registrou a chegada, a profissional concluiu…): o
 * servidor manda só "releia" (`agenda:atualizada`, depois do commit, para quem administra aquele atendimento). Sem
 * polling: a tela relê quando o evento chega e ao RECONECTAR (o que mudou com a conexão caída não se perde).
 * `aoMudar(agendamentoId)`: o atendimento que mudou (null = reconexão: releia o que estiver aberto).
 */
export function useAgendaAtualizada(aoMudar: (agendamentoId: string | null) => void) {
  const atual = useRef(aoMudar);
  useEffect(() => {
    atual.current = aoMudar;
  });

  useEffect(() => {
    const socket = obterClienteRealtime();
    const aoChegar = (evento: unknown) => {
      const lido = eventoAgendaAtualizadaSchema.safeParse(evento);
      if (lido.success) atual.current(lido.data.agendamentoId);
    };
    let conectouAntes = socket.connected;
    const aoConectar = () => {
      if (conectouAntes) atual.current(null);
      conectouAntes = true;
    };
    socket.on(EVENTO_AGENDA_ATUALIZADA, aoChegar);
    socket.on("connect", aoConectar);
    return () => {
      socket.off(EVENTO_AGENDA_ATUALIZADA, aoChegar);
      socket.off("connect", aoConectar);
    };
  }, []);
}
