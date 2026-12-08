import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizarChavePix } from "@jaa/contratos";
import { exibirChavePix, finalDaChavePix, mascararChavePix } from "./mascara-chave-pix.ts";

describe("máscara da chave Pix (só apresentação)", () => {
  it("CPF, CNPJ (inclusive alfanumérico) e celular, enquanto digita", () => {
    assert.equal(mascararChavePix("cpf", "5299822"), "529.982.2");
    assert.equal(mascararChavePix("cpf", "529.982.247-25999"), "529.982.247-25");
    assert.equal(mascararChavePix("cnpj", "11222333000181"), "11.222.333/0001-81");
    assert.equal(mascararChavePix("cnpj", "12abc34501de35"), "12.ABC.345/01DE-35");
    assert.equal(mascararChavePix("telefone", "31987654321"), "(31) 98765-4321");
    assert.equal(mascararChavePix("telefone", "+55 31 98765-4321"), "(31) 98765-4321");
  });

  it("e-mail e aleatória ficam como digitados", () => {
    assert.equal(mascararChavePix("email", "Loja@Exemplo.com"), "Loja@Exemplo.com");
    assert.equal(mascararChavePix("aleatoria", "123e4567-e12b-12d1-a456-426655440000"), "123e4567-e12b-12d1-a456-426655440000");
  });

  it("o texto mascarado continua sendo normalizado para o formato do DICT", () => {
    assert.deepEqual(normalizarChavePix("cpf", mascararChavePix("cpf", "52998224725")), { ok: true, chave: "52998224725" });
    assert.deepEqual(normalizarChavePix("telefone", mascararChavePix("telefone", "31987654321")), { ok: true, chave: "+5531987654321" });
    assert.deepEqual(normalizarChavePix("cnpj", mascararChavePix("cnpj", "11222333000181")), { ok: true, chave: "11222333000181" });
  });

  it("exibe a chave gravada e só o final dela", () => {
    assert.equal(exibirChavePix("telefone", "+5531987654321"), "+55 (31) 98765-4321");
    assert.equal(exibirChavePix("cpf", "52998224725"), "529.982.247-25");
    assert.equal(finalDaChavePix("52998224725"), "••••4725");
  });
});
