import { createHmac, timingSafeEqual } from "node:crypto";

/*
 * ASSINATURA DOS WEBHOOKS DO MERCADO PAGO (documentação de notificações, Orders):
 * - cabeçalho `x-signature: ts=<ts>,v1=<hmac>` e `x-request-id`;
 * - manifesto `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` (parte sem valor é omitida);
 * - HMAC-SHA256 em hexadecimal com a "assinatura secreta" da aplicação (painel → Webhooks).
 * `data.id` vem da query. A caixa do id não está documentada para Orders: aceita-se o valor como veio e em
 * minúsculas (as duas formas usam o MESMO segredo; não abre nada a quem não o tem). Comparação em tempo
 * constante. Tolerância do `ts` não documentada: 1 h, contra reenvio de uma notificação capturada.
 */
export const TOLERANCIA_ASSINATURA_MS = 60 * 60 * 1000;

function lerCabecalho(assinatura: string): { ts: string; v1: string } | null {
  const partes = new Map<string, string>();
  for (const parte of assinatura.split(",")) {
    const [chave, ...resto] = parte.split("=");
    if (chave && resto.length) partes.set(chave.trim(), resto.join("=").trim());
  }
  const ts = partes.get("ts");
  const v1 = partes.get("v1");
  return ts && v1 && /^\d+$/.test(ts) && /^[0-9a-f]{64}$/i.test(v1) ? { ts, v1: v1.toLowerCase() } : null;
}

export function manifestoAssinatura(partes: { dataId: string | null; idRequisicao: string | null; ts: string }): string {
  return `${partes.dataId ? `id:${partes.dataId};` : ""}${partes.idRequisicao ? `request-id:${partes.idRequisicao};` : ""}ts:${partes.ts};`;
}

export function assinaturaMercadoPagoValida(entrada: {
  cabecalhoAssinatura: unknown;
  idRequisicao: unknown;
  dataId: string | null;
  segredo: string;
  agora?: number;
}): boolean {
  if (typeof entrada.cabecalhoAssinatura !== "string" || entrada.segredo.length === 0) return false;
  const cabecalho = lerCabecalho(entrada.cabecalhoAssinatura);
  if (!cabecalho) return false;
  // `ts` em milissegundos (formato atual) ou segundos (exemplos antigos).
  const tsNumero = Number(cabecalho.ts);
  const tsMs = tsNumero < 1e12 ? tsNumero * 1000 : tsNumero;
  if (Math.abs((entrada.agora ?? Date.now()) - tsMs) > TOLERANCIA_ASSINATURA_MS) return false;

  const idRequisicao = typeof entrada.idRequisicao === "string" && entrada.idRequisicao.length > 0 ? entrada.idRequisicao : null;
  const esperado = Buffer.from(cabecalho.v1, "hex");
  const candidatos = new Set([entrada.dataId, entrada.dataId?.toLowerCase() ?? null]);
  for (const dataId of candidatos) {
    const calculado = createHmac("sha256", entrada.segredo).update(manifestoAssinatura({ dataId, idRequisicao, ts: cabecalho.ts })).digest();
    if (calculado.length === esperado.length && timingSafeEqual(calculado, esperado)) return true;
  }
  return false;
}
