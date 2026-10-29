import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fechamentoDoPedido, modalidadeVigente, tituloDoPagamento, perguntarModalidade, rotuloAbaRecebimento } from "./modalidade-checkout.ts";

describe("checkout: entrega × retirada", () => {
  it("só entrega ou só retirada: nada a perguntar, já vem escolhida", () => {
    assert.equal(perguntarModalidade(["entrega"]), false);
    assert.equal(modalidadeVigente(["entrega"], null), "entrega");
    assert.equal(modalidadeVigente(["retirada"], null), "retirada");
  });

  it("as duas: pergunta, nada vem marcado, e trocar mantém a escolha válida", () => {
    assert.equal(perguntarModalidade(["entrega", "retirada"]), true);
    assert.equal(modalidadeVigente(["entrega", "retirada"], null), null);
    assert.equal(modalidadeVigente(["entrega", "retirada"], "retirada"), "retirada");
    // A empresa deixou de oferecer a escolhida: volta à que existe.
    assert.equal(modalidadeVigente(["entrega"], "retirada"), "entrega");
    assert.equal(modalidadeVigente([], "entrega"), null);
  });

  it("retirada: total = subtotal, linha 'Retirada no local' (nunca 'grátis'); entrega soma a taxa do servidor", () => {
    assert.deepEqual(fechamentoDoPedido("retirada", 4000, { estado: "sem-endereco" }), { rotuloLinha: "Retirada no local", valorLinha: null, totalCentavos: 4000 });
    assert.equal(fechamentoDoPedido("entrega", 4000, { estado: "atendido", freteCentavos: 700 }).totalCentavos, 4700);
    assert.equal(fechamentoDoPedido("entrega", 4000, { estado: "consultando" }).totalCentavos, null);
    assert.equal(fechamentoDoPedido(null, 4000, { estado: "atendido", freteCentavos: 0 }).totalCentavos, null);
    assert.equal(rotuloAbaRecebimento("retirada"), "Retirada e pagamento");
    assert.equal(tituloDoPagamento("retirada"), "Pagamento na retirada");
    assert.equal(tituloDoPagamento(null), "Pagamento");
  });
});
