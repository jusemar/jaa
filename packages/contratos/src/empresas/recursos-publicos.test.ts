import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { recursosDaEmpresaParaCliente, recursosPublicosEmpresaSchema } from "./recursos-publicos.ts";

describe("recursos da empresa para o cliente", () => {
  it("barbearia só de serviços (agenda + equipe): sem catálogo nem carrinho", () => {
    assert.deepEqual(recursosDaEmpresaParaCliente(["agenda", "equipe"], "servicos"), { segmento: "servicos", catalogo: false, pedidos: false, apresentacao: "produtos" });
  });
  it("restaurante: cardápio e carrinho, com a apresentação de cardápio", () => {
    assert.deepEqual(recursosDaEmpresaParaCliente(["catalogo", "pedidos", "opcoes_produto", "entrega"], "alimentacao"), { segmento: "alimentacao", catalogo: true, pedidos: true, apresentacao: "cardapio" });
  });
  it("serviços que também vendem: catálogo GENÉRICO de produtos e carrinho, mantendo a agenda", () => {
    assert.deepEqual(recursosDaEmpresaParaCliente(["catalogo", "pedidos", "entrega", "agenda", "equipe"], "servicos"), { segmento: "servicos", catalogo: true, pedidos: true, apresentacao: "produtos" });
  });
  it("catálogo só de vitrine (sem pedidos): sem carrinho; pedidos sem catálogo não vira carrinho", () => {
    assert.equal(recursosDaEmpresaParaCliente(["catalogo"], "comercio").pedidos, false);
    assert.equal(recursosDaEmpresaParaCliente(["pedidos"], "comercio").pedidos, false);
    // Só Compra Rápida: a conversa mostra o catálogo, mas sem carrinho (o pedido é só pelo balcão).
    assert.deepEqual(recursosDaEmpresaParaCliente(["catalogo", "pedidos", "compra_rapida"], "alimentacao"), { segmento: "alimentacao", catalogo: true, pedidos: false, apresentacao: "cardapio" });
    assert.equal(recursosDaEmpresaParaCliente(["catalogo", "pedidos", "retirada", "compra_rapida"], "alimentacao").pedidos, true);
  });
  it("empresa antiga sem tipo continua com o cardápio; comércio usa produtos; o contrato é estrito", () => {
    assert.equal(recursosDaEmpresaParaCliente(["catalogo"], null).apresentacao, "cardapio");
    assert.equal(recursosDaEmpresaParaCliente(["catalogo"], "comercio").apresentacao, "produtos");
    assert.equal(recursosPublicosEmpresaSchema.safeParse({ segmento: null, catalogo: true, pedidos: false, apresentacao: "produtos", extra: 1 }).success, false);
  });
});
