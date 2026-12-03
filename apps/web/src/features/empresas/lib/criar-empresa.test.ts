import assert from "node:assert/strict";
import { describe, it } from "node:test";

describe("criar empresa: uma por conta", () => {
  it("quem já criou uma empresa vê '+ Criar empresa' DESATIVADO, com o limite dito ao lado, e não abre o formulário", async () => {
    const { readFileSync } = await import("node:fs");
    const { AVISO_LIMITE_DE_EMPRESAS, avisoLimiteDeEmpresas } = await import("@jaa/contratos");
    assert.equal(AVISO_LIMITE_DE_EMPRESAS, "Limite: 1 empresa por usuário.");
    // O aviso diz o teto EFETIVO da conta (vindo da API); sem exceção, é exatamente o da regra geral.
    assert.equal(avisoLimiteDeEmpresas(), AVISO_LIMITE_DE_EMPRESAS);
    assert.equal(avisoLimiteDeEmpresas(3), "Limite: 3 empresas por usuário.");
    const tela = readFileSync(new URL("../components/area-empresas.tsx", import.meta.url), "utf8");
    assert.ok(tela.includes("disabled={!podeCriar}"));
    // Visitante recebe "Criar conta / Entrar"; com conta, só abre o formulário quem pode criar.
    assert.ok(tela.includes("else if (podeCriar) setCriando((atual) => !atual);"));
    assert.ok(tela.includes("{limiteAtingido && (") && tela.includes("{avisoLimiteDeEmpresas(maximoCriadas)}"));
    assert.ok(tela.includes("{podeCriar && criando && <FluxoCriarEmpresa"), "o formulário só existe para quem pode criar");
    // A lista das empresas existentes continua sendo mostrada sempre.
    assert.ok(tela.includes("<ListaEmpresas empresas={empresas ?? []}"));
  });
});
