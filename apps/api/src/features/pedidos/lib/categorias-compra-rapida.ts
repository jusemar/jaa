/**
 * As abas da Compra Rápida: as categorias dos produtos OFERECIDOS, sem repetição, na ordem em que os
 * produtos já vêm (a da empresa). Categoria sem produto oferecido não vira aba vazia.
 */
export function categoriasOferecidas(produtos: ReadonlyArray<{ categoria: { id: string; nome: string } | null }>): Array<{ id: string; nome: string }> {
  const vistas = new Map<string, { id: string; nome: string }>();
  for (const { categoria } of produtos) {
    if (categoria && !vistas.has(categoria.id)) vistas.set(categoria.id, { id: categoria.id, nome: categoria.nome });
  }
  return [...vistas.values()];
}
