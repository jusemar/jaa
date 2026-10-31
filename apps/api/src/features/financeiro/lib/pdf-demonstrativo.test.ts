import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gerarPdfDemonstrativo } from "./pdf-demonstrativo.js";

const texto = (pdf: Buffer) => pdf.toString("latin1");

/** A tabela de referências do PDF: cada entrada precisa cair exatamente no objeto dela, senão leitores reclamam. */
function conferirReferencias(pdf: Buffer) {
  const conteudo = texto(pdf);
  const inicio = Number(/startxref\n(\d+)\n%%EOF/.exec(conteudo)?.[1]);
  assert.equal(conteudo.slice(inicio, inicio + 4), "xref");
  const linhas = conteudo.slice(inicio).split("\n");
  const total = Number(linhas[1]?.split(" ")[1]);
  for (let id = 1; id < total; id += 1) {
    const posicao = Number(linhas[2 + id]?.slice(0, 10));
    assert.equal(conteudo.slice(posicao, posicao + `${id} 0 obj`.length), `${id} 0 obj`, `objeto ${id}`);
  }
  return total;
}

describe("PDF do demonstrativo", () => {
  it("é um PDF bem formado, com a referência certa de cada objeto", () => {
    const pdf = gerarPdfDemonstrativo([{ texto: "Demonstrativo", negrito: true, tamanho: 16 }, { texto: "Período: 01/10/2026" }]);
    assert.ok(texto(pdf).startsWith("%PDF-1.4"));
    assert.equal(conferirReferencias(pdf), 7);
  });
  it("acentos em latim-1; parênteses escapados; o que não cabe vira ?", () => {
    const conteudo = texto(gerarPdfDemonstrativo([{ texto: "Comissão (João) \\ 💈" }]));
    assert.ok(conteudo.includes("(Comiss\xe3o \\(Jo\xe3o\\) \\\\ ?) Tj"));
  });
  it("muitas linhas viram várias páginas, sem perder nenhuma", () => {
    const linhas = Array.from({ length: 130 }, (_, indice) => ({ texto: `Linha ${indice}` }));
    const pdf = gerarPdfDemonstrativo(linhas);
    assert.equal(/\/Count (\d+)/.exec(texto(pdf))?.[1], "3");
    conferirReferencias(pdf);
    for (const linha of linhas) assert.ok(texto(pdf).includes(`(${linha.texto}) Tj`));
  });
  it("sem linhas ainda gera uma página válida", () => {
    conferirReferencias(gerarPdfDemonstrativo([]));
  });
});
