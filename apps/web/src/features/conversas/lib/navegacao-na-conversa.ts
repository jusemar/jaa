import { useSyncExternalStore } from "react";

/*
 * CONTEXTO COMERCIAL do Modelo 1 (conversa com uma empresa que tem a Compra Rápida aberta). A conversa
 * informa; o app (`AppJaa`/`NavegacaoApp`) só lê:
 *
 * - `naTela`: a conversa está aberta → no celular a barra inferior do Jaaa continua à vista (nas demais
 *   conversas ela sai, para a conversa ocupar a tela).
 * - `empresa`: a última empresa com Compra Rápida visitada. Fica mesmo depois de ir a Contatos ou Perfil: é
 *   para ela que o item "Cardápio" da barra volta. Abrir outra conversa (sem Compra Rápida) limpa.
 * - `vendoCardapio`: o cardápio está à vista (estado ativo do item "Cardápio").
 * - `pedidos`: contador; cada toque em "Cardápio" com a conversa já aberta pede à conversa que mostre o cardápio.
 * - `pedidosLista`: contador; tocar em Conversas/Contatos na barra (celular) com a conversa na tela pede a LISTA
 *   — antes a barra ficava escondida na conversa, então esse toque não existia.
 *
 * Nada aqui cria conversa ou consulta o servidor. Nada de segunda barra: é a mesma `NavegacaoApp`.
 */
export interface ContextoComercial {
  naTela: boolean;
  empresa: { identidadeId: string; nomeUsuario: string } | null;
  vendoCardapio: boolean;
  pedidos: number;
  pedidosLista: number;
  pedidosConversa: number;
}

let estado: ContextoComercial = { naTela: false, empresa: null, vendoCardapio: false, pedidos: 0, pedidosLista: 0, pedidosConversa: 0 };
const ouvintes = new Set<() => void>();

function atualizar(parcial: Partial<ContextoComercial>): void {
  const proximo = { ...estado, ...parcial };
  if (
    proximo.naTela === estado.naTela &&
    proximo.vendoCardapio === estado.vendoCardapio &&
    proximo.pedidos === estado.pedidos &&
    proximo.pedidosLista === estado.pedidosLista &&
    proximo.pedidosConversa === estado.pedidosConversa &&
    proximo.empresa?.identidadeId === estado.empresa?.identidadeId &&
    proximo.empresa?.nomeUsuario === estado.empresa?.nomeUsuario
  ) {
    return;
  }
  estado = proximo;
  for (const ouvinte of ouvintes) ouvinte();
}

/* A conversa com Compra Rápida se registra (aberta, cardápio à vista ou não). */
export function registrarConversaComercial(empresa: { identidadeId: string; nomeUsuario: string }, vendoCardapio: boolean): void {
  atualizar({ naTela: true, empresa, vendoCardapio });
}

/* A conversa saiu da tela (fechou, trocou de área): a empresa continua lembrada para o item "Cardápio". */
export function saiuDaConversaComercial(): void {
  atualizar({ naTela: false, vendoCardapio: false });
}

/* Outra conversa (pessoa ou empresa sem Compra Rápida) foi aberta: não há mais contexto comercial. */
export function esquecerContextoComercial(): void {
  atualizar({ naTela: false, vendoCardapio: false, empresa: null });
}

export function pedirCardapio(): void {
  atualizar({ pedidos: estado.pedidos + 1 });
}

export function pedirLista(): void {
  atualizar({ pedidosLista: estado.pedidosLista + 1 });
}

// "Conversas" na barra com o cardápio à vista: a conversa com a empresa atual (não a lista).
export function pedirConversa(): void {
  atualizar({ pedidosConversa: estado.pedidosConversa + 1 });
}

export function useContextoComercial(): ContextoComercial {
  return useSyncExternalStore(
    (ouvinte) => {
      ouvintes.add(ouvinte);
      return () => ouvintes.delete(ouvinte);
    },
    () => estado,
    () => estado,
  );
}

// Compatível com o uso anterior: barra inferior à vista na conversa com Compra Rápida.
export function useNavegacaoNaConversa(): boolean {
  return useContextoComercial().naTela;
}
