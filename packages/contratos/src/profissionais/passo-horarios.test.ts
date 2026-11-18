import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CONFIGURACAO_AGENDA_PADRAO, OPCOES_PASSO_HORARIOS_MINUTOS, configuracaoAgendaEntradaSchema, rotuloPassoHorarios } from "./agenda.ts";
import { PASSO_HORARIOS_AGENDA_MINUTOS } from "./disponibilidade.ts";

describe("passo dos horários de início", () => {
  it("padrão 15 = o passo de sempre; opções 15, 30 e 60", () => {
    assert.equal(CONFIGURACAO_AGENDA_PADRAO.passoHorariosMinutos, 15);
    assert.equal(CONFIGURACAO_AGENDA_PADRAO.passoHorariosMinutos, PASSO_HORARIOS_AGENDA_MINUTOS);
    assert.deepEqual([...OPCOES_PASSO_HORARIOS_MINUTOS], [15, 30, 60]);
  });

  it("aceita só 15, 30 e 60 (nem string, nem outro número)", () => {
    for (const valor of [15, 30, 60]) assert.equal(configuracaoAgendaEntradaSchema.safeParse({ passoHorariosMinutos: valor }).success, true, String(valor));
    for (const valor of [0, 5, 20, 45, 90, 15.5, "30", null]) {
      const lido = configuracaoAgendaEntradaSchema.safeParse({ passoHorariosMinutos: valor });
      assert.equal(lido.success, false, String(valor));
    }
    assert.equal(configuracaoAgendaEntradaSchema.safeParse({ passoHorariosMinutos: 20 }).error?.issues[0]?.message, "Escolha horários a cada 15 min, 30 min ou 1 h.");
  });

  it("é independente do intervalo entre atendimentos", () => {
    assert.deepEqual(configuracaoAgendaEntradaSchema.parse({ passoHorariosMinutos: 30, intervaloMinutos: 20 }), { passoHorariosMinutos: 30, intervaloMinutos: 20 });
  });

  it("rótulos para gente comum (sem 'granularidade')", () => {
    assert.deepEqual(OPCOES_PASSO_HORARIOS_MINUTOS.map(rotuloPassoHorarios), ["A cada 15 min", "A cada 30 min", "A cada 1 h"]);
  });
});
