import { aparenciaCompraRapidaSchema, type AparenciaCompraRapida, type LayoutCompraRapida } from "@jaa/contratos";
import { requisitarApi, type ResultadoApi } from "@/lib/api";

// APARÊNCIA da Compra Rápida (gestor): como os produtos aparecem para o cliente — lista ou grade.
const rota = (empresaId: string) => `/empresas/${encodeURIComponent(empresaId)}/compra-rapida/aparencia`;

export function obterAparenciaCompraRapida(empresaId: string): Promise<ResultadoApi<AparenciaCompraRapida>> {
  return requisitarApi(rota(empresaId), aparenciaCompraRapidaSchema);
}

export function definirLayoutCompraRapida(empresaId: string, layout: LayoutCompraRapida): Promise<ResultadoApi<AparenciaCompraRapida>> {
  return requisitarApi(rota(empresaId), aparenciaCompraRapidaSchema, { method: "PUT", body: JSON.stringify({ layout }) });
}
