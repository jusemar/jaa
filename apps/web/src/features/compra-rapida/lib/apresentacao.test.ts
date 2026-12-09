import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DiaSemana, FuncionamentoPublico } from "@jaa/contratos";
import { apresentacaoDaSecao, escolhidoForaDoInicio, iconeDaCategoria, nomeSemQuebrarMedida, recolhimentoDaSecao } from "./apresentacao-categorias.ts";
import { horaCurta, semanaParaExibir, situacaoDoHorario } from "./horario-do-balcao.ts";

const estado = (parcial: Partial<FuncionamentoPublico["estado"]>): FuncionamentoPublico["estado"] => ({
  controlado: true,
  abertoAgora: true,
  fechaAs: null,
  proximaAbertura: null,
  reabreHoje: false,
  resumo: null,
  aviso: null,
  ...parcial,
});
const semana: FuncionamentoPublico["semana"] = [
  { diaSemana: 1, inicio: "18:00", fim: "22:30" },
  { diaSemana: 1, inicio: "11:00", fim: "14:00" },
  { diaSemana: 7, inicio: "08:00", fim: "24:00" },
];

describe("horário no cabeçalho do balcão", () => {
  it("hora curta como se fala", () => {
    assert.deepEqual(["14:00", "07:00", "14:30", "24:00"].map(horaCurta), ["14h", "7h", "14h30", "meia-noite"]);
  });

  it("aberto: diz até quando; 24 horas; sem controle só 'Aberto'", () => {
    assert.deepEqual(situacaoDoHorario({ estado: estado({ fechaAs: "14:00" }), semana }), { aberto: true, texto: "Aberto até 14h", temSemana: true });
    assert.equal(situacaoDoHorario({ estado: estado({ fechaAs: "24:00" }), semana }).texto, "Aberto até meia-noite");
    assert.equal(situacaoDoHorario({ estado: estado({}), semana }).texto, "Aberto 24 horas");
    assert.deepEqual(situacaoDoHorario({ estado: estado({ controlado: false }), semana: [] }), { aberto: true, texto: "Aberto", temSemana: false });
  });

  it("fechado: quando abre de novo (hoje, amanhã ou o dia)", () => {
    const fechado = (diasAFrente: number, diaSemana: DiaSemana) => situacaoDoHorario({ estado: estado({ abertoAgora: false, proximaAbertura: { diaSemana, hora: "11:00", diasAFrente } }), semana }).texto;
    assert.equal(fechado(0, 1), "Fechado · abre às 11h");
    assert.equal(fechado(1, 2), "Fechado · abre amanhã às 11h");
    assert.equal(fechado(3, 5), "Fechado · abre sexta-feira às 11h");
    assert.equal(situacaoDoHorario({ estado: estado({ abertoAgora: false }), semana }).texto, "Fechado");
  });

  it("a semana de segunda a domingo, períodos em ordem, dias sem período = fechado, hoje marcado", () => {
    const dias = semanaParaExibir(semana, 7);
    assert.equal(dias.length, 7);
    assert.deepEqual(dias[0], { dia: 1, nome: "Segunda-feira", faixas: ["11h – 14h", "18h – 22h30"], hoje: false });
    assert.deepEqual(dias[1]?.faixas, []);
    assert.deepEqual(dias[6], { dia: 7, nome: "Domingo", faixas: ["8h – meia-noite"], hoje: true });
  });
});

describe("apresentação das seções (dos dados, nunca do nome da empresa)", () => {
  it("ícone pelo nome da categoria, com acento e caixa indiferentes", () => {
    assert.deepEqual(
      ["Pratos", "Bebidas", "Pizzas doces", "Açaís", "Sorvetes", "Milk-shakes", "Lanches", "Sobremesas", "Promoções"].map(iconeDaCategoria),
      ["prato", "bebida", "pizza", "acai", "sorvete", "milkshake", "lanche", "doce", "padrao"],
    );
  });

  it("do dia vence; bebidas são compactas; o resto é a grade de sempre", () => {
    assert.equal(apresentacaoDaSecao({ nome: "Pratos", doDia: true }), "do-dia");
    assert.equal(apresentacaoDaSecao({ nome: "Bebidas", doDia: false }), "compacta");
    assert.equal(apresentacaoDaSecao({ nome: "Milk-shakes", doDia: false }), "grade");
    assert.equal(apresentacaoDaSecao({ nome: "Pizzas salgadas", doDia: false }), "grade");
  });
});

describe("nome do produto na vitrine", () => {
  it("número e unidade ficam juntos; o resto do nome não muda", () => {
    assert.equal(nomeSemQuebrarMedida("Água mineral 500 ml"), "Água mineral 500\u00a0ml");
    assert.equal(nomeSemQuebrarMedida("Refrigerante lata 350 ML"), "Refrigerante lata 350\u00a0ML");
    assert.equal(nomeSemQuebrarMedida("Açaí 1 l, com granola"), "Açaí 1\u00a0l, com granola");
    assert.equal(nomeSemQuebrarMedida("Pizza 8 lagos"), "Pizza 8 lagos");
    assert.equal(nomeSemQuebrarMedida("Feijoada"), "Feijoada");
  });
});

describe("categorias longas (Ver todos)", () => {
  it("recolhe só quando sobra mais de um produto escondido", () => {
    assert.equal(recolhimentoDaSecao(1), "nenhum");
    assert.equal(recolhimentoDaSecao(5), "nenhum");
    assert.equal(recolhimentoDaSecao(6), "so-celular");
    assert.equal(recolhimentoDaSecao(7), "so-celular");
    assert.equal(recolhimentoDaSecao(8), "sempre");
    assert.equal(recolhimentoDaSecao(30), "sempre");
  });

  it("abre sozinha quando um produto escondido já foi escolhido", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    assert.equal(escolhidoForaDoInicio(ids, { a: 2 }), false);
    assert.equal(escolhidoForaDoInicio(ids, { e: 1 }), true);
    assert.equal(escolhidoForaDoInicio(ids, {}), false);
  });
});
