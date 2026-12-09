import type { ClienteOauthMercadoPago } from "./cliente-oauth-mercado-pago.js";
import type { ClienteOrdersMercadoPago } from "./cliente-orders-mercado-pago.js";

/*
 * O MERCADO PAGO MONTADO NO SERVIDOR (`servidor.ts`, a partir das variáveis MERCADO_PAGO_*). Sem isto, o
 * provedor não existe: não aparece na Central, não conecta, não cobra, não recebe webhook.
 *
 * - `modoTeste`: credenciais do sandbox (`MERCADO_PAGO_AMBIENTE=teste`, só fora de produção). Conexão de
 *   um ambiente NUNCA é usada no outro (a conta conectada em teste não cobra em produção e vice-versa);
 * - liberação (`mercadoPagoLiberadoPara`): `liberacaoGeral` falso = só as `empresasLiberadas` (lista
 *   vazia = nenhuma); verdadeiro = toda empresa elegível. `empresasBloqueadas` vale SEMPRE e vence as duas.
 *   Fora da liberação, o Mercado Pago é invisível e recusado, inclusive por chamada direta à API. Cada
 *   empresa só cobra com a PRÓPRIA conexão OAuth, e só se ativou o provedor na Central;
 * - `novasCobrancas`: falso = interruptor de emergência (cobranças já criadas continuam acompanhadas);
 * - `segredoWebhook`: sem ele todo webhook é recusado (a conciliação sob demanda continua confirmando).
 * O `payer.email` das orders é o do COMPRADOR de cada pedido, nunca um endereço fixo do servidor.
 */
export interface MercadoPagoNoServidor {
  oauth: ClienteOauthMercadoPago;
  orders: ClienteOrdersMercadoPago;
  modoTeste: boolean;
  liberacaoGeral: boolean;
  empresasLiberadas: ReadonlySet<string>;
  empresasBloqueadas: ReadonlySet<string>;
  novasCobrancas: boolean;
  segredoWebhook: string | null;
}

/** Liberação do Mercado Pago para a empresa (a capacidade `compra_rapida` é conferida à parte). */
export function mercadoPagoLiberadoPara(mercadoPago: MercadoPagoNoServidor, empresaId: string): boolean {
  if (mercadoPago.empresasBloqueadas.has(empresaId)) return false;
  return mercadoPago.liberacaoGeral || mercadoPago.empresasLiberadas.has(empresaId);
}
