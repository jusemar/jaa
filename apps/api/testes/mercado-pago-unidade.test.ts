import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { assinaturaMercadoPagoValida, manifestoAssinatura } from "../src/features/pagamentos/lib/assinatura-webhook-mercado-pago.js";
import { centavosDaOrder, situacaoDaOrder, transicaoPermitida, valorDaOrder } from "../src/features/pagamentos/lib/situacao-order-mercado-pago.js";
import { criarClienteOauthMercadoPago, ErroOauthMercadoPago } from "../src/features/pagamentos/provedores/mercado-pago/cliente-oauth-mercado-pago.js";
import { criarClienteOrdersMercadoPago, ErroApiMercadoPago } from "../src/features/pagamentos/provedores/mercado-pago/cliente-orders-mercado-pago.js";

/*
 * Regras puras do Mercado Pago (sem banco, sem rede: `fetch` falso). Os formatos seguem a documentação
 * oficial lida em 2026-12-08; NÃO substituem o teste real com o Mercado Pago.
 */
const SEGREDO = "assinatura-secreta-de-teste";

function assinar(manifesto: string) {
  return createHmac("sha256", SEGREDO).update(manifesto).digest("hex");
}

describe("assinatura do webhook", () => {
  const agora = 1_796_000_000_000;
  const ts = String(agora);

  it("manifesto como na documentação; parte sem valor é omitida", () => {
    assert.equal(manifestoAssinatura({ dataId: "ORD1", idRequisicao: "req", ts }), `id:ORD1;request-id:req;ts:${ts};`);
    assert.equal(manifestoAssinatura({ dataId: null, idRequisicao: null, ts }), `ts:${ts};`);
  });

  it("aceita a assinatura certa (também com o id em minúsculas) e recusa todo o resto", () => {
    const v1 = assinar(`id:ord1;request-id:req;ts:${ts};`);
    const valida = (cabecalho: unknown, extra: Partial<{ dataId: string | null; idRequisicao: unknown; agora: number; segredo: string }> = {}) =>
      assinaturaMercadoPagoValida({ cabecalhoAssinatura: cabecalho, idRequisicao: "req", dataId: "ORD1", segredo: SEGREDO, agora, ...extra });
    assert.equal(valida(`ts=${ts},v1=${v1}`), true);
    assert.equal(valida(`ts=${ts},v1=${v1}`, { segredo: "outro" }), false);
    assert.equal(valida(`ts=${ts},v1=${v1}`, { idRequisicao: "outra" }), false);
    assert.equal(valida(`ts=${ts},v1=${v1}`, { dataId: "ORD2" }), false);
    assert.equal(valida(`ts=${ts},v1=${v1}`, { agora: agora + 2 * 3600_000 }), false, "fora da tolerância");
    assert.equal(valida(`ts=${ts}`), false);
    assert.equal(valida(undefined), false);
    assert.equal(valida(`ts=abc,v1=${v1}`), false);
    assert.equal(valida(`ts=${ts},v1=${v1}`, { segredo: "" }), false);
  });
});

describe("estados da Orders API", () => {
  it("só processed/accredited é pago; o desconhecido nunca vira pago", () => {
    assert.deepEqual(situacaoDaOrder("processed", "accredited"), { situacao: "paga", conhecida: true });
    assert.deepEqual(situacaoDaOrder("action_required", "waiting_transfer"), { situacao: "pendente", conhecida: true });
    assert.deepEqual(situacaoDaOrder("canceled", "expired"), { situacao: "expirada", conhecida: true });
    assert.deepEqual(situacaoDaOrder("failed", "expired"), { situacao: "expirada", conhecida: true });
    assert.deepEqual(situacaoDaOrder("canceled", "canceled"), { situacao: "cancelada", conhecida: true });
    assert.deepEqual(situacaoDaOrder("refunded", "refunded"), { situacao: "estornada", conhecida: true });
    assert.deepEqual(situacaoDaOrder("processed", "refunded"), { situacao: "estornada", conhecida: true });
    assert.deepEqual(situacaoDaOrder("processed", "algo_novo"), { situacao: "pendente", conhecida: false });
    assert.deepEqual(situacaoDaOrder("status_novo", null), { situacao: "pendente", conhecida: false });
  });

  it("transições só avançam; pago tardio é aceito, regressão não", () => {
    assert.equal(transicaoPermitida("pendente", "paga"), true);
    assert.equal(transicaoPermitida("paga", "pendente"), false);
    assert.equal(transicaoPermitida("paga", "expirada"), false);
    assert.equal(transicaoPermitida("paga", "estornada"), true);
    assert.equal(transicaoPermitida("expirada", "paga"), true);
    assert.equal(transicaoPermitida("estornada", "paga"), false);
    assert.equal(transicaoPermitida("paga", "paga"), false);
  });

  it("valores em texto sem ponto flutuante", () => {
    assert.equal(valorDaOrder(100), "1.00");
    assert.equal(valorDaOrder(1505), "15.05");
    assert.equal(centavosDaOrder("15.05"), 1505);
    assert.equal(centavosDaOrder("15.5"), 1550);
    assert.equal(centavosDaOrder("15"), 1500);
    assert.equal(centavosDaOrder("abc"), null);
  });
});

type Chamada = { url: string; init: RequestInit };
function fetchFalso(respostas: Array<{ status: number; corpo: unknown }>) {
  const chamadas: Chamada[] = [];
  const buscar = (async (url: string | URL | Request, init?: RequestInit) => {
    chamadas.push({ url: String(url), init: init ?? {} });
    const proxima = respostas.shift();
    assert.ok(proxima, "chamada inesperada");
    return new Response(JSON.stringify(proxima.corpo), { status: proxima.status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { buscar, chamadas };
}

describe("clientes HTTP do Mercado Pago (fetch falso)", () => {
  it("renovar: grant_type=refresh_token; devolve o refresh NOVO; invalid_grant = revogada", async () => {
    const { buscar, chamadas } = fetchFalso([
      { status: 200, corpo: { access_token: "APP_USR-novo", refresh_token: "TG-novo", expires_in: 15552000, scope: "read write offline_access", user_id: 42, live_mode: true } },
      { status: 400, corpo: { error: "invalid_grant", message: "x" } },
      { status: 500, corpo: {} },
    ]);
    const cliente = criarClienteOauthMercadoPago({ clientId: "id", clientSecret: "segredo", redirectUri: "https://api.exemplo/retorno", credenciaisDeTeste: false }, buscar);
    const novas = await cliente.renovar("TG-velho");
    assert.equal(novas.refreshToken, "TG-novo");
    assert.equal(novas.modoTeste, false);
    assert.equal(novas.contaExternaId, "42");
    assert.deepEqual(JSON.parse(String(chamadas[0]?.init.body)), { client_id: "id", client_secret: "segredo", grant_type: "refresh_token", refresh_token: "TG-velho" });
    await assert.rejects(cliente.renovar("TG-novo"), (erro: unknown) => erro instanceof ErroOauthMercadoPago && erro.revogada && !erro.message.includes("invalid_grant"));
    await assert.rejects(cliente.renovar("TG-novo"), (erro: unknown) => erro instanceof ErroOauthMercadoPago && !erro.revogada);
  });

  it("criar order Pix: corpo da documentação, idempotência no cabeçalho, token da empresa; lê o Copia e Cola", async () => {
    const { buscar, chamadas } = fetchFalso([
      {
        status: 201,
        corpo: {
          id: "ORD01ABC",
          status: "action_required",
          status_detail: "waiting_transfer",
          external_reference: "ref-1",
          total_amount: "15.00",
          transactions: { payments: [{ id: "PAY1", status: "action_required", amount: "15.00", payment_method: { id: "pix", type: "bank_transfer", qr_code: "000201PIX", qr_code_base64: "", ticket_url: "https://x" } }] },
        },
      },
      { status: 409, corpo: {} },
    ]);
    const cliente = criarClienteOrdersMercadoPago({ urlApi: "https://api.mp.test" }, buscar);
    const order = await cliente.criarOrderPix("APP_USR-empresa", { chaveIdempotencia: "chave-1", referenciaExterna: "ref-1", valorCentavos: 1500, emailPagador: "p@exemplo.test" });
    assert.equal(order.copiaECola, "000201PIX");
    assert.equal(order.valorTotal, "15.00");
    const chamada = chamadas[0];
    assert.equal(chamada?.url, "https://api.mp.test/v1/orders");
    const cabecalhos = new Headers(chamada?.init.headers);
    assert.equal(cabecalhos.get("authorization"), "Bearer APP_USR-empresa");
    assert.equal(cabecalhos.get("x-idempotency-key"), "chave-1");
    assert.deepEqual(JSON.parse(String(chamada?.init.body)), {
      type: "online",
      processing_mode: "automatic",
      external_reference: "ref-1",
      total_amount: "15.00",
      payer: { email: "p@exemplo.test" },
      transactions: { payments: [{ amount: "15.00", payment_method: { id: "pix", type: "bank_transfer" }, expiration_time: "PT1H" }] },
    });
    await assert.rejects(cliente.consultarOrder("APP_USR-empresa", "ORD01ABC"), (erro: unknown) => erro instanceof ErroApiMercadoPago && erro.status === 409 && !erro.definitivo);
    assert.equal(new ErroApiMercadoPago(400).definitivo, true);
    assert.equal(new ErroApiMercadoPago(503).definitivo, false);
  });
});

describe("e-mail verdadeiro da conta (payer.email)", () => {
  it("só verificado, válido e de domínio real: técnico do telefone e do visitante nunca valem", async () => {
    const { emailVerdadeiroDaConta } = await import("../src/features/autenticacao/lib/email.js");
    assert.equal(emailVerdadeiroDaConta({ email: " Pessoa@Exemplo.com ", emailVerified: true }), "pessoa@exemplo.com");
    assert.equal(emailVerdadeiroDaConta({ email: "pessoa@exemplo.com", emailVerified: false }), null);
    assert.equal(emailVerdadeiroDaConta({ email: "a1b2@email-tecnico.jaa.invalid", emailVerified: true }), null);
    assert.equal(emailVerdadeiroDaConta({ email: "x@visitante.jaa.invalid", emailVerified: true }), null);
    assert.equal(emailVerdadeiroDaConta({ email: "não é e-mail", emailVerified: true }), null);
  });
});
