import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LancamentoFinanceiro } from "@jaa/contratos";
import { condicoesDoRascunhoFinanceiro, dataCurta, frasesDasCondicoes, opcoesDePeriodo, percentualParaPontosBase, pontosBaseParaCampo, rascunhoFinanceiroDe, regraDoRascunho, textoDaRegra, textoDoEfeito, textoDoPedido, tituloDoLancamento, valorDigitado } from "./financeiro";

describe("percentual sem número fracionário", () => {
  it("texto vira pontos-base exatos", () => {
    assert.equal(percentualParaPontosBase("20"), 2000);
    assert.equal(percentualParaPontosBase("12,5"), 1250);
    assert.equal(percentualParaPontosBase("0,07"), 7);
    assert.equal(percentualParaPontosBase("33.33"), 3333);
    assert.equal(percentualParaPontosBase("100"), 10000);
  });
  it("recusa o que não é percentual", () => {
    for (const texto of ["", "abc", "101", "1,234", "-5"]) assert.equal(percentualParaPontosBase(texto), null);
  });
  it("e volta para o campo", () => {
    assert.equal(pontosBaseParaCampo(2000), "20");
    assert.equal(pontosBaseParaCampo(1250), "12,5");
    assert.equal(pontosBaseParaCampo(7), "0,07");
  });
});

describe("rascunho", () => {
  it("sem condições começa sem combinar; com elas, carrega o que vale", () => {
    assert.equal(rascunhoFinanceiroDe(null).combinar, false);
    const condicoes = { comissao: { tipo: "percentual", percentualBp: 1500 }, recebedor: "profissional", desconto: { quem: "empresa", limitePercentualBp: 1000 }, periodicidade: "semanal" } as const;
    const rascunho = rascunhoFinanceiroDe(condicoes);
    assert.equal(rascunho.combinar, true);
    assert.deepEqual(condicoesDoRascunhoFinanceiro(rascunho), { ok: true, condicoes });
  });
  it("erros em linguagem de quem usa", () => {
    assert.equal(regraDoRascunho({ tipo: "percentual", percentual: "", fixo: "" }).ok, false);
    assert.equal(regraDoRascunho({ tipo: "fixo", percentual: "", fixo: "0" }).ok, false);
    assert.deepEqual(regraDoRascunho({ tipo: "fixo", percentual: "", fixo: "30,00" }), { ok: true, regra: { tipo: "fixo", valorCentavos: 3000 } });
    assert.equal(condicoesDoRascunhoFinanceiro({ ...rascunhoFinanceiroDe(null), descontoLimite: "abc" }).ok, false);
  });
  it("frases com exceções", () => {
    const frases = frasesDasCondicoes({ comissao: { tipo: "percentual", percentualBp: 2000 }, recebedor: "empresa", desconto: { quem: "ambos", limitePercentualBp: 1000 }, periodicidade: "mensal" }, [
      { nome: "Barba", comissao: { tipo: "percentual", percentualBp: 1500 } },
      { nome: "Corte", comissao: null },
    ]);
    assert.ok(frases.includes("Comissão da empresa: 20%"));
    assert.ok(frases.includes("Barba: 15%"));
    assert.ok(!frases.some((frase) => frase.startsWith("Corte")));
    assert.ok(frases.includes("A empresa recebe do cliente"));
    assert.equal(textoDaRegra({ tipo: "sem_comissao" }), "Sem comissão");
  });
});

describe("período e lançamentos", () => {
  it("opções de período: mês sempre; a referência combinada quando há", () => {
    const so = opcoesDePeriodo("2026-10-20", ["mensal"]);
    assert.deepEqual(so.map((opcao) => opcao.id), ["mes", "anterior"]);
    assert.deepEqual([so[1]?.de, so[1]?.ate], ["2026-09-01", "2026-09-30"]);
    const comSemana = opcoesDePeriodo("2026-10-20", ["semanal", "semanal"]);
    assert.equal(comSemana[0]?.id, "semanal");
    assert.equal(comSemana.length, 3);
    assert.equal(dataCurta("2026-10-20"), "20/10/2026");
  });
  it("a receber, a pagar e acerto sem linguagem contábil", () => {
    assert.deepEqual(textoDoEfeito({ tipo: "atendimento", efeitoParaMimCentavos: 8000 }), { texto: "A receber R$ 80,00", tom: "receber" });
    assert.deepEqual(textoDoEfeito({ tipo: "atendimento", efeitoParaMimCentavos: -2000 }), { texto: "A pagar R$ 20,00", tom: "pagar" });
    assert.equal(textoDoEfeito({ tipo: "atendimento", efeitoParaMimCentavos: 0 }).tom, "neutro");
    assert.equal(textoDoEfeito({ tipo: "acerto", efeitoParaMimCentavos: 5000 }).texto, "Você pagou R$ 50,00");
    assert.equal(textoDoEfeito({ tipo: "acerto", efeitoParaMimCentavos: -5000 }).texto, "Você recebeu R$ 50,00");
  });
  it("pedido de correção, de cada lado", () => {
    const pedido = { tipo: "ajuste", valorCentavos: 500, outraParteNome: "João" } as const;
    assert.equal(textoDoPedido({ ...pedido, podeResponder: true }), "João pediu um ajuste de R$ 5,00 na conta entre vocês. Só vale com o seu aceite.");
    assert.equal(textoDoPedido({ ...pedido, podeResponder: false }), "Você pediu um ajuste de R$ 5,00. Aguardando João responder.");
  });
  it("títulos", () => {
    const base = { tipo: "acerto", pagador: "empresa", autor: "empresa", atendimento: null } as unknown as LancamentoFinanceiro;
    assert.equal(tituloDoLancamento(base), "Acerto pago pela empresa");
    assert.equal(tituloDoLancamento({ ...base, tipo: "estorno", autor: "profissional" }), "Estorno registrado pelo profissional");
  });
  it("valor digitado", () => {
    assert.equal(valorDigitado("800,00"), 80000);
    assert.equal(valorDigitado("0"), null);
    assert.equal(valorDigitado("x"), null);
  });
});
