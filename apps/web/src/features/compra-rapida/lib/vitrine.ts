import type { CompraRapidaPublica, ProdutoCompraRapida } from "@jaa/contratos";

/*
 * VITRINE da Compra Rápida: as seções da página são as CATEGORIAS REAIS do catálogo que têm produto
 * oferecido (o servidor já manda só essas, na ordem da empresa), todas na mesma página, uma abaixo da
 * outra. Produto sem categoria fica em "Outros", por último; se NENHUM tem categoria, há uma seção só
 * ("Produtos") e a tela nem mostra a barra de categorias. A seleção (quantidades) é da página inteira.
 */
export const ABA_SEM_CATEGORIA = "sem-categoria";

export interface AbaVitrine {
  id: string;
  nome: string;
  produtos: ProdutoCompraRapida[];
  // Categoria "do dia" (todos os produtos com dias específicos): o servidor decide.
  doDia: boolean;
}

export function abasDaVitrine({ categorias, produtos }: Pick<CompraRapidaPublica, "categorias" | "produtos">): AbaVitrine[] {
  const abas: AbaVitrine[] = categorias.map((categoria) => ({
    id: categoria.id,
    nome: categoria.nome,
    produtos: produtos.filter((produto) => produto.categoriaId === categoria.id),
    doDia: categoria.doDia ?? false,
  }));
  const conhecidas = new Set(categorias.map((categoria) => categoria.id));
  // Sem categoria (ou com uma que não veio na lista): nunca some da vitrine.
  const avulsos = produtos.filter((produto) => produto.categoriaId === null || !conhecidas.has(produto.categoriaId));
  const comProdutos = abas.filter((aba) => aba.produtos.length > 0);
  if (avulsos.length > 0) comProdutos.push({ id: ABA_SEM_CATEGORIA, nome: comProdutos.length > 0 ? "Outros" : "Produtos", produtos: avulsos, doDia: false });
  return comProdutos;
}
