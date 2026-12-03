import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { caminhoDoBalcao, caminhoDoLink, ehModoAutoatendimento, linkDoBalcao, linkDoJaa, nomeUsuarioDoSegmento } from "./link-do-jaa.ts";

describe("Link do Jaaa", () => {
  it("é o @usuario no próprio site, sem id interno", () => {
    assert.equal(caminhoDoLink("pizzaria_oasis"), "/@pizzaria_oasis");
    assert.equal(linkDoJaa("https://jaa.com.br/", "pizzaria_oasis"), "https://jaa.com.br/@pizzaria_oasis");
  });

  it("a compra rápida tem endereço PRÓPRIO (/balcao): o link de sempre não muda", () => {
    assert.equal(caminhoDoLink("sabordacasa"), "/@sabordacasa");
    assert.equal(caminhoDoBalcao("sabordacasa"), "/@sabordacasa/balcao");
    assert.equal(linkDoBalcao("https://jaaa.com.br/", "sabordacasa"), "https://jaaa.com.br/@sabordacasa/balcao");
    assert.equal(linkDoBalcao("http://localhost:3334", "sabordacasa", { autoatendimento: true }), "http://localhost:3334/@sabordacasa/balcao?modo=autoatendimento");
  });

  it("o autoatendimento só vale quando pedido explicitamente", () => {
    assert.equal(ehModoAutoatendimento("autoatendimento"), true);
    for (const modo of [undefined, "", "Autoatendimento", "kiosk", ["autoatendimento"]]) assert.equal(ehModoAutoatendimento(modo), false);
  });

  it("lê o segmento do endereço, inclusive com o @ codificado e maiúsculas", () => {
    assert.equal(nomeUsuarioDoSegmento("@pizzaria_oasis"), "pizzaria_oasis");
    assert.equal(nomeUsuarioDoSegmento("%40pizzaria_oasis"), "pizzaria_oasis");
    assert.equal(nomeUsuarioDoSegmento("@Pizzaria_Oasis"), "pizzaria_oasis");
  });

  it("o que não é '@' + @usuario válido não vira destino (nada de endereço externo ou caminho)", () => {
    const recusados = [
      "pizzaria",
      "@",
      "@ab",
      "@https://malicioso.example",
      "%40https%3A%2F%2Fmalicioso.example",
      "@malicioso.example",
      "@//malicioso.example",
      "@a/../conta",
      "@usuario@outro",
      "@nome com espaço",
      "018f2c1e-7b2a-7c3d-9e4f-5a6b7c8d9e0f",
      "%E0%A4%A",
      "favicon.ico",
    ];
    for (const segmento of recusados) assert.equal(nomeUsuarioDoSegmento(segmento), null, segmento);
  });
});
