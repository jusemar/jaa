import { EVENTO_NOTIFICACAO_EQUIPE, EVENTO_NOTIFICACAO_JAA, eventoNotificacaoJaaSchema } from "@jaa/contratos";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";
import { obterClienteRealtime } from "@/lib/realtime/cliente-realtime";
import { listarNotificacoes, marcarNotificacoesLidas } from "../lib/api-notificacoes";
import { estadoVazio, marcarTodasLidas, receberNotificacao, type EstadoNotificacoes } from "../lib/estado-notificacoes";

/*
 * AVISOS DO JAAA da identidade atuante — UM estado para o app inteiro (os sinos de cada tela só leem):
 * a lista persistida, relida ao trocar de identidade e ao reconectar (o que chegou offline aparece), e o
 * que chega em tempo real (`notificacao:jaa`). Sem push nesta versão: com o app fechado, o aviso fica
 * esperando aqui.
 */

type ValorNotificacoes = EstadoNotificacoes & { marcarTodasLidas: () => void };

const Contexto = createContext<ValorNotificacoes | null>(null);

export function ProvedorNotificacoes({ children }: { children: ReactNode }) {
  const { ativa } = useIdentidadeAtiva();
  const identidadeId = ativa?.identidadeId ?? null;
  const [estado, setEstado] = useState<{ dono: string | null; dados: EstadoNotificacoes }>({ dono: null, dados: estadoVazio });

  const recarregar = useCallback(async () => {
    if (!identidadeId) return;
    const resposta = await listarNotificacoes();
    if (resposta.ok) setEstado({ dono: identidadeId, dados: { itens: resposta.dados.itens, naoLidas: resposta.dados.naoLidas } });
  }, [identidadeId]);

  useEffect(() => {
    if (!identidadeId) return;
    const socket = obterClienteRealtime();
    const aoChegar = (evento: unknown) => {
      const lido = eventoNotificacaoJaaSchema.safeParse(evento);
      if (lido.success) setEstado((atual) => ({ dono: identidadeId, dados: receberNotificacao(atual.dono === identidadeId ? atual.dados : estadoVazio, lido.data.notificacao) }));
    };
    const aoConectar = () => void recarregar();
    socket.on(EVENTO_NOTIFICACAO_JAA, aoChegar);
    // Avisos de vínculo e do lado da empresa chegam num evento próprio (o APK 0.7.0 não o escuta).
    socket.on(EVENTO_NOTIFICACAO_EQUIPE, aoChegar);
    socket.on("connect", aoConectar);
    void Promise.resolve().then(recarregar);
    return () => {
      socket.off(EVENTO_NOTIFICACAO_JAA, aoChegar);
      socket.off(EVENTO_NOTIFICACAO_EQUIPE, aoChegar);
      socket.off("connect", aoConectar);
    };
  }, [identidadeId, recarregar]);

  const dados = estado.dono === identidadeId ? estado.dados : estadoVazio;
  const valor = useMemo<ValorNotificacoes>(
    () => ({
      ...dados,
      // Abrir a lista = ver os avisos: todos ficam lidos (na tela na hora; no servidor em seguida).
      marcarTodasLidas() {
        if (dados.naoLidas === 0) return;
        setEstado((atual) => ({ ...atual, dados: marcarTodasLidas(atual.dados) }));
        void marcarNotificacoesLidas();
      },
    }),
    [dados],
  );

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useNotificacoes(): ValorNotificacoes {
  const valor = useContext(Contexto);
  if (!valor) throw new Error("useNotificacoes precisa estar dentro de <ProvedorNotificacoes>.");
  return valor;
}
