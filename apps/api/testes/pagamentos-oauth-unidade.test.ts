import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { criarCifragem, lerChaveCifragem } from "../src/features/pagamentos/lib/cifragem.js";
import { desafioPkce, estadoTemFormatoValido, gerarSegredoOauth, hashDoEstado } from "../src/features/pagamentos/lib/oauth.js";
import { ErroOauthMercadoPago, criarClienteOauthMercadoPago } from "../src/features/pagamentos/provedores/mercado-pago/cliente-oauth-mercado-pago.js";

// Regras puras da Central de Pagamentos e o cliente do Mercado Pago com `fetch` FALSO (nada sai da máquina).
describe("cifragem dos tokens", () => {
  const cifragem = criarCifragem(randomBytes(32));

  it("ida e volta; cada cifragem sai diferente (IV aleatório) e sem o texto original", () => {
    const a = cifragem.cifrar("APP_USR-segredo");
    const b = cifragem.cifrar("APP_USR-segredo");
    assert.notEqual(a, b);
    assert.ok(!a.includes("APP_USR"));
    assert.equal(cifragem.decifrar(a), "APP_USR-segredo");
  });

  it("adulterado ou com outra chave: falha alto, nunca devolve lixo", () => {
    const cifrado = cifragem.cifrar("token");
    const partes = cifrado.split(".");
    const adulterado = [...partes.slice(0, 3), Buffer.from("outra coisa").toString("base64url")].join(".");
    assert.throws(() => cifragem.decifrar(adulterado));
    assert.throws(() => criarCifragem(randomBytes(32)).decifrar(cifrado));
    assert.throws(() => cifragem.decifrar("formato-qualquer"));
  });

  it("chave do ambiente precisa ter 32 bytes", () => {
    assert.equal(lerChaveCifragem(randomBytes(32).toString("base64")).length, 32);
    assert.throws(() => lerChaveCifragem(randomBytes(16).toString("base64")), /32 bytes/);
  });
});

describe("state e PKCE", () => {
  it("state com formato fixo; hash hex de 64; desafio S256 do RFC 7636", () => {
    const estado = gerarSegredoOauth();
    assert.equal(estadoTemFormatoValido(estado), true);
    assert.equal(estadoTemFormatoValido("curto"), false);
    assert.equal(estadoTemFormatoValido(["a"]), false);
    assert.match(hashDoEstado(estado), /^[0-9a-f]{64}$/);
    // Exemplo do apêndice B do RFC 7636.
    assert.equal(desafioPkce("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
});

describe("cliente OAuth do Mercado Pago (fetch falso)", () => {
  const configuracao = { clientId: "123", clientSecret: "segredo", redirectUri: "https://exemplo.test/pagamentos/oauth/mercado_pago/retorno", credenciaisDeTeste: true };

  it("URL de autorização com todos os parâmetros documentados", () => {
    const url = new URL(criarClienteOauthMercadoPago(configuracao).urlAutorizacao({ estado: "e".repeat(43), codeChallenge: "desafio" }));
    assert.equal(url.origin + url.pathname, "https://auth.mercadopago.com/authorization");
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      client_id: "123",
      response_type: "code",
      platform_id: "mp",
      state: "e".repeat(43),
      redirect_uri: configuracao.redirectUri,
      code_challenge: "desafio",
      code_challenge_method: "S256",
    });
  });

  it("troca o código por JSON (com verifier e test_token) e lê a resposta", async () => {
    let enviado: { url: string; corpo: unknown } | null = null;
    const buscar: typeof fetch = async (entrada, opcoes) => {
      enviado = { url: String(entrada), corpo: JSON.parse(String(opcoes?.body)) };
      return new Response(JSON.stringify({ access_token: "TEST-abc", token_type: "bearer", expires_in: 15552000, scope: "read write offline_access", user_id: 241983636, refresh_token: "TG-x", public_key: "TEST-pk", live_mode: false }), { status: 200 });
    };
    const credenciais = await criarClienteOauthMercadoPago(configuracao, buscar).trocarCodigo({ codigo: "TG-codigo", codeVerifier: "verificador" });
    assert.deepEqual(enviado, {
      url: "https://api.mercadopago.com/oauth/token",
      corpo: { client_id: "123", client_secret: "segredo", grant_type: "authorization_code", code: "TG-codigo", redirect_uri: configuracao.redirectUri, code_verifier: "verificador", test_token: "true" },
    });
    assert.equal(credenciais.contaExternaId, "241983636");
    assert.equal(credenciais.modoTeste, true);
    assert.equal(credenciais.refreshToken, "TG-x");
    assert.ok(credenciais.expiraEm && credenciais.expiraEm.getTime() > Date.now() + 170 * 86_400_000);
  });

  it("recusa do provedor vira erro sem o corpo da resposta (pode ter dado da conta)", async () => {
    const buscar: typeof fetch = async () => new Response(JSON.stringify({ message: "invalid_grant", detalhe: "dado-sensivel" }), { status: 400 });
    await assert.rejects(criarClienteOauthMercadoPago(configuracao, buscar).trocarCodigo({ codigo: "x", codeVerifier: "y" }), (erro: unknown) => {
      assert.ok(erro instanceof ErroOauthMercadoPago);
      assert.ok(!erro.message.includes("dado-sensivel"));
      return true;
    });
  });
});
