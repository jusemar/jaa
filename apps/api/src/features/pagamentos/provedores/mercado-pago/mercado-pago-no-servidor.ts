import type { ClienteOauthMercadoPago } from "./cliente-oauth-mercado-pago.js";
import type { ClienteOrdersMercadoPago } from "./cliente-orders-mercado-pago.js";

/*
 * O MERCADO PAGO MONTADO NO SERVIDOR (`servidor.ts`, a partir das variáveis MERCADO_PAGO_*). Sem isto, o
 * provedor não existe: não aparece na Central, não conecta, não cobra, não recebe webhook.
 *
 * - `modoTeste`: credenciais do sandbox (`MERCADO_PAGO_AMBIENTE=teste`, só fora de produção). Conexão de
 *   um ambiente NUNCA é usada no outro (a conta conectada em teste não cobra em produção e vice-versa);
 * - `empresasLiberadas`: liberação controlada — fora da lista, o Mercado Pago é invisível e recusado,
 *   inclusive por chamada direta à API. Lista vazia = nenhuma empresa;
 * - `novasCobrancas`: falso = interruptor de emergência (cobranças já criadas continuam acompanhadas);
 * - `segredoWebhook`: sem ele todo webhook é recusado (a conciliação sob demanda continua confirmando).
 * O `payer.email` das orders é o do COMPRADOR de cada pedido, nunca um endereço fixo do servidor.
 */
export interface MercadoPagoNoServidor {
  oauth: ClienteOauthMercadoPago;
  orders: ClienteOrdersMercadoPago;
  modoTeste: boolean;
  empresasLiberadas: ReadonlySet<string>;
  novasCobrancas: boolean;
  segredoWebhook: string | null;
}
