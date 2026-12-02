import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ID_TIPO_EMPRESA, type TipoEmpresa } from "@jaa/contratos";
import { alternarModalidade, capacidadesDaEscolha, entradaDeCriacao, erroDaDescricao, itensDoQueVaiUsar, perguntaHibrida, perguntaModalidades } from "./criacao-empresa.ts";

const tipo = (codigo: keyof typeof ID_TIPO_EMPRESA, segmento: TipoEmpresa["segmento"], capacidadesPadrao: TipoEmpresa["capacidadesPadrao"], exigeDescricao = false): TipoEmpresa => ({
  id: ID_TIPO_EMPRESA[codigo],
  segmento,
  codigo,
  nome: codigo,
  descricao: null,
  exigeDescricao,
  capacidadesPadrao,
});

const restaurante = tipo("restaurante", "alimentacao", ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega"]);
const pizzaria = tipo("pizzaria", "alimentacao", ["catalogo", "pedidos", "opcoes_produto", "entrega"]);
const pet = tipo("pet-shop", "comercio", ["catalogo", "pedidos", "entrega"]);
const salao = tipo("salao-de-beleza", "servicos", ["agenda", "equipe"]);
const outro = tipo("outro-comercio", "comercio", ["catalogo", "pedidos", "entrega"], true);

describe("criar empresa: segmento → tipo → o que vai usar", () => {
  it("Restaurante tem opções por dia; Pizzaria não", () => {
    assert.ok(capacidadesDaEscolha(restaurante, false).includes("programacao_semanal"));
    assert.ok(!capacidadesDaEscolha(pizzaria, false).includes("programacao_semanal"));
  });

  it("pergunta híbrida: Pet shop pode agendar; Salão pode vender", () => {
    assert.match(perguntaHibrida(pet)?.pergunta ?? "", /serviços/);
    assert.deepEqual(capacidadesDaEscolha(pet, true), ["catalogo", "pedidos", "entrega", "agenda"]);
    assert.match(perguntaHibrida(salao)?.pergunta ?? "", /vende produtos/);
    assert.deepEqual(capacidadesDaEscolha(salao, true), ["catalogo", "pedidos", "entrega", "agenda", "equipe"]);
  });

  it("'O que você vai usar' em linguagem de gente; equipe já existe (nada de 'em breve')", () => {
    const itens = itensDoQueVaiUsar(capacidadesDaEscolha(salao, false), "servicos");
    assert.deepEqual(itens.map((item) => item.rotulo), ["Serviços e agenda", "Equipe de profissionais"]);
    assert.deepEqual(itens.map((item) => item.emBreve), [false, false]);
    assert.ok(itensDoQueVaiUsar(capacidadesDaEscolha(pizzaria, false)).every((item) => !item.rotulo.includes("_")));
  });

  it("'Outro' exige descrição; a entrada leva tipo, descrição e extras", () => {
    assert.ok(erroDaDescricao(outro, "") !== null);
    assert.equal(erroDaDescricao(outro, "Loja de bicicletas"), null);
    assert.equal(erroDaDescricao(pizzaria, ""), null);
    assert.deepEqual(entradaDeCriacao({ nome: "B", nomeUsuario: "b", slug: "b-b" }, { tipo: outro, descricao: "Loja de bicicletas", hibrido: true }), {
      nome: "B",
      nomeUsuario: "b",
      slug: "b-b",
      tipoEmpresaId: ID_TIPO_EMPRESA["outro-comercio"],
      tipoDescricao: "Loja de bicicletas",
      capacidadesExtras: ["agenda"],
    });
    assert.deepEqual(entradaDeCriacao({ nome: "P", nomeUsuario: "p", slug: "p-p" }, { tipo: pizzaria, descricao: "x", hibrido: false }), { nome: "P", nomeUsuario: "p", slug: "p-p", tipoEmpresaId: ID_TIPO_EMPRESA.pizzaria });
  });
});

describe("criar empresa: como o cliente recebe o pedido", () => {
  it("só pergunta quando haverá pedidos; entrega vem marcada; nunca fica sem nenhuma", () => {
    assert.equal(perguntaModalidades(pizzaria, false), true);
    assert.equal(perguntaModalidades(salao, false), false);
    assert.equal(perguntaModalidades(salao, true), true);
    assert.deepEqual(alternarModalidade(["entrega"], "retirada"), ["entrega", "retirada"]);
    assert.deepEqual(alternarModalidade(["entrega", "retirada"], "entrega"), ["retirada"]);
    assert.deepEqual(alternarModalidade(["retirada"], "retirada"), ["retirada"]);
  });

  it("só retirada troca a entrega; a entrada leva as modalidades só quando diferem do padrão", () => {
    assert.deepEqual(capacidadesDaEscolha(pizzaria, false, ["retirada"]), ["catalogo", "pedidos", "opcoes_produto", "retirada"]);
    assert.deepEqual(itensDoQueVaiUsar(capacidadesDaEscolha(pizzaria, false, ["entrega", "retirada"])).map((item) => item.rotulo).slice(-2), ["Entrega", "Retirada no local"]);
    const dados = { nome: "P", nomeUsuario: "p", slug: "p-p" };
    assert.equal(entradaDeCriacao(dados, { tipo: pizzaria, descricao: "", hibrido: false, modalidades: ["entrega"] }).modalidades, undefined);
    assert.deepEqual(entradaDeCriacao(dados, { tipo: pizzaria, descricao: "", hibrido: false, modalidades: ["retirada"] }).modalidades, ["retirada"]);
    assert.equal(entradaDeCriacao(dados, { tipo: salao, descricao: "", hibrido: false, modalidades: ["retirada"] }).modalidades, undefined);
  });
});
