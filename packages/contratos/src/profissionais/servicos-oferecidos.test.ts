import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chavePalavraChave, palavrasChaveEntradaSchema } from "./palavras-chave.ts";
import { criarServicoOferecidoEntradaSchema, duracaoParaCampo, editarServicoOferecidoEntradaSchema, formatarDuracaoMinutos, limitesDaDuracao, minutosDaDuracao } from "./servicos-oferecidos.ts";

describe("serviço oferecido", () => {
  it("normaliza o nome, aceita só centavos inteiros > 0 e duração de 5 min a 12 h", () => {
    assert.deepEqual(criarServicoOferecidoEntradaSchema.parse({ nome: " Corte   + Barba ", precoCentavos: 5500, duracaoMinutos: 90 }), {
      nome: "Corte + Barba",
      descricao: null,
      precoCentavos: 5500,
      duracaoMinutos: 90,
    });
    for (const invalido of [{ precoCentavos: 0 }, { precoCentavos: 10.5 }, { duracaoMinutos: 4 }, { duracaoMinutos: 721 }, { nome: "  " }]) {
      assert.equal(criarServicoOferecidoEntradaSchema.safeParse({ nome: "Corte", precoCentavos: 4000, duracaoMinutos: 60, ...invalido }).success, false, JSON.stringify(invalido));
    }
  });

  it("edição sem nenhum campo é recusada", () => {
    assert.equal(editarServicoOferecidoEntradaSchema.safeParse({}).success, false);
    assert.equal(editarServicoOferecidoEntradaSchema.safeParse({ ativo: false }).success, true);
  });

  it("duração por extenso", () => {
    assert.deepEqual([5, 60, 90, 720].map(formatarDuracaoMinutos), ["5 min", "1 h", "1 h 30 min", "12 h"]);
  });

  it("quantidade + unidade → minutos do domínio (a unidade canônica continua sendo minuto)", () => {
    assert.deepEqual(
      [minutosDaDuracao(40, "minutos"), minutosDaDuracao(60, "minutos"), minutosDaDuracao(90, "minutos"), minutosDaDuracao(1, "horas"), minutosDaDuracao(2, "horas"), minutosDaDuracao(6, "horas")],
      [40, 60, 90, 60, 120, 360],
    );
  });

  it("duração guardada → campo: hora cheia em horas, o resto em minutos; ida e volta sem perda", () => {
    assert.deepEqual(duracaoParaCampo(40), { quantidade: 40, unidade: "minutos" });
    assert.deepEqual(duracaoParaCampo(60), { quantidade: 1, unidade: "horas" });
    assert.deepEqual(duracaoParaCampo(90), { quantidade: 90, unidade: "minutos" });
    assert.deepEqual(duracaoParaCampo(120), { quantidade: 2, unidade: "horas" });
    assert.deepEqual(duracaoParaCampo(360), { quantidade: 6, unidade: "horas" });
    assert.deepEqual(duracaoParaCampo(720), { quantidade: 12, unidade: "horas" });
    for (let minutos = 5; minutos <= 720; minutos += 1) {
      const { quantidade, unidade } = duracaoParaCampo(minutos);
      assert.equal(minutosDaDuracao(quantidade, unidade), minutos);
    }
  });

  it("limites em cada unidade são os do contrato (5 a 720 min = até 12 h)", () => {
    assert.deepEqual(limitesDaDuracao("minutos"), { minimo: 5, maximo: 720 });
    assert.deepEqual(limitesDaDuracao("horas"), { minimo: 1, maximo: 12 });
  });
});

describe("palavras-chave", () => {
  it("a chave ignora maiúsculas, acentos, espaços e pontuação", () => {
    assert.equal(chavePalavraChave("Padrão Cemig"), chavePalavraChave("PADRAO-cemig"));
    assert.equal(chavePalavraChave("curto-circuito"), "curtocircuito");
  });

  it("até 10, sem repetição, cada uma com espaços normalizados", () => {
    assert.deepEqual(palavrasChaveEntradaSchema.parse({ palavras: ["  ventilador   de teto "] }), { palavras: ["ventilador de teto"] });
    assert.equal(palavrasChaveEntradaSchema.safeParse({ palavras: ["Tomada", "tomada"] }).success, false);
    assert.equal(palavrasChaveEntradaSchema.safeParse({ palavras: Array.from({ length: 11 }, (_, i) => `termo ${i}`) }).success, false);
    assert.equal(palavrasChaveEntradaSchema.safeParse({ palavras: ["!!"] }).success, false);
  });
});
