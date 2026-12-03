import type { CompraRapidaPublica, ProdutoCompraRapida } from "@jaa/contratos";

/*
 * VITRINE da Compra Rápida: as abas são as CATEGORIAS REAIS do catálogo que têm produto oferecido (o
 * servidor já manda só essas, na ordem da empresa). Produto sem categoria fica em "Outros", por último;
 * se NENHUM tem categoria, há uma aba só ("Produtos") e a tela nem mostra a barra de abas.
 * Trocar de aba só muda o que aparece: a seleção (quantidades) é da página inteira e não se perde.
 */
export const ABA_SEM_CATEGORIA = "sem-categoria";

export interface AbaVitrine {
  id: string;
  nome: string;
  produtos: ProdutoCompraRapida[];
}

export function abasDaVitrine({ categorias, produtos }: Pick<CompraRapidaPublica, "categorias" | "produtos">): AbaVitrine[] {
  const abas: AbaVitrine[] = categorias.map((categoria) => ({ id: categoria.id, nome: categoria.nome, produtos: produtos.filter((produto) => produto.categoriaId === categoria.id) }));
  const conhecidas = new Set(categorias.map((categoria) => categoria.id));
  // Sem categoria (ou com uma que não veio na lista): nunca some da vitrine.
  const avulsos = produtos.filter((produto) => produto.categoriaId === null || !conhecidas.has(produto.categoriaId));
  const comProdutos = abas.filter((aba) => aba.produtos.length > 0);
  if (avulsos.length > 0) comProdutos.push({ id: ABA_SEM_CATEGORIA, nome: comProdutos.length > 0 ? "Outros" : "Produtos", produtos: avulsos });
  return comProdutos;
}

// A aba escolhida, se ainda existir (a oferta pode ter mudado); senão, a primeira.
export function abaAtual(abas: readonly AbaVitrine[], escolhida: string | null): AbaVitrine | null {
  return abas.find((aba) => aba.id === escolhida) ?? abas[0] ?? null;
}
