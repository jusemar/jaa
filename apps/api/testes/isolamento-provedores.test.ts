import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { carregarAmbiente } from "../src/lib/ambiente.js";
import { isolarProvedoresExternos } from "./apoio/isolar-provedores-externos.js";

/*
 * A suíte carrega o `.env` local, que pode ter SMS/e-mail/push/R2/Mapbox REAIS ligados. Nenhum teste
 * pode enxergar essas chaves (CLAUDE.md, seção 9).
 */
describe("isolamento dos provedores externos nos testes", () => {
  it("o processo da suíte não tem chave de provedor real e o ambiente cai nos padrões seguros", () => {
    const vazadas = Object.keys(process.env).filter((nome) => /^(COMTELE_|RESEND_|EXPO_ACCESS_TOKEN$|MAPBOX_|R2_)/.test(nome));
    assert.deepEqual(vazadas, []);
    const ambiente = carregarAmbiente();
    assert.equal(ambiente.OTP_ENTREGA, "desenvolvimento");
    assert.notEqual(ambiente.OTP_EMAIL_ENTREGA, "resend");
    assert.notEqual(ambiente.PUSH_ENTREGA, "expo");
  });

  it("desliga provedores reais de um ambiente qualquer, e respeita a exceção explícita", () => {
    const real = { OTP_ENTREGA: "comtele", COMTELE_API_KEY: "x", OTP_EMAIL_ENTREGA: "resend", RESEND_API_KEY: "x", PUSH_ENTREGA: "expo", R2_BUCKET: "b", MAPBOX_TOKEN: "t", DATABASE_URL: "postgres://local" };
    const isolado: NodeJS.ProcessEnv = { ...real };
    isolarProvedoresExternos(isolado);
    assert.deepEqual(isolado, { OTP_ENTREGA: "desenvolvimento", DATABASE_URL: "postgres://local" });
    const autorizado: NodeJS.ProcessEnv = { ...real, JAA_TESTE_PROVEDORES_REAIS: "1" };
    isolarProvedoresExternos(autorizado);
    assert.equal(autorizado.COMTELE_API_KEY, "x");
  });
});
