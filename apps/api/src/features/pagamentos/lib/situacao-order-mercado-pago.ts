/*
 * ESTADOS REAIS DA ORDERS API (página "Status da order", lida em 2026-12-08) → situação da cobrança no
 * Jaaa. NÃO são os da antiga Payments API. O pagamento só conta como recebido em `processed/accredited`
 * (o próprio Mercado Pago: "a order foi processada com sucesso e o pagamento foi creditado").
 *
 * | status (detalhe)                                   | situação  |
 * |----------------------------------------------------|-----------|
 * | created, processing, action_required (qualquer)    | pendente  |
 * | processed / accredited                             | paga      |
 * | processed / partially_refunded                     | paga (o pedido foi pago; a devolução parcial é da empresa) |
 * | processed / refunded (resposta do estorno), refunded, charged_back | estornada |
 * | canceled / expired, failed / expired               | expirada  |
 * | canceled (outros)                                  | cancelada |
 * | failed (outros)                                    | falhou    |
 * Qualquer combinação desconhecida fica PENDENTE (nunca vira "paga" por suposição) e é registrada.
 */
export type SituacaoCobranca = "pendente" | "paga" | "expirada" | "cancelada" | "estornada" | "falhou";

export function situacaoDaOrder(status: string, detalhe: string | null): { situacao: SituacaoCobranca; conhecida: boolean } {
  const s = status.toLowerCase();
  const d = (detalhe ?? "").toLowerCase();
  if (s === "created" || s === "processing" || s === "action_required") return { situacao: "pendente", conhecida: true };
  if (s === "processed") {
    if (d === "accredited" || d === "partially_refunded") return { situacao: "paga", conhecida: true };
    if (d === "refunded") return { situacao: "estornada", conhecida: true };
    return { situacao: "pendente", conhecida: false };
  }
  if (s === "refunded" || s === "charged_back") return { situacao: "estornada", conhecida: true };
  if ((s === "canceled" || s === "cancelled" || s === "failed") && d === "expired") return { situacao: "expirada", conhecida: true };
  if (s === "canceled" || s === "cancelled") return { situacao: "cancelada", conhecida: true };
  if (s === "failed") return { situacao: "falhou", conhecida: true };
  return { situacao: "pendente", conhecida: false };
}

/*
 * Transições ACEITAS (o estado só avança; notificação atrasada ou fora de ordem não desfaz nada):
 * criando/pendente → qualquer; paga → estornada; terminais (expirada, cancelada, falhou, estornada) → paga
 * só em um caso: o provedor diz que foi pago (pagamento tardio é registrado, nunca ignorado).
 */
export function transicaoPermitida(de: SituacaoCobranca | "criando", para: SituacaoCobranca): boolean {
  if (de === para) return false;
  if (de === "criando" || de === "pendente") return true;
  if (de === "paga") return para === "estornada";
  if (de === "estornada") return false;
  return para === "paga";
}

// Centavos → "10.00" (formato de valor da Orders API) e de volta, sem ponto flutuante.
export function valorDaOrder(centavos: number): string {
  return `${Math.trunc(centavos / 100)}.${String(centavos % 100).padStart(2, "0")}`;
}

export function centavosDaOrder(valor: string): number | null {
  const casou = /^(\d+)(?:\.(\d{1,2}))?$/.exec(valor.trim());
  if (!casou) return null;
  return Number(casou[1]) * 100 + Number((casou[2] ?? "0").padEnd(2, "0"));
}
