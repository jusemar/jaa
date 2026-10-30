import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { consultaAgendaEquipeSchema } from "./agenda-equipe.ts";
import { acoesDoVinculo, convidarProfissionalEntradaSchema, modelosQueOLadoPropoe, origemPermitidaNoModelo, podeProporModelo, proporCondicoesEntradaSchema } from "./vinculo-profissional.ts";

const servico = { servicoId: "00000000-0000-7000-8000-000000000001", precoCentavos: 4500, duracaoMinutos: 40 };

describe("vínculo profissional ↔ empresa: regras do contrato", () => {
  it("modelo: cada lado propõe no seu e no negociado; serviços conforme o modelo", () => {
    assert.deepEqual(modelosQueOLadoPropoe("empresa"), ["empresa", "negociado"]);
    assert.deepEqual(modelosQueOLadoPropoe("profissional"), ["profissional", "negociado"]);
    assert.equal(podeProporModelo("profissional", "empresa"), false);
    assert.equal(origemPermitidaNoModelo("empresa", "profissional"), false);
    assert.equal(origemPermitidaNoModelo("negociado", "profissional"), true);
  });

  it("ações: aceitar/recusar só a proposta do OUTRO lado; retirar só a própria; finalizado não tem ação", () => {
    assert.deepEqual(acoesDoVinculo("em_negociacao", { autor: "empresa" }, "profissional"), ["propor", "aceitar", "recusar", "encerrar"]);
    assert.deepEqual(acoesDoVinculo("em_negociacao", { autor: "empresa" }, "empresa"), ["propor", "retirar", "encerrar"]);
    assert.deepEqual(acoesDoVinculo("ativo", null, "empresa"), ["propor", "encerrar"]);
    for (const status of ["recusado", "cancelado", "encerrado"] as const) assert.deepEqual(acoesDoVinculo(status, null, "empresa"), []);
  });

  it("entradas estritas: serviço repetido, grade sobreposta, campo extra e sem serviço são recusados", () => {
    const base = { nomeUsuario: "ana_barbeira", modelo: "empresa", servicos: [servico], periodos: [{ diaSemana: 2, inicio: "09:00", fim: "17:00" }] };
    assert.ok(convidarProfissionalEntradaSchema.safeParse(base).success);
    assert.equal(convidarProfissionalEntradaSchema.safeParse({ ...base, servicos: [servico, servico] }).success, false);
    assert.equal(convidarProfissionalEntradaSchema.safeParse({ ...base, servicos: [] }).success, false);
    assert.equal(convidarProfissionalEntradaSchema.safeParse({ ...base, empresaId: servico.servicoId }).success, false);
    const sobreposta = [
      { diaSemana: 2, inicio: "09:00", fim: "12:00" },
      { diaSemana: 2, inicio: "11:00", fim: "13:00" },
    ];
    assert.equal(proporCondicoesEntradaSchema.safeParse({ emRespostaA: null, modelo: "negociado", servicos: [servico], periodos: sobreposta }).success, false);
    assert.equal(proporCondicoesEntradaSchema.safeParse({ emRespostaA: null, modelo: "negociado", servicos: [{ ...servico, precoCentavos: 45.5 }], periodos: [] }).success, false, "centavos inteiros");
  });

  it("agenda da equipe: dia ou semana", () => {
    assert.ok(consultaAgendaEquipeSchema.safeParse({ de: "2026-11-03", dias: "7" }).success);
    assert.equal(consultaAgendaEquipeSchema.safeParse({ de: "2026-11-03", dias: "3" }).success, false);
  });
});
