import { capacidadesConhecidas, contextoContaSchema, type CapacidadeConta } from "@jaa/contratos";
import { requisitarApi } from "@/lib/api";

/**
 * CAPACIDADES da conta (`GET /conta/contexto`), só para NAVEGAÇÃO: cada rota de domínio continua
 * autorizando sozinha. Leitura tolerante — capacidade que esta versão não conhece é ignorada.
 * `null` = não foi possível ler (sem conexão, erro): quem usa decide o padrão seguro.
 */
export async function buscarCapacidadesDaConta(): Promise<CapacidadeConta[] | null> {
  const resposta = await requisitarApi("/conta/contexto", contextoContaSchema);
  return resposta.ok ? capacidadesConhecidas(resposta.dados.capacidades) : null;
}
