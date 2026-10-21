import { MAXIMO_NOTIFICACOES, type Notificacao } from "@jaa/contratos";

/*
 * Lista de avisos na tela: a página da API mais o que chega em tempo real. Puro e testável. O MESMO
 * arquivo da Web (`apps/web/.../estado-notificacoes.ts`): mudou lá, muda aqui.
 * O mesmo aviso (reentrega, reconexão, outra aba) nunca entra duas vezes nem conta duas vezes.
 */

export type EstadoNotificacoes = { itens: Notificacao[]; naoLidas: number };

export const estadoVazio: EstadoNotificacoes = { itens: [], naoLidas: 0 };

/**
 * A nova entra no topo; como no servidor (que APAGOU a mais antiga ao gravar a 21ª), a tela fica com
 * as 20 mais recentes — e a que saiu, se não estava lida, deixa de contar.
 */
export function receberNotificacao(estado: EstadoNotificacoes, nova: Notificacao): EstadoNotificacoes {
  if (estado.itens.some((item) => item.id === nova.id)) return estado;
  const todas = [nova, ...estado.itens];
  const saem = todas.slice(MAXIMO_NOTIFICACOES).filter((item) => !item.lida).length;
  return { itens: todas.slice(0, MAXIMO_NOTIFICACOES), naoLidas: Math.max(0, estado.naoLidas + (nova.lida ? 0 : 1) - saem) };
}

export function marcarTodasLidas(estado: EstadoNotificacoes): EstadoNotificacoes {
  return { itens: estado.itens.map((item) => (item.lida ? item : { ...item, lida: true })), naoLidas: 0 };
}

/** "9+" a partir de 10, como nos outros contadores. */
export const rotuloContador = (total: number) => (total > 9 ? "9+" : String(total));
