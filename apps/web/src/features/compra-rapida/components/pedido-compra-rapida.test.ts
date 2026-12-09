import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PedidoCompraRapida } from "@jaa/contratos";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PagamentoConfirmado } from "./pedido-compra-rapida.tsx";

const texto = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const pedido: PedidoCompraRapida = {
  id: "01a25a1b-d511-7dd9-92f7-3aaa1139de00",
  numero: 7,
  status: "recebido",
  pagamentoConfirmadoEm: "2026-12-09T09:23:13.000Z",
  motivoCancelamento: null,
  totalCentavos: 50,
  itens: [{ nomeProduto: "Água mineral 500 ml", quantidade: 1, precoUnitarioCentavos: 50, subtotalCentavos: 50 }],
  empresa: { identidadeId: "01a25a1b-d511-7dd9-92f7-3aaa1139de01", nome: "Loja Teste", nomeUsuario: "lojateste" },
  cobrancaPix: null,
  criadoEm: "2026-12-09T09:21:42.000Z",
};

describe("sucesso do pagamento (Compra Rápida e Autoatendimento)", () => {
  for (const autoatendimento of [false, true]) {
    it(`${autoatendimento ? "autoatendimento" : "Compra Rápida"}: check, título, número, valor pago e orientação; sem QR, sem copiar, sem dizer quem confirmou`, () => {
      const html = renderToStaticMarkup(createElement(PagamentoConfirmado, { pedido, aoFazerOutroPedido: () => {}, autoatendimento }));
      const visivel = texto(html);
      assert.ok(visivel.includes("Pagamento confirmado!"));
      assert.match(html, /data-numero-pedido[^>]*>#?0*7</);
      assert.ok(visivel.includes("Valor pago") && /R\$\s?0,50/.test(visivel));
      assert.ok(visivel.includes("Informe o número do seu pedido no balcão para retirar."));
      // Celular do cliente: a tela pode servir de apoio; o tablet da loja não fica com o cliente. Comprovante nunca.
      assert.equal(visivel.includes("Se necessário, apresente esta tela de confirmação."), !autoatendimento);
      assert.ok(!/comprovante/i.test(visivel));
      assert.ok(visivel.includes("Água mineral 500 ml"));
      assert.match(html, /class="sucesso-circulo/);
      assert.doesNotMatch(html, /data-pix|data-pix-copia-e-cola|QR Code/);
      assert.ok(!visivel.includes("pelo estabelecimento") && !visivel.includes("Mercado Pago") && !visivel.includes("Pix direto"));
      assert.match(html, autoatendimento ? /data-novo-atendimento/ : /data-fazer-outro-pedido[^>]*>Fazer outro pedido/);
    });
  }
});
