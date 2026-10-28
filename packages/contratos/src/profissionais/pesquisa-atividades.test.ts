import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LIMITE_SUGESTOES_ATIVIDADE, pesquisaAtividadesEntradaSchema, respostaPesquisaAtividadesSchema } from "./pesquisa-atividades.ts";

const sugestao = (indice: number) => ({ id: `0199b000-0002-7000-8000-00000000000${indice}`, nome: `Atividade ${indice}`, categoriaNome: "Casa", termoEncontrado: `Atividade ${indice}` });

describe("pesquisa de atividades", () => {
  it("no máximo 5 sugestões por resposta", () => {
    assert.equal(LIMITE_SUGESTOES_ATIVIDADE, 5);
    assert.equal(respostaPesquisaAtividadesSchema.safeParse({ atividades: [1, 2, 3, 4, 5].map(sugestao) }).success, true);
    assert.equal(respostaPesquisaAtividadesSchema.safeParse({ atividades: [1, 2, 3, 4, 5, 6].map(sugestao) }).success, false);
  });

  it("termo: ao menos 2 caracteres depois de aparar, até 80", () => {
    assert.deepEqual(pesquisaAtividadesEntradaSchema.parse({ termo: "  ca " }), { termo: "ca" });
    for (const termo of ["", " c ", "x".repeat(81)]) assert.equal(pesquisaAtividadesEntradaSchema.safeParse({ termo }).success, false, termo);
  });
});
