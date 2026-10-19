import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { ServicoOferecido } from "@jaa/contratos";
import {
  RASCUNHO_SERVICO_VAZIO,
  adicionarPalavra,
  interpretarRascunhoServico,
  minutosDoRascunho,
  moverServico,
  precoArrumado,
  precoEDuracao,
  rascunhoAlterado,
  rascunhoDoServico,
  resumoDuracaoDigitada,
  resumoServicosOferecidos,
  type RascunhoServico,
} from "./oferta-profissional";

const servico = (nome: string, ativo = true, duracaoMinutos = 60): ServicoOferecido => ({ id: `id-${nome}`, nome, descricao: null, precoCentavos: 4000, duracaoMinutos, ativo });
const duracao = (texto: string, unidadeDuracao: RascunhoServico["unidadeDuracao"]): RascunhoServico => ({ nome: "Corte", preco: "40", duracao: texto, unidadeDuracao, descricao: "" });

describe("formulário do serviço oferecido", () => {
  it("texto digitado vira centavos inteiros e minutos; nome com espaços normalizados; descrição vazia = null", () => {
    assert.deepEqual(interpretarRascunhoServico({ nome: "  Corte   + Barba ", preco: "55,00", duracao: "90", unidadeDuracao: "minutos", descricao: "  " }), {
      ok: true,
      entrada: { nome: "Corte + Barba", descricao: null, precoCentavos: 5500, duracaoMinutos: 90 },
    });
    assert.equal(interpretarRascunhoServico({ ...RASCUNHO_SERVICO_VAZIO, nome: "Barba", preco: "R$ 1.234,5", duracao: "30" }).ok, true);
  });

  it("aponta o erro de CADA campo, ao mesmo tempo", () => {
    const lido = interpretarRascunhoServico({ nome: " ", preco: "0", duracao: "3", unidadeDuracao: "minutos", descricao: "" });
    assert.equal(lido.ok, false);
    assert.deepEqual(Object.keys(lido.ok ? {} : lido.erros).sort(), ["duracao", "nome", "preco"]);
    for (const [texto, unidade] of [["", "minutos"], ["721", "minutos"], ["4", "minutos"], ["1,5", "minutos"], ["abc", "minutos"], ["0", "horas"], ["13", "horas"], ["1,5", "horas"], ["1.5", "horas"], ["-2", "horas"]] as const) {
      const resultado = interpretarRascunhoServico(duracao(texto, unidade));
      assert.equal(resultado.ok ? null : Boolean(resultado.erros.duracao), true, `${texto} ${unidade}`);
    }
  });

  it("rascunho de um serviço salvo volta como estava; só muda quando algo foi alterado", () => {
    const corte = servico("Corte");
    const rascunho = rascunhoDoServico(corte);
    assert.deepEqual(rascunho, { nome: "Corte", preco: "40,00", duracao: "1", unidadeDuracao: "horas", descricao: "" });
    assert.equal(rascunhoAlterado(rascunho, corte), false);
    assert.equal(rascunhoAlterado({ ...rascunho, preco: "45,00" }, corte), true);
    assert.equal(rascunhoAlterado(RASCUNHO_SERVICO_VAZIO, null), false);
    assert.equal(rascunhoAlterado({ ...RASCUNHO_SERVICO_VAZIO, nome: "B" }, null), true);
  });
});

describe("duração em minutos ou horas (o domínio continua em minutos)", () => {
  it("40, 60 e 90 minutos; 1, 2 e 6 horas → minutos enviados à API", () => {
    const casos = [["40", "minutos", 40], ["60", "minutos", 60], ["90", "minutos", 90], ["1", "horas", 60], ["2", "horas", 120], ["6", "horas", 360], ["12", "horas", 720], ["5", "minutos", 5]] as const;
    for (const [texto, unidade, minutos] of casos) {
      const lido = interpretarRascunhoServico(duracao(texto, unidade));
      assert.equal(lido.ok ? lido.entrada.duracaoMinutos : null, minutos, `${texto} ${unidade}`);
    }
  });

  it("serviço salvo aparece de forma humana: 360 min → 6 horas, 40 → 40 minutos, 90 → 90 minutos", () => {
    const campos = (minutos: number) => {
      const { duracao: texto, unidadeDuracao } = rascunhoDoServico(servico("X", true, minutos));
      return `${texto} ${unidadeDuracao}`;
    };
    assert.deepEqual([40, 60, 90, 120, 360].map(campos), ["40 minutos", "1 horas", "90 minutos", "2 horas", "6 horas"]);
  });

  it("editar sem mexer na duração não muda nada; trocar só a unidade de um valor equivalente também não", () => {
    const limpeza = servico("Limpeza externa predial", true, 360);
    const aberto = rascunhoDoServico(limpeza);
    assert.equal(rascunhoAlterado(aberto, limpeza), false);
    assert.equal(rascunhoAlterado({ ...aberto, duracao: "360", unidadeDuracao: "minutos" }, limpeza), false);
    assert.equal(rascunhoAlterado({ ...aberto, duracao: "5" }, limpeza), true);
    assert.equal(rascunhoAlterado({ ...aberto, unidadeDuracao: "minutos" }, limpeza), true, "6 minutos ≠ 6 horas");
    const salvo = interpretarRascunhoServico(aberto);
    assert.equal(salvo.ok ? salvo.entrada.duracaoMinutos : null, 360, "salvar de novo não altera a duração");
  });

  it("confirmação em horas só quando os minutos passam de uma hora", () => {
    assert.equal(resumoDuracaoDigitada(duracao("90", "minutos")), "= 1 h 30 min");
    assert.equal(resumoDuracaoDigitada(duracao("40", "minutos")), null);
    assert.equal(resumoDuracaoDigitada(duracao("6", "horas")), null);
    assert.equal(resumoDuracaoDigitada(duracao("999", "minutos")), null);
    assert.equal(minutosDoRascunho(duracao(" 6 ", "horas")), 360);
  });
});

describe("preço", () => {
  it("ao sair do campo, o que já se entende vira a escrita padrão; o resto fica como a pessoa escreveu", () => {
    assert.deepEqual(["40", "40,5", "1234,56", "R$ 39,90", "1.234,5"].map(precoArrumado), ["40,00", "40,50", "1234,56", "39,90", "1234,50"]);
    assert.deepEqual(["", "abc", "0", "40,555"].map(precoArrumado), ["", "abc", "0", "40,555"]);
  });
});

describe("apresentação dos serviços oferecidos", () => {
  it("preço e duração legíveis", () => {
    assert.equal(precoEDuracao({ precoCentavos: 4000, duracaoMinutos: 60 }), "R$ 40,00 · 1 h");
    assert.equal(precoEDuracao({ precoCentavos: 5500, duracaoMinutos: 90 }), "R$ 55,00 · 1 h 30 min");
    assert.equal(precoEDuracao({ precoCentavos: 2000, duracaoMinutos: 30 }), "R$ 20,00 · 30 min");
  });

  it("o resumo do cartão mostra só os ATIVOS, com +N", () => {
    assert.equal(resumoServicosOferecidos([]), null);
    assert.equal(resumoServicosOferecidos([servico("Corte"), servico("Barba", false)]), "Corte");
    assert.equal(resumoServicosOferecidos(["A", "B", "C", "D", "E"].map((nome) => servico(nome))), "A · B · C · +2");
  });

  it("mover troca com o vizinho e não passa das pontas", () => {
    assert.deepEqual(moverServico(["a", "b", "c"], 0, 1), ["b", "a", "c"]);
    assert.deepEqual(moverServico(["a", "b", "c"], 2, -1), ["a", "c", "b"]);
    assert.equal(moverServico(["a", "b"], 0, -1), null);
    assert.equal(moverServico(["a", "b"], 1, 1), null);
  });
});

describe("palavras-chave", () => {
  it("acrescenta normalizando espaços", () => {
    assert.deepEqual(adicionarPalavra(["chuveiro"], "  ventilador   de teto "), { ok: true, palavras: ["chuveiro", "ventilador de teto"] });
  });

  it("repetida sem diferenciar maiúsculas, acentos, espaços ou pontuação é recusada", () => {
    for (const [lista, nova] of [
      [["Tomada"], "tomada"],
      [["padrão Cemig"], "PADRAO CEMIG"],
      [["curto-circuito"], "curto circuito"],
    ] as const) {
      assert.equal(adicionarPalavra(lista, nova).ok, false, nova);
    }
  });

  it("recusa curta demais, longa demais, sem letras e acima de 10", () => {
    for (const nova of ["a", "x".repeat(41), "!!!", "   "]) assert.equal(adicionarPalavra([], nova).ok, false, nova);
    const dez = Array.from({ length: 10 }, (_, indice) => `termo ${indice}`);
    assert.deepEqual(adicionarPalavra(dez, "outro"), { ok: false, erro: "No máximo 10 palavras." });
  });
});

describe("formulário na tela", () => {
  const tela = readFileSync(new URL("../components/servicos-oferecidos.tsx", import.meta.url), "utf8");

  it("duração é quantidade + unidade (Minutos/Horas), nunca mais 'Duração (min)'", () => {
    assert.ok(!tela.includes("Duração (min)"));
    assert.ok(tela.includes('rotulo="Duração"') || tela.includes(">Duração<"));
    assert.ok(tela.includes("Minutos") && tela.includes("Horas"));
    assert.ok(tela.includes("unidadeDuracao: UNIDADES_DURACAO.find"));
  });

  it("preço arrumado ao sair do campo; sem placeholder que pareça valor já preenchido", () => {
    assert.ok(tela.includes("precoArrumado(rascunho.preco)"));
    assert.ok(tela.includes('placeholder="Ex.: 40,00"'));
    assert.ok(!tela.includes('placeholder="60"'));
  });
});
