import * as z from "zod";
import { valorDaOrder } from "../../lib/situacao-order-mercado-pago.js";

/*
 * ORDERS API DO MERCADO PAGO (Checkout Transparente / Pix), conforme a documentação oficial lida em
 * 2026-12-08 (checkout-api-orders/payment-integration/websites/pix e a referência "Criar order"):
 * - criar: POST /v1/orders, `X-Idempotency-Key` obrigatório (1–128 caracteres), `type: "online"`,
 *   `processing_mode: "automatic"`, valores em TEXTO ("10.00"), `external_reference` até 64 caracteres,
 *   pagamento `{ id: "pix", type: "bank_transfer" }`, `expiration_time` em duração ISO 8601 (30 min–30 dias);
 * - consultar: GET /v1/orders/{id};
 * - cancelar: POST /v1/orders/{id}/cancel (lido em 2026-12-09, "Cancelar pagamento" da integração Pix): só
 *   enquanto o pagamento está pendente (`action_required`); pago ou encerrado, o Mercado Pago recusa.
 * O Pix fica em `transactions.payments[0].payment_method.qr_code` (Copia e Cola). SEMPRE com o access token
 * DA EMPRESA (OAuth): nunca com uma credencial da conta principal do Jaaa.
 * Nenhum corpo de resposta vai a log (traz dados do pagador).
 */
export const EXPIRACAO_PIX_ORDER = "PT1H";
export const EXPIRACAO_PIX_ORDER_MS = 60 * 60 * 1000;

const pagamentoSchema = z
  .object({
    id: z.string().optional(),
    status: z.string().optional(),
    status_detail: z.string().optional(),
    amount: z.string().optional(),
    payment_method: z.object({ id: z.string().optional(), qr_code: z.string().optional(), ticket_url: z.string().optional() }).partial().optional(),
  })
  .passthrough();

const orderSchema = z
  .object({
    id: z.string().min(1),
    status: z.string().min(1),
    status_detail: z.string().nullish(),
    external_reference: z.string().nullish(),
    total_amount: z.string().nullish(),
    currency: z.string().nullish(),
    user_id: z.union([z.string(), z.number()]).nullish(),
    collector_id: z.union([z.string(), z.number()]).nullish(),
    transactions: z.object({ payments: z.array(pagamentoSchema).optional() }).partial().nullish(),
  })
  .passthrough();

export interface OrderMercadoPago {
  id: string;
  status: string;
  statusDetalhe: string | null;
  referenciaExterna: string | null;
  valorTotal: string | null;
  moeda: string | null;
  // Conta dona da order, quando a resposta a trouxer (campo não garantido pela documentação).
  contaRecebedora: string | null;
  copiaECola: string | null;
}

export class ErroApiMercadoPago extends Error {
  constructor(readonly status: number) {
    super(`Mercado Pago respondeu HTTP ${status}.`);
  }
  // 4xx (fora 408/409/429) = a order NÃO foi criada; tentar de novo com o mesmo corpo não adianta.
  get definitivo(): boolean {
    return this.status >= 400 && this.status < 500 && ![408, 409, 429].includes(this.status);
  }
}

function lerOrder(dados: unknown): OrderMercadoPago {
  const order = orderSchema.parse(dados);
  const pagamento = order.transactions?.payments?.[0];
  const conta = order.user_id ?? order.collector_id ?? null;
  return {
    id: order.id,
    status: order.status,
    statusDetalhe: order.status_detail ?? null,
    referenciaExterna: order.external_reference ?? null,
    valorTotal: order.total_amount ?? null,
    moeda: order.currency ?? null,
    contaRecebedora: conta === null ? null : String(conta),
    copiaECola: pagamento?.payment_method?.qr_code ?? null,
  };
}

export interface ClienteOrdersMercadoPago {
  criarOrderPix(accessToken: string, dados: { chaveIdempotencia: string; referenciaExterna: string; valorCentavos: number; emailPagador: string }): Promise<OrderMercadoPago>;
  consultarOrder(accessToken: string, orderId: string): Promise<OrderMercadoPago>;
  cancelarOrder(accessToken: string, orderId: string, chaveIdempotencia: string): Promise<OrderMercadoPago>;
}

export function criarClienteOrdersMercadoPago({ urlApi = "https://api.mercadopago.com" }: { urlApi?: string } = {}, buscar: typeof fetch = fetch): ClienteOrdersMercadoPago {
  async function chamar(caminho: string, accessToken: string, init: RequestInit): Promise<OrderMercadoPago> {
    const resposta = await buscar(`${urlApi}${caminho}`, {
      ...init,
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json", "content-type": "application/json", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(15_000),
    });
    if (!resposta.ok) throw new ErroApiMercadoPago(resposta.status);
    return lerOrder(await resposta.json());
  }
  return {
    criarOrderPix(accessToken, { chaveIdempotencia, referenciaExterna, valorCentavos, emailPagador }) {
      const valor = valorDaOrder(valorCentavos);
      return chamar("/v1/orders", accessToken, {
        method: "POST",
        headers: { "x-idempotency-key": chaveIdempotencia },
        body: JSON.stringify({
          type: "online",
          processing_mode: "automatic",
          external_reference: referenciaExterna,
          total_amount: valor,
          payer: { email: emailPagador },
          transactions: { payments: [{ amount: valor, payment_method: { id: "pix", type: "bank_transfer" }, expiration_time: EXPIRACAO_PIX_ORDER }] },
        }),
      });
    },
    consultarOrder(accessToken, orderId) {
      return chamar(`/v1/orders/${encodeURIComponent(orderId)}`, accessToken, { method: "GET" });
    },
    cancelarOrder(accessToken, orderId, chaveIdempotencia) {
      return chamar(`/v1/orders/${encodeURIComponent(orderId)}/cancel`, accessToken, { method: "POST", headers: { "x-idempotency-key": chaveIdempotencia } });
    },
  };
}
