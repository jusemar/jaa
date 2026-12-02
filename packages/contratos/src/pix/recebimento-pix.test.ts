import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { definirRecebimentoPixEntradaSchema, normalizarChavePix, textoParaBrCode } from "./recebimento-pix.ts";

const chave = (tipo: Parameters<typeof normalizarChavePix>[0], texto: string) => {
  const resultado = normalizarChavePix(tipo, texto);
  return resultado.ok ? resultado.chave : null;
};

describe("chave Pix: formato do DICT (manual 2.5.1)", () => {
  it("CPF: só dígitos, com dígitos verificadores", () => {
    assert.equal(chave("cpf", "529.982.247-25"), "52998224725");
    assert.equal(chave("cpf", "529.982.247-24"), null);
    assert.equal(chave("cpf", "111.111.111-11"), null);
    assert.equal(chave("cpf", "5299822472"), null);
  });

  it("CNPJ numérico e ALFANUMÉRICO (exemplo do manual)", () => {
    assert.equal(chave("cnpj", "11.222.333/0001-81"), "11222333000181");
    assert.equal(chave("cnpj", "11.222.333/0001-82"), null);
    assert.equal(chave("cnpj", "12.abc.345/01de-35"), "12ABC34501DE35");
    assert.equal(chave("cnpj", "12ABC34501DE36"), null);
    assert.equal(chave("cnpj", "00000000000000"), null);
  });

  it("celular: formato internacional +55 DDD 9 + 8 dígitos; fixo não é chave", () => {
    assert.equal(chave("telefone", "(31) 98765-4321"), "+5531987654321");
    assert.equal(chave("telefone", "+55 61 91234-5678"), "+5561912345678");
    assert.equal(chave("telefone", "(31) 3333-4444"), null);
    assert.equal(chave("telefone", "987654321"), null);
  });

  it("e-mail em minúsculas, até 77 caracteres, sem acento", () => {
    assert.equal(chave("email", " Fulano_da_Silva.Recebedor@Example.com "), "fulano_da_silva.recebedor@example.com");
    assert.equal(chave("email", "joão@exemplo.com"), null);
    assert.equal(chave("email", `${"a".repeat(70)}@exemplo.com`), null);
    assert.equal(chave("email", "sem-arroba"), null);
  });

  it("chave aleatória com hífens, em minúsculas (aceita o exemplo oficial)", () => {
    assert.equal(chave("aleatoria", "123E4567-E12B-12D1-A456-426655440000"), "123e4567-e12b-12d1-a456-426655440000");
    assert.equal(chave("aleatoria", "123e4567e12b12d1a456426655440000"), null);
  });
});

describe("nome e cidade no formato do QR Code", () => {
  it("sem acento, ASCII, espaços colapsados, cortado no limite do BR Code", () => {
    assert.equal(textoParaBrCode("  Pastelaria   São João  ", 25), "Pastelaria Sao Joao");
    assert.equal(textoParaBrCode("São José dos Campos", 15), "Sao Jose dos Ca");
    assert.equal(textoParaBrCode("Café ☕ Ação", 25), "Cafe Acao");
  });

  it("a entrada é validada e normalizada inteira; o erro da chave vai para o campo chave", () => {
    const valida = definirRecebimentoPixEntradaSchema.safeParse({ tipoChave: "telefone", chave: "(31) 98765-4321", nomeRecebedor: "Pastelaria do Zé", cidade: "Belo Horizonte" });
    assert.ok(valida.success);
    assert.deepEqual(valida.data, { tipoChave: "telefone", chave: "+5531987654321", nomeRecebedor: "Pastelaria do Ze", cidade: "Belo Horizonte" });
    const invalida = definirRecebimentoPixEntradaSchema.safeParse({ tipoChave: "cpf", chave: "123", nomeRecebedor: "Pastelaria", cidade: "BH" });
    assert.ok(!invalida.success);
    assert.deepEqual(invalida.error.issues[0]?.path, ["chave"]);
    assert.ok(!definirRecebimentoPixEntradaSchema.safeParse({ tipoChave: "cpf", chave: "529.982.247-25", nomeRecebedor: "Z", cidade: "BH" }).success);
    assert.ok(!definirRecebimentoPixEntradaSchema.safeParse({ tipoChave: "cpf", chave: "529.982.247-25", nomeRecebedor: "Zé Lanches", cidade: "BH", extra: 1 }).success);
  });
});
