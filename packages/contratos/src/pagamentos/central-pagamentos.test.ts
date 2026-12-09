import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CAPACIDADES_PROVEDOR_PAGAMENTO, ROTULO_CAPACIDADE_PROVEDOR_PAGAMENTO, alterarAtivacaoProvedorEntradaSchema, centralPagamentosSchema, conexaoOauthIniciadaSchema } from "./central-pagamentos.ts";

const pixDireto = {
  id: "pix_direto",
  nome: "Pix direto",
  descricao: "Receba na sua chave Pix.",
  capacidades: ["pix", "qr_code", "copia_e_cola", "confirmacao_manual"],
  tipoConexao: "chave_pix",
  liberadoParaUso: true,
  ativo: true,
  aviso: null,
  conexao: { situacao: "configurada", atualizadaEm: "2026-12-08T12:00:00.000Z", modoTeste: null },
};

describe("Central de Pagamentos: contrato", () => {
  it("aceita o Pix direto como o servidor devolve", () => {
    assert.deepEqual(centralPagamentosSchema.parse({ provedores: [pixDireto] }).provedores[0], pixDireto);
    assert.deepEqual(centralPagamentosSchema.parse({ provedores: [] }).provedores, []);
  });

  it("provedor não implementado não passa: nada de cartão 'em breve' vindo da API", () => {
    assert.equal(centralPagamentosSchema.safeParse({ provedores: [{ ...pixDireto, id: "efi" }] }).success, false);
  });

  it("estrito: campo interno (credencial, chave) nunca vaza pela Central", () => {
    assert.equal(centralPagamentosSchema.safeParse({ provedores: [{ ...pixDireto, chave: "52998224725" }] }).success, false);
    assert.equal(centralPagamentosSchema.safeParse({ provedores: [{ ...pixDireto, conexao: { ...pixDireto.conexao, token: "x" } }] }).success, false);
  });

  it("ativação: só o booleano, nada além", () => {
    assert.deepEqual(alterarAtivacaoProvedorEntradaSchema.parse({ ativo: false }), { ativo: false });
    assert.equal(alterarAtivacaoProvedorEntradaSchema.safeParse({ ativo: "nao" }).success, false);
    assert.equal(alterarAtivacaoProvedorEntradaSchema.safeParse({ ativo: true, empresaId: "x" }).success, false);
  });

  it("início do OAuth devolve só uma URL válida", () => {
    assert.equal(conexaoOauthIniciadaSchema.safeParse({ urlAutorizacao: "https://auth.mercadopago.com/authorization?x=1" }).success, true);
    assert.equal(conexaoOauthIniciadaSchema.safeParse({ urlAutorizacao: "nao-e-url" }).success, false);
  });

  it("toda capacidade tem rótulo para a interface", () => {
    for (const capacidade of CAPACIDADES_PROVEDOR_PAGAMENTO) assert.ok(ROTULO_CAPACIDADE_PROVEDOR_PAGAMENTO[capacidade]);
  });
});
