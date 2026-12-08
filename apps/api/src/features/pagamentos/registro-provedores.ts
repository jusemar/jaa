import type { IdProvedorPagamento } from "@jaa/contratos";
import type { ProvedorPagamento } from "./provedores/provedor.js";

/*
 * O QUE EXISTE: os provedores montados no servidor (`aplicacao.ts`). Provedor sem adaptador não está aqui
 * e não aparece em lugar nenhum — a Central nunca mostra um provedor planejado. A ordem de registro é a
 * ordem de exibição.
 */
export interface RegistroProvedoresPagamento {
  listar(): readonly ProvedorPagamento[];
  obter(id: IdProvedorPagamento): ProvedorPagamento | null;
}

export function criarRegistroProvedoresPagamento(provedores: readonly ProvedorPagamento[]): RegistroProvedoresPagamento {
  const porId = new Map<IdProvedorPagamento, ProvedorPagamento>();
  for (const provedor of provedores) {
    // Dois adaptadores com o mesmo id seria cobrança com responsável ambíguo: falha na subida, não depois.
    if (porId.has(provedor.id)) throw new Error(`Provedor de pagamento registrado duas vezes: ${provedor.id}`);
    porId.set(provedor.id, provedor);
  }
  const lista = Object.freeze([...provedores]);
  return {
    listar: () => lista,
    obter: (id) => porId.get(id) ?? null,
  };
}
