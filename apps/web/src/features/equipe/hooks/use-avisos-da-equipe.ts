"use client";

import { EVENTO_NOTIFICACAO_EQUIPE, ehNotificacaoDeVinculo, eventoNotificacaoJaaSchema } from "@jaa/contratos";
import { useEffect, useRef } from "react";
import { obterClienteRealtime } from "@/lib/realtime/cliente-realtime";

/**
 * SINCRONIZAÇÃO DAS TELAS DE EQUIPE pelo aviso que o servidor JÁ envia (`notificacao:equipe`, depois do commit, só
 * para a outra parte do vínculo — o isolamento é da sala da identidade, decidido no servidor). Nada de polling:
 * a tela só relê quando chega um aviso de vínculo (proposta, aceite, recusa, encerramento, financeiro) ou de
 * agendamento do lado da empresa, e ao RECONECTAR (o que chegou com a conexão caída não se perde).
 * `aoAviso(vinculoId)`: o vínculo do aviso (null = reconexão ou aviso de agendamento — releia o que estiver aberto).
 */
export function useAvisosDaEquipe(aoAviso: (vinculoId: string | null) => void, incluirAgendamentos = false) {
  // A tela troca o callback a cada render; o socket assina uma vez só.
  const atual = useRef(aoAviso);
  useEffect(() => {
    atual.current = aoAviso;
  });

  useEffect(() => {
    const socket = obterClienteRealtime();
    const aoChegar = (evento: unknown) => {
      const lido = eventoNotificacaoJaaSchema.safeParse(evento);
      if (!lido.success) return;
      const { notificacao } = lido.data;
      if (ehNotificacaoDeVinculo(notificacao.tipo)) atual.current(notificacao.vinculo?.id ?? null);
      else if (incluirAgendamentos && notificacao.agendamento) atual.current(null);
    };
    // Primeira conexão não conta (a tela acabou de ler); só as RE-conexões.
    let conectouAntes = socket.connected;
    const aoConectar = () => {
      if (conectouAntes) atual.current(null);
      conectouAntes = true;
    };
    socket.on(EVENTO_NOTIFICACAO_EQUIPE, aoChegar);
    socket.on("connect", aoConectar);
    return () => {
      socket.off(EVENTO_NOTIFICACAO_EQUIPE, aoChegar);
      socket.off("connect", aoConectar);
    };
  }, [incluirAgendamentos]);
}
