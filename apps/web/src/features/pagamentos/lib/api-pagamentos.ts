import { centralPagamentosSchema, type CentralPagamentos } from "@jaa/contratos";
import { requisitarApi, type ResultadoApi } from "@/lib/api";

/*
 * CENTRAL DE PAGAMENTOS: os provedores disponíveis para a empresa, decididos no servidor (nunca uma lista
 * fixa aqui). Configurar cada provedor continua no cliente HTTP dele (o Pix direto em `features/pix`).
 */
export function obterCentralPagamentos(empresaId: string): Promise<ResultadoApi<CentralPagamentos>> {
  return requisitarApi(`/empresas/${encodeURIComponent(empresaId)}/pagamentos/provedores`, centralPagamentosSchema);
}
