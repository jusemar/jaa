"use client";

import { EVENTO_NOTIFICACAO_EQUIPE, EVENTO_NOTIFICACAO_JAA, eventoNotificacaoJaaSchema } from "@jaa/contratos";
import { useCallback, useEffect, useRef, useState } from "react";
import { avisarEmDestaque } from "@/components/ui/avisos";
import { obterClienteRealtime } from "@/lib/realtime/cliente-realtime";
import { listarNotificacoes, marcarNotificacoesLidas } from "../lib/api-notificacoes";
import { estadoVazio, marcarTodasLidas, receberNotificacao, type EstadoNotificacoes } from "../lib/estado-notificacoes";

/**
 * Avisos do Jaaa da identidade atuante: a lista persistida (relida ao trocar de identidade e ao
 * reconectar — o que chegou offline aparece) e o que chega em tempo real, com um destaque na tela.
 * `ativo = false` (visitante): nada é pedido — avisos exigem conta.
 */
export function useNotificacoes(identidadeId: string | null, ativo: boolean) {
  const [estado, setEstado] = useState<{ dono: string | null; dados: EstadoNotificacoes }>({ dono: null, dados: estadoVazio });
  // Avisos já mostrados nesta tela: reentrega, reconexão ou outra aba não repetem o destaque.
  const vistos = useRef(new Set<string>());

  const recarregar = useCallback(async () => {
    if (!identidadeId || !ativo) return;
    const resposta = await listarNotificacoes();
    if (!resposta.ok) return;
    for (const item of resposta.dados.itens) vistos.current.add(item.id);
    setEstado({ dono: identidadeId, dados: { itens: resposta.dados.itens, naoLidas: resposta.dados.naoLidas } });
  }, [identidadeId, ativo]);

  useEffect(() => {
    if (!identidadeId || !ativo) return;
    const socket = obterClienteRealtime();
    const aoChegar = (evento: unknown) => {
      const lido = eventoNotificacaoJaaSchema.safeParse(evento);
      if (!lido.success || vistos.current.has(lido.data.notificacao.id)) return;
      const { notificacao } = lido.data;
      vistos.current.add(notificacao.id);
      avisarEmDestaque(notificacao.titulo, notificacao.texto);
      setEstado((atual) => ({ dono: identidadeId, dados: receberNotificacao(atual.dono === identidadeId ? atual.dados : estadoVazio, notificacao) }));
    };
    const aoConectar = () => void recarregar();
    socket.on(EVENTO_NOTIFICACAO_JAA, aoChegar);
    // Avisos de vínculo e do lado da empresa chegam num evento próprio (o app 0.7.0 não o escuta).
    socket.on(EVENTO_NOTIFICACAO_EQUIPE, aoChegar);
    socket.on("connect", aoConectar);
    void Promise.resolve().then(recarregar);
    return () => {
      socket.off(EVENTO_NOTIFICACAO_JAA, aoChegar);
      socket.off(EVENTO_NOTIFICACAO_EQUIPE, aoChegar);
      socket.off("connect", aoConectar);
    };
  }, [identidadeId, ativo, recarregar]);

  const dados = estado.dono === identidadeId ? estado.dados : estadoVazio;

  return {
    ...dados,
    // Abrir a lista = ver os avisos: todos ficam lidos (na tela na hora; no servidor em seguida).
    async marcarTodasLidas() {
      if (dados.naoLidas === 0) return;
      setEstado((atual) => ({ ...atual, dados: marcarTodasLidas(atual.dados) }));
      await marcarNotificacoesLidas();
    },
  };
}
