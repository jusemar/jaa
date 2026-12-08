import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { estadoDaRolagem, passoDaSeta } from "./rolagem-horizontal.ts";

describe("rolagem horizontal da fileira de produtos", () => {
  it("tudo à vista: nenhum controle", () => {
    assert.deepEqual(estadoDaRolagem(0, 600, 600), { transborda: false, podeVoltar: false, podeAvancar: false, fracaoVisivel: 1, posicao: 0 });
    assert.equal(estadoDaRolagem(0, 600, 601).transborda, false);
  });

  it("no começo só avança; no meio, os dois; no fim só volta", () => {
    assert.deepEqual([estadoDaRolagem(0, 300, 900).podeVoltar, estadoDaRolagem(0, 300, 900).podeAvancar], [false, true]);
    assert.deepEqual([estadoDaRolagem(300, 300, 900).podeVoltar, estadoDaRolagem(300, 300, 900).podeAvancar], [true, true]);
    assert.deepEqual([estadoDaRolagem(599.5, 300, 900).podeVoltar, estadoDaRolagem(599.5, 300, 900).podeAvancar], [true, false]);
  });

  it("indicador: fração visível e posição", () => {
    const meio = estadoDaRolagem(300, 300, 900);
    assert.equal(meio.fracaoVisivel, 1 / 3);
    assert.equal(meio.posicao, 0.5);
  });

  it("a seta anda quase uma tela, nunca menos que um cartão", () => {
    assert.equal(passoDaSeta(400), 320);
    assert.equal(passoDaSeta(100), 120);
  });
});
