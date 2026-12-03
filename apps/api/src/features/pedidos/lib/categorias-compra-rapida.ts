/**
 * As abas da Compra Rápida: as categorias dos produtos OFERECIDOS, sem repetição, na ordem em que os
 * produtos já vêm (a da empresa). Categoria sem produto oferecido não vira aba vazia.
 *
 * `doDia`: TODOS os produtos oferecidos da categoria têm dias específicos (disponibilidade semanal) —
 * é o "prato do dia". Basta um produto de todos os dias para a categoria ser uma categoria comum.
 */
export function categoriasOferecidas(
  produtos: ReadonlyArray<{ categoria: { id: string; nome: string } | null; diasSemana?: readonly number[] | null }>,
): Array<{ id: string; nome: string; doDia: boolean }> {
  const vistas = new Map<string, { id: string; nome: string; doDia: boolean }>();
  for (const { categoria, diasSemana } of produtos) {
    if (!categoria) continue;
    const comDias = diasSemana !== null && diasSemana !== undefined;
    const vista = vistas.get(categoria.id);
    if (!vista) vistas.set(categoria.id, { id: categoria.id, nome: categoria.nome, doDia: comDias });
    else vista.doDia &&= comDias;
  }
  return [...vistas.values()];
}
