import { MAXIMO_ITENS_POR_PEDIDO, QUANTIDADE_MAXIMA_POR_ITEM, type ProdutoCompraRapida } from "@jaa/contratos";

/*
 * SELEÇÃO da Compra Rápida: só quantidades por produto, na própria tela (não é carrinho, não persiste).
 * Nada começa selecionado. O total aqui é só exibição: o servidor recalcula tudo a partir do banco.
 */
export type Quantidades = Readonly<Record<string, number>>;

export function alterarQuantidade(quantidades: Quantidades, produtoId: string, delta: 1 | -1): Quantidades {
  const atual = quantidades[produtoId] ?? 0;
  const nova = Math.min(QUANTIDADE_MAXIMA_POR_ITEM, Math.max(0, atual + delta));
  if (nova === atual) return quantidades;
  // Um produto novo só entra enquanto houver lugar no pedido (o servidor recusa mais itens).
  if (atual === 0 && nova > 0 && itensSelecionados(quantidades).length >= MAXIMO_ITENS_POR_PEDIDO) return quantidades;
  if (nova > 0) return { ...quantidades, [produtoId]: nova };
  return Object.fromEntries(Object.entries(quantidades).filter(([id]) => id !== produtoId));
}

// "Remover" no resumo do pedido: tira o produto inteiro da seleção, qualquer que seja a quantidade.
export function removerDaSelecao(quantidades: Quantidades, produtoId: string): Quantidades {
  if (!(produtoId in quantidades)) return quantidades;
  return Object.fromEntries(Object.entries(quantidades).filter(([id]) => id !== produtoId));
}

// Só o que tem quantidade, na ordem em que os produtos aparecem na tela.
export function itensSelecionados(quantidades: Quantidades, produtos?: readonly Pick<ProdutoCompraRapida, "id">[]): Array<{ produtoId: string; quantidade: number }> {
  const ordem = produtos ? produtos.map((produto) => produto.id) : Object.keys(quantidades);
  return ordem.filter((id) => (quantidades[id] ?? 0) > 0).map((produtoId) => ({ produtoId, quantidade: quantidades[produtoId] as number }));
}

export function totalDaSelecao(quantidades: Quantidades, produtos: readonly Pick<ProdutoCompraRapida, "id" | "precoCentavos">[]): number {
  return produtos.reduce((soma, produto) => soma + produto.precoCentavos * (quantidades[produto.id] ?? 0), 0);
}

// Produto que sumiu da oferta (atualizada pelo servidor) sai da seleção, em vez de ir num pedido recusado.
export function manterSoOferecidos(quantidades: Quantidades, produtos: readonly Pick<ProdutoCompraRapida, "id">[]): Quantidades {
  const oferecidos = new Set(produtos.map((produto) => produto.id));
  return Object.fromEntries(Object.entries(quantidades).filter(([id]) => oferecidos.has(id)));
}

// Mesma seleção = mesma tentativa (reenvio após queda de rede usa a mesma chave; mudou, chave nova).
export function assinaturaDaSelecao(quantidades: Quantidades): string {
  return Object.entries(quantidades)
    .filter(([, quantidade]) => quantidade > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, quantidade]) => `${id}:${quantidade}`)
    .join("|");
}
