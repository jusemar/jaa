import { preferenciasPushSchema, type AtualizarPreferenciasPushEntrada, type PreferenciasPush } from "@jaa/contratos";
import { requisitarApi, type RespostaApi } from "@/lib/api";

// Som dos avisos: escolha da CONTA (sem cabeçalho de identidade), a mesma em todos os aparelhos dela.
export function buscarPreferenciasPush(): Promise<RespostaApi<PreferenciasPush>> {
  return requisitarApi("/preferencias-push", preferenciasPushSchema);
}

export function salvarPreferenciasPush(entrada: AtualizarPreferenciasPushEntrada): Promise<RespostaApi<PreferenciasPush>> {
  return requisitarApi("/preferencias-push", preferenciasPushSchema, { method: "PATCH", body: JSON.stringify(entrada) });
}
