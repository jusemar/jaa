import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ProdutoCompraRapida } from "@jaa/contratos";
import { alterarQuantidade, itensSelecionados, removerDaSelecao, totalDaSelecao } from "./selecao";
import { ABA_SEM_CATEGORIA, abasDaVitrine } from "./vitrine";
import { atendimentoEmCurso, faseDaInatividade, segundosParaRecomecar } from "./atendimento";

const PRATOS = "00000000-0000-4000-8000-000000000001";
const BEBIDAS = "00000000-0000-4000-8000-000000000002";
const VAZIA = "00000000-0000-4000-8000-000000000003";

function produto(id: string, precoCentavos: number, categoriaId: string | null): ProdutoCompraRapida {
  return { id, nome: id, descricao: null, precoCentavos, imagemUrl: null, categoriaId };
}

const produtos = [produto("prato", 1000, PRATOS), produto("refri", 500, BEBIDAS), produto("suco", 600, BEBIDAS), produto("agua", 300, BEBIDAS)];
const categorias = [
  { id: PRATOS, nome: "Pratos" },
  { id: BEBIDAS, nome: "Bebidas" },
];

describe("vitrine da Compra Rápida (abas = categorias reais)", () => {
  it("cada categoria com produto vira uma aba, na ordem da empresa", () => {
    const abas = abasDaVitrine({ categorias, produtos });
    assert.deepEqual(
      abas.map((aba) => [aba.nome, aba.produtos.map((p) => p.id)]),
      [
        ["Pratos", ["prato"]],
        ["Bebidas", ["refri", "suco", "agua"]],
      ],
    );
  });

  it("categoria sem produto oferecido não vira aba vazia; produto sem categoria vai para 'Outros', por último", () => {
    const abas = abasDaVitrine({ categorias: [...categorias, { id: VAZIA, nome: "Sobremesas" }], produtos: [...produtos, produto("bala", 100, null)] });
    assert.deepEqual(
      abas.map((aba) => aba.nome),
      ["Pratos", "Bebidas", "Outros"],
    );
    assert.equal(abas.at(-1)?.id, ABA_SEM_CATEGORIA);
  });

  it("sem nenhuma categoria: uma aba só, 'Produtos'", () => {
    const abas = abasDaVitrine({ categorias: [], produtos: [produto("a", 100, null), produto("b", 200, null)] });
    assert.deepEqual(
      abas.map((aba) => [aba.nome, aba.produtos.length]),
      [["Produtos", 2]],
    );
  });

  it("a categoria vira seção 'do dia' só quando o servidor diz; sem a informação, é comum", () => {
    const abas = abasDaVitrine({ categorias: [{ id: PRATOS, nome: "Pratos", doDia: true }, { id: BEBIDAS, nome: "Bebidas" }], produtos: [...produtos, produto("bala", 100, null)] });
    assert.deepEqual(abas.map((aba) => [aba.nome, aba.doDia]), [["Pratos", true], ["Bebidas", false], ["Outros", false]]);
  });

  it("trocar de aba não perde o que foi escolhido: a seleção é da página, e o total soma todas as abas", () => {
    let quantidades = alterarQuantidade({}, "prato", 1);
    // ...cliente vai para "Bebidas" (a seleção não depende da aba)...
    quantidades = alterarQuantidade(alterarQuantidade(quantidades, "refri", 1), "suco", 1);
    quantidades = alterarQuantidade(quantidades, "suco", 1);
    assert.equal(totalDaSelecao(quantidades, produtos), 1000 + 500 + 1200);
    assert.deepEqual(itensSelecionados(quantidades, produtos), [
      { produtoId: "prato", quantidade: 1 },
      { produtoId: "refri", quantidade: 1 },
      { produtoId: "suco", quantidade: 2 },
    ]);
  });

  it("remover tira o produto inteiro, qualquer que seja a quantidade", () => {
    const quantidades = alterarQuantidade(alterarQuantidade(alterarQuantidade({}, "suco", 1), "suco", 1), "agua", 1);
    const sem = removerDaSelecao(quantidades, "suco");
    assert.deepEqual(sem, { agua: 1 });
    assert.equal(totalDaSelecao(sem, produtos), 300);
    assert.equal(removerDaSelecao(sem, "suco"), sem, "remover o que não está não muda nada");
  });
});

describe("autoatendimento: inatividade", () => {
  it("só conta tempo quando há o que limpar", () => {
    assert.equal(atendimentoEmCurso({ itensEscolhidos: 0, pedidoAberto: false }), null);
    assert.equal(atendimentoEmCurso({ itensEscolhidos: 2, pedidoAberto: false }), "escolhendo");
    assert.equal(atendimentoEmCurso({ itensEscolhidos: 0, pedidoAberto: true }), "pagando");
  });

  it("escolhendo: aviso aos 60 s, recomeço aos 80 s", () => {
    assert.equal(faseDaInatividade(59_999, "escolhendo"), "ativo");
    assert.equal(faseDaInatividade(60_000, "escolhendo"), "aviso");
    assert.equal(segundosParaRecomecar(60_000, "escolhendo"), 20);
    assert.equal(faseDaInatividade(80_000, "escolhendo"), "recomecar");
  });

  it("pagando (QR Code na tela): espera bem mais, o cliente está no celular dele", () => {
    assert.equal(faseDaInatividade(80_000, "pagando"), "ativo");
    assert.equal(faseDaInatividade(180_000, "pagando"), "aviso");
    assert.equal(segundosParaRecomecar(195_000, "pagando"), 15);
    assert.equal(faseDaInatividade(210_000, "pagando"), "recomecar");
  });
});
