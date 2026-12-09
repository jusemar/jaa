import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PedidoCompraRapida } from "@jaa/contratos";
import { acaoDeCancelamento, etapaNoBalcao, indicadorDosPedidos, quantidadeDeItens } from "./meus-pedidos.ts";

const base = {
  id: "0190a0a0-0000-7000-8000-000000000001",
  numero: 12,
  status: "recebido",
  pagamentoConfirmadoEm: null,
  motivoCancelamento: null,
  totalCentavos: 1500,
  itens: [
    { nomeProduto: "Açaí", quantidade: 2, precoUnitarioCentavos: 500, subtotalCentavos: 1000 },
    { nomeProduto: "Água", quantidade: 1, precoUnitarioCentavos: 500, subtotalCentavos: 500 },
  ],
} as unknown as PedidoCompraRapida;
const pedido = (mudancas: Partial<PedidoCompraRapida>): PedidoCompraRapida => ({ ...base, ...mudancas });
const PAGO = "2026-12-09T12:00:00.000Z";

describe("meus pedidos da Compra Rápida", () => {
  it("indicador: conta os em andamento (aguardando e pagos não entregues) e destaca os que esperam pagamento", () => {
    const lista = [
      pedido({}),
      pedido({ pagamentoConfirmadoEm: PAGO }),
      pedido({ status: "entregue", pagamentoConfirmadoEm: PAGO }),
      pedido({ status: "cancelado", motivoCancelamento: "Cancelado pelo cliente" }),
    ];
    assert.deepEqual(indicadorDosPedidos(lista), { emAndamento: 2, aguardandoPagamento: 1 });
    assert.deepEqual(indicadorDosPedidos([]), { emAndamento: 0, aguardandoPagamento: 0 });
  });

  it("cancelar só aguardando pagamento; pago = falar com o balcão (sem estorno automático); encerrado = nada", () => {
    assert.equal(acaoDeCancelamento(pedido({})), "cancelar");
    assert.equal(acaoDeCancelamento(pedido({ pagamentoConfirmadoEm: PAGO })), "falar-com-o-balcao");
    assert.equal(acaoDeCancelamento(pedido({ status: "em_preparacao", pagamentoConfirmadoEm: PAGO })), "falar-com-o-balcao");
    assert.equal(acaoDeCancelamento(pedido({ status: "entregue", pagamentoConfirmadoEm: PAGO })), "nenhuma");
    assert.equal(acaoDeCancelamento(pedido({ status: "cancelado", motivoCancelamento: "Cancelado pelo cliente" })), "nenhuma");
    assert.equal(acaoDeCancelamento(pedido({ simulado: true })), "nenhuma");
  });

  it("etapa no balcão só para pago e não entregue", () => {
    assert.equal(etapaNoBalcao(pedido({})), null);
    assert.equal(etapaNoBalcao(pedido({ pagamentoConfirmadoEm: PAGO })), "Aguardando retirada no balcão");
    assert.equal(etapaNoBalcao(pedido({ status: "pronto", pagamentoConfirmadoEm: PAGO })), "Pronto para retirar");
    assert.equal(etapaNoBalcao(pedido({ status: "entregue", pagamentoConfirmadoEm: PAGO })), null);
  });

  it("quantidade de itens soma as quantidades", () => {
    assert.equal(quantidadeDeItens(base), "3 itens");
    assert.equal(quantidadeDeItens(pedido({ itens: [{ nomeProduto: "Água", quantidade: 1, precoUnitarioCentavos: 500, subtotalCentavos: 500 }] as PedidoCompraRapida["itens"] })), "1 item");
  });
});
