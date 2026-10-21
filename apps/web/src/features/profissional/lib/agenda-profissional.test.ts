import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { descreverBloqueio, rotuloAntecedencia, rotuloIntervalo } from "@jaa/contratos";
import { RASCUNHO_BLOQUEIO_VAZIO, entradaDoBloqueio, opcoesComAtual, opcoesFuso, resumoAgenda, rotuloJanela } from "./agenda-profissional";

describe("seletores da agenda", () => {
  it("o valor salvo fora da lista continua aparecendo, em ordem", () => {
    assert.deepEqual(opcoesComAtual([0, 30, 60], 45), [0, 30, 45, 60]);
    assert.deepEqual(opcoesComAtual([0, 30, 60], 30), [0, 30, 60]);
  });

  it("rótulos legíveis", () => {
    assert.deepEqual([0, 30, 60, 120, 1440, 2880].map(rotuloAntecedencia), ["Sem antecedência", "30 minutos", "1 hora", "2 horas", "1 dia", "2 dias"]);
    assert.deepEqual([0, 15, 60, 90].map(rotuloIntervalo), ["Sem intervalo", "15 minutos", "1 hora", "1 h 30 min"]);
    assert.deepEqual([1, 30].map(rotuloJanela), ["1 dia", "30 dias"]);
  });

  it("resumo da agenda numa linha", () => {
    assert.equal(resumoAgenda({ antecedenciaMinimaMinutos: 60, janelaMaximaDias: 30, intervaloMinutos: 0, bloqueios: [] }), "1 hora de antecedência · hoje e os próximos 30 dias · sem intervalo");
    assert.equal(resumoAgenda({ antecedenciaMinimaMinutos: 0, janelaMaximaDias: 7, intervaloMinutos: 15, bloqueios: [{ id: "x", dataInicio: "2027-01-01", dataFim: "2027-01-01", horaInicio: null, horaFim: null, motivo: null }] }), "sem antecedência · hoje e os próximos 7 dias · intervalo de 15 minutos · 1 bloqueio");
  });

  it("fusos do Brasil, mais o salvo se for outro", () => {
    assert.equal(opcoesFuso("America/Sao_Paulo")[0]?.rotulo, "Horário de Brasília");
    assert.equal(opcoesFuso("Europe/Lisbon").at(-1)?.fuso, "Europe/Lisbon");
  });
});

describe("formulário de bloqueio", () => {
  it("dia inteiro (um ou vários dias) e trecho de um dia", () => {
    assert.deepEqual(entradaDoBloqueio({ ...RASCUNHO_BLOQUEIO_VAZIO, dataInicio: "2027-01-10" }), { ok: true, entrada: { dataInicio: "2027-01-10" } });
    assert.deepEqual(entradaDoBloqueio({ ...RASCUNHO_BLOQUEIO_VAZIO, dataInicio: "2027-01-10", dataFim: "2027-01-20", motivo: "Férias" }), {
      ok: true,
      entrada: { dataInicio: "2027-01-10", dataFim: "2027-01-20", motivo: "Férias" },
    });
    // No horário, a data final e as horas do "dia inteiro" não se misturam.
    assert.deepEqual(entradaDoBloqueio({ ...RASCUNHO_BLOQUEIO_VAZIO, tipo: "horario", dataInicio: "2027-01-10", dataFim: "2027-01-12", horaInicio: "14:00", horaFim: "15:30" }), {
      ok: true,
      entrada: { dataInicio: "2027-01-10", horaInicio: "14:00", horaFim: "15:30" },
    });
  });

  it("recusa o que já se sabe estar errado", () => {
    assert.equal(entradaDoBloqueio(RASCUNHO_BLOQUEIO_VAZIO).ok, false);
    assert.equal(entradaDoBloqueio({ ...RASCUNHO_BLOQUEIO_VAZIO, tipo: "horario", dataInicio: "2027-01-10", horaInicio: "14:00" }).ok, false);
    assert.equal(entradaDoBloqueio({ ...RASCUNHO_BLOQUEIO_VAZIO, tipo: "horario", dataInicio: "2027-01-10", horaInicio: "15:00", horaFim: "14:00" }).ok, false);
    assert.equal(entradaDoBloqueio({ ...RASCUNHO_BLOQUEIO_VAZIO, dataInicio: "2027-01-10", dataFim: "2027-01-05" }).ok, false);
  });

  it("descrição curta do bloqueio", () => {
    assert.equal(descreverBloqueio({ dataInicio: "2026-10-19", dataFim: "2026-10-19", horaInicio: null, horaFim: null }), "seg, 19/10 · dia inteiro");
    assert.equal(descreverBloqueio({ dataInicio: "2026-10-20", dataFim: "2026-10-20", horaInicio: "14:00", horaFim: "15:30" }), "ter, 20/10 · 14:00–15:30");
    assert.equal(descreverBloqueio({ dataInicio: "2026-10-19", dataFim: "2026-10-23", horaInicio: null, horaFim: null }), "seg, 19/10 a sex, 23/10");
  });
});

describe("Regras de agendamento: grupos e Horários de início (15/30/60)", () => {
  const tela = readFileSync(new URL("../components/secao-agenda.tsx", import.meta.url), "utf8");
  const ordem = (texto: string) => tela.indexOf(texto);

  it("três grupos por intenção, na ordem: quando agendar, organização dos horários, cancelamento", () => {
    for (const titulo of ["Quando podem agendar", "Organização dos horários", "Cancelamento e reagendamento"]) assert.ok(ordem(`titulo="${titulo}"`) > 0, titulo);
    assert.ok(ordem('titulo="Quando podem agendar"') < ordem('titulo="Organização dos horários"'));
    assert.ok(ordem('titulo="Organização dos horários"') < ordem('titulo="Cancelamento e reagendamento"'));
    // Antecedência e janela no 1º grupo; início e intervalo no 2º; o prazo do cliente no 3º.
    assert.ok(ordem("Antecedência mínima") < ordem('titulo="Organização dos horários"'));
    assert.ok(ordem("Horários de início") < ordem("Intervalo entre atendimentos"));
    assert.ok(ordem("Intervalo entre atendimentos") < ordem('titulo="Cancelamento e reagendamento"'));
  });

  it("Horários de início é uma escolha direta das 3 opções (não um select), e só salva o passo", () => {
    assert.match(tela, /OPCOES_PASSO_HORARIOS_MINUTOS\.map/);
    assert.match(tela, /type="radio"[\s\S]{0,200}checked=\{agenda\.passoHorariosMinutos === minutos\}/);
    assert.match(tela, /salvarRegra\(\{ passoHorariosMinutos: minutos \}\)/, "não manda o intervalo junto");
    assert.doesNotMatch(tela, /id="agenda-passo-horarios"/);
    assert.doesNotMatch(tela, /granularidade/i);
  });

  it("textos curtos e verdadeiros: nada de 'seguindo o relógio'", () => {
    assert.match(tela, /Define de quanto em quanto tempo podem começar novos atendimentos, contando do início do seu expediente\./);
    assert.match(tela, /Tempo livre entre o fim de um atendimento e o início do próximo\./);
    assert.doesNotMatch(tela, /relógio/);
  });

  it("as outras regras continuam salvando o mesmo campo de antes", () => {
    for (const campo of ["antecedenciaMinimaMinutos", "janelaMaximaDias", "intervaloMinutos", "antecedenciaAlteracaoClienteMinutos"]) assert.match(tela, new RegExp(`salvarRegra\\(\\{ ${campo}: `), campo);
  });
});
