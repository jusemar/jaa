import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { alterarQuantidade, assinaturaDaSelecao, itensSelecionados, manterSoOferecidos, totalDaSelecao } from "./selecao";

const produtos = [
  { id: "carne", precoCentavos: 1000 },
  { id: "queijo", precoCentavos: 1000 },
  { id: "caldo", precoCentavos: 500 },
];

describe("seleção da Compra Rápida", () => {
  it("nada começa selecionado; + e − ajustam; zero sai da seleção", () => {
    let quantidades = {};
    assert.equal(totalDaSelecao(quantidades, produtos), 0);
    quantidades = alterarQuantidade(quantidades, "carne", 1);
    quantidades = alterarQuantidade(quantidades, "caldo", 1);
    assert.equal(totalDaSelecao(quantidades, produtos), 1500);
    quantidades = alterarQuantidade(quantidades, "carne", -1);
    assert.deepEqual(itensSelecionados(quantidades, produtos), [{ produtoId: "caldo", quantidade: 1 }]);
    // Menos em zero não fica negativo.
    assert.deepEqual(alterarQuantidade(quantidades, "queijo", -1), quantidades);
  });

  it("respeita a quantidade máxima por item", () => {
    let quantidades = {};
    for (let vez = 0; vez < 120; vez++) quantidades = alterarQuantidade(quantidades, "carne", 1);
    assert.deepEqual(itensSelecionados(quantidades), [{ produtoId: "carne", quantidade: 99 }]);
  });

  it("produto que saiu da oferta deixa a seleção", () => {
    assert.deepEqual(manterSoOferecidos({ carne: 2, sumiu: 1 }, produtos), { carne: 2 });
  });

  it("a assinatura não depende da ordem e ignora zeros", () => {
    assert.equal(assinaturaDaSelecao({ caldo: 1, carne: 2 }), assinaturaDaSelecao({ carne: 2, caldo: 1, queijo: 0 }));
    assert.notEqual(assinaturaDaSelecao({ carne: 2 }), assinaturaDaSelecao({ carne: 3 }));
  });
});
