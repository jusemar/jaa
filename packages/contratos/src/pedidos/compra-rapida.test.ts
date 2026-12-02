import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { comDependencias, planejarDesativacao } from "../empresas/tipos-empresa.ts";
import {
  criarCompraRapidaEntradaSchema,
  formatarNumeroCompraRapida,
  situacaoCompraRapida,
} from "./compra-rapida.ts";
import { fluxoStatusPedido, montarTimelinePedido, proximoStatusPedido, rotuloAcaoAvancar } from "./status-pedido.ts";

describe("Compra Rápida: capacidade", () => {
  it("exige retirada (e, por ela, pedidos e catálogo); não traz entrega", () => {
    assert.deepEqual(comDependencias(["compra_rapida"]), ["catalogo", "pedidos", "retirada", "compra_rapida"]);
  });

  it("desligar a retirada com a Compra Rápida ligada fica bloqueado por ela", () => {
    const plano = planejarDesativacao(["catalogo", "pedidos", "retirada", "compra_rapida"], "retirada");
    assert.deepEqual(plano.bloqueadaPor, ["compra_rapida"]);
  });
});

describe("Compra Rápida: fluxo", () => {
  it("recebido → entregue, sem preparação nem pronto; o fluxo da conversa não muda", () => {
    assert.deepEqual(fluxoStatusPedido("retirada", "compra_rapida"), ["recebido", "entregue"]);
    assert.equal(proximoStatusPedido("recebido", "retirada", "compra_rapida"), "entregue");
    assert.equal(proximoStatusPedido("entregue", "retirada", "compra_rapida"), null);
    assert.equal(rotuloAcaoAvancar("recebido", "retirada", "compra_rapida"), "Entregar pedido");
    // Retirada comum (conversa) continua com as etapas de sempre.
    assert.equal(proximoStatusPedido("recebido", "retirada"), "em_preparacao");
    assert.deepEqual(fluxoStatusPedido("retirada"), ["recebido", "em_preparacao", "pronto", "entregue"]);
  });

  it("a linha do tempo da Compra Rápida tem só as duas etapas", () => {
    const etapas = montarTimelinePedido("recebido", [{ id: "019a0000-0000-7000-8000-000000000001", status: "recebido", ocorridoEm: "2026-11-30T12:00:00.000Z", motivo: null }], "retirada", "compra_rapida");
    assert.deepEqual(
      etapas.map((etapa) => [etapa.status, etapa.situacao]),
      [
        ["recebido", "atual"],
        ["entregue", "futura"],
      ],
    );
  });

  it("pagamento é situação separada: nunca 'confirmado' sem a confirmação da empresa", () => {
    assert.equal(situacaoCompraRapida({ status: "recebido", pagamentoConfirmadoEm: null }), "aguardando_pagamento");
    assert.equal(situacaoCompraRapida({ status: "recebido", pagamentoConfirmadoEm: "2026-11-30T12:00:00.000Z" }), "pagamento_confirmado");
    assert.equal(situacaoCompraRapida({ status: "entregue", pagamentoConfirmadoEm: "2026-11-30T12:00:00.000Z" }), "entregue");
    assert.equal(situacaoCompraRapida({ status: "cancelado", pagamentoConfirmadoEm: null }), "cancelado");
  });

  it("número falado no balcão com quatro dígitos", () => {
    assert.equal(formatarNumeroCompraRapida(42), "#0042");
    assert.equal(formatarNumeroCompraRapida(12345), "#12345");
  });
});

describe("Compra Rápida: entrada", () => {
  const base = { idCliente: "019a0000-0000-7000-8000-000000000001", empresaIdentidadeId: "019a0000-0000-7000-8000-000000000002" };
  const produto = "019a0000-0000-7000-8000-000000000003";

  it("só produto e quantidade; preço, total, troco ou endereço são recusados", () => {
    assert.ok(criarCompraRapidaEntradaSchema.safeParse({ ...base, itens: [{ produtoId: produto, quantidade: 2 }] }).success);
    assert.equal(criarCompraRapidaEntradaSchema.safeParse({ ...base, itens: [{ produtoId: produto, quantidade: 2, precoCentavos: 1 }] }).success, false);
    assert.equal(criarCompraRapidaEntradaSchema.safeParse({ ...base, totalCentavos: 1, itens: [{ produtoId: produto, quantidade: 1 }] }).success, false);
    assert.equal(criarCompraRapidaEntradaSchema.safeParse({ ...base, enderecoId: produto, itens: [{ produtoId: produto, quantidade: 1 }] }).success, false);
  });

  it("nada selecionado, quantidade zero ou produto repetido não passam", () => {
    assert.equal(criarCompraRapidaEntradaSchema.safeParse({ ...base, itens: [] }).success, false);
    assert.equal(criarCompraRapidaEntradaSchema.safeParse({ ...base, itens: [{ produtoId: produto, quantidade: 0 }] }).success, false);
    assert.equal(
      criarCompraRapidaEntradaSchema.safeParse({
        ...base,
        itens: [
          { produtoId: produto, quantidade: 1 },
          { produtoId: produto, quantidade: 1 },
        ],
      }).success,
      false,
    );
  });
});
