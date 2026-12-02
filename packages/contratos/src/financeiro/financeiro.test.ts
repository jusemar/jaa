import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MOTIVO_PADRAO_AJUSTE, registrarAjusteEntradaSchema, solicitarCorrecaoEntradaSchema } from "./financeiro.ts";
import { divisaoDepoisDoAjuste, ehAjusteDeRemuneracao, limitesDaRemuneracao, pagavelDoVinculo, tituloDoAjusteNoExtrato } from "./regras.ts";
import { registrarAjusteDeRemuneracaoEntradaSchema } from "./financeiro.ts";

const base = { idCliente: "0190a3b4-1c2d-7e8f-9a0b-1c2d3e4f5a6b", valorCentavos: 1000, aFavorDe: "empresa" as const };

describe("motivo do ajuste", () => {
  it("opcional: ausente ou em branco vira o texto padrão", () => {
    assert.equal(registrarAjusteEntradaSchema.parse(base).motivo, MOTIVO_PADRAO_AJUSTE);
    assert.equal(registrarAjusteEntradaSchema.parse({ ...base, motivo: "   " }).motivo, MOTIVO_PADRAO_AJUSTE);
    const pedido = solicitarCorrecaoEntradaSchema.parse({ tipo: "ajuste", idCliente: base.idCliente, valorCentavos: 1000 });
    assert.equal(pedido.motivo, MOTIVO_PADRAO_AJUSTE);
  });
  it("informado: aparado; curto demais ou longo demais é recusado", () => {
    assert.equal(registrarAjusteEntradaSchema.parse({ ...base, motivo: "  Valor pago a mais  " }).motivo, "Valor pago a mais");
    assert.equal(registrarAjusteEntradaSchema.safeParse({ ...base, motivo: "ok" }).success, false);
    assert.equal(registrarAjusteEntradaSchema.safeParse({ ...base, motivo: "x".repeat(201) }).success, false);
  });
  it("até 100 caracteres, espaços contam; 101 é recusado; quebra de linha é recusada", () => {
    assert.equal(registrarAjusteEntradaSchema.parse({ ...base, motivo: "x".repeat(100) }).motivo, "x".repeat(100));
    assert.equal(registrarAjusteEntradaSchema.safeParse({ ...base, motivo: "x".repeat(101) }).success, false);
    assert.equal(registrarAjusteEntradaSchema.safeParse({ ...base, motivo: "Erro\nno valor" }).success, false);
    assert.equal(solicitarCorrecaoEntradaSchema.safeParse({ tipo: "ajuste", idCliente: base.idCliente, valorCentavos: 1000, motivo: "x".repeat(101) }).success, false);
  });
  it("valor zero, negativo ou fracionário é recusado; o lançamento é opcional (APK)", () => {
    for (const valorCentavos of [0, -100, 10.5]) assert.equal(registrarAjusteEntradaSchema.safeParse({ ...base, valorCentavos }).success, false);
    assert.equal(registrarAjusteEntradaSchema.safeParse({ ...base, originalId: base.idCliente }).success, false, "o ajuste solto não aponta lançamento");
    const remuneracao = { idCliente: base.idCliente, valorCentavos: 1000, sentido: "aumentar" };
    assert.equal(registrarAjusteDeRemuneracaoEntradaSchema.parse(remuneracao).motivo, MOTIVO_PADRAO_AJUSTE);
    for (const valorCentavos of [0, -1, 0.5]) assert.equal(registrarAjusteDeRemuneracaoEntradaSchema.safeParse({ ...remuneracao, valorCentavos }).success, false);
    assert.equal(registrarAjusteDeRemuneracaoEntradaSchema.safeParse({ ...remuneracao, motivo: "x".repeat(101) }).success, false);
    assert.equal(registrarAjusteDeRemuneracaoEntradaSchema.safeParse({ ...remuneracao, sentido: "dobrar" }).success, false);
  });
  it("o estorno continua exigindo motivo", () => {
    assert.equal(solicitarCorrecaoEntradaSchema.safeParse({ tipo: "estorno", idCliente: base.idCliente, originalId: base.idCliente }).success, false);
  });
});

describe("ajuste de remuneração (pagamento ou devolução por fora)", () => {
  // Corte de R$ 40 recebido pela empresa: R$ 16 de comissão (40%), R$ 24 da Cláudia, já pagos.
  const corte = { cobradoCentavos: 4000, remuneracaoCentavos: 2400, pagoAoProfissionalCentavos: 2400 };
  it("cenário aprovado: a empresa pagou mais R$ 10 → remuneração 34, comissão 6", () => {
    assert.deepEqual(divisaoDepoisDoAjuste(corte, "aumentar", 1000), { remuneracaoCentavos: 3400, comissaoCentavos: 600 });
    assert.deepEqual(divisaoDepoisDoAjuste(corte, "reduzir", 400), { remuneracaoCentavos: 2000, comissaoCentavos: 2000 });
  });
  it("limites: aumentar até a comissão; reduzir até a remuneração e até o que já foi recebido", () => {
    assert.deepEqual(limitesDaRemuneracao(corte), { aumentarCentavos: 1600, reduzirCentavos: 2400 });
    assert.deepEqual(limitesDaRemuneracao({ ...corte, pagoAoProfissionalCentavos: 1400 }), { aumentarCentavos: 1600, reduzirCentavos: 1400 });
    // Ajustes anteriores somam: depois de +10, só cabem mais 6.
    assert.deepEqual(limitesDaRemuneracao({ cobradoCentavos: 4000, remuneracaoCentavos: 3400, pagoAoProfissionalCentavos: 3400 }), { aumentarCentavos: 600, reduzirCentavos: 3400 });
    assert.deepEqual(limitesDaRemuneracao({ cobradoCentavos: 4000, remuneracaoCentavos: 4000, pagoAoProfissionalCentavos: 0 }), { aumentarCentavos: 0, reduzirCentavos: 0 });
  });
  it("título como um pagamento, de cada lado; a correção antiga tem outro nome", () => {
    const ajuste = { tipo: "ajuste", originalTipo: "atendimento" as const, pagador: "empresa" as const, efeitoParaMimCentavos: 0, valorCentavos: 1000 };
    assert.equal(ehAjusteDeRemuneracao(ajuste), true);
    assert.equal(tituloDoAjusteNoExtrato({ ...ajuste, outraParteNome: "Cláudia" }, "empresa"), "Ajuste de pagamento a Cláudia");
    assert.equal(tituloDoAjusteNoExtrato({ ...ajuste, outraParteNome: "Barbearia Top" }, "profissional"), "Ajuste de pagamento de Barbearia Top");
    const estornoAntigo = { tipo: "estorno", originalTipo: "acerto" as const, pagador: "empresa" as const, efeitoParaMimCentavos: -1000, valorCentavos: 1000, outraParteNome: "Cláudia" };
    assert.equal(ehAjusteDeRemuneracao(estornoAntigo), false);
    assert.equal(tituloDoAjusteNoExtrato(estornoAntigo, "empresa"), "Correção do pagamento a Cláudia");
  });
});

describe("o que dá para pagar (nunca vem de ajuste)", () => {
  const at = (efeitoCentavos: number) => ({ tipo: "atendimento" as const, efeitoCentavos });
  const pg = (efeitoCentavos: number) => ({ tipo: "acerto" as const, efeitoCentavos });
  const aj = (efeitoCentavos: number) => ({ tipo: "ajuste" as const, efeitoCentavos });
  it("devia 24, pagou 24, corrigiu o pagamento em 10: saldo 10, nada a pagar", () => {
    assert.deepEqual(pagavelDoVinculo([at(2400), pg(-2400), aj(1000)]), { saldoCentavos: 1000, pagavelCentavos: 0 });
  });
  it("atendimento por pagar aparece inteiro; parcial, só o resto", () => {
    assert.deepEqual(pagavelDoVinculo([at(2400)]), { saldoCentavos: 2400, pagavelCentavos: 2400 });
    assert.deepEqual(pagavelDoVinculo([at(2400), pg(-1000)]), { saldoCentavos: 1400, pagavelCentavos: 1400 });
  });
  it("pagamento antigo que cobriu um ajuste não desvia os atendimentos seguintes", () => {
    assert.deepEqual(pagavelDoVinculo([aj(500), at(2400), pg(-2900), at(2400)]), { saldoCentavos: 2400, pagavelCentavos: 2400 });
  });
  it("ajuste que reduz a dívida limita o que dá para pagar; nunca o sentido contrário", () => {
    assert.deepEqual(pagavelDoVinculo([at(2400), aj(-400)]), { saldoCentavos: 2000, pagavelCentavos: 2000 });
    assert.deepEqual(pagavelDoVinculo([at(2400), aj(-3000)]), { saldoCentavos: -600, pagavelCentavos: 0 });
  });
  it("profissional que recebeu do cliente deve a comissão (saldo negativo)", () => {
    assert.deepEqual(pagavelDoVinculo([at(-2000), pg(500)]), { saldoCentavos: -1500, pagavelCentavos: -1500 });
  });
});
