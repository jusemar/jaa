import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Agendamento } from "@jaa/contratos";
import { arrumarDia, linhaServico, mesVizinho, textoBloqueio, tituloDoDia } from "./apresentacao-agenda";

const agendamento = (hora: string, nome: string) => ({ hora, servico: { nome, precoCentavos: 2000, duracaoMinutos: 30 } }) as unknown as Agendamento;
const bloqueio = (horaInicio: string | null, horaFim: string | null, motivo: string | null) => ({ id: horaInicio ?? "dia", dataInicio: "2026-10-16", dataFim: "2026-10-16", horaInicio, horaFim, motivo });

describe("área Agenda: apresentação", () => {
  it("título do dia relativo a hoje", () => {
    assert.equal(tituloDoDia("2026-10-16", "2026-10-16"), "Hoje — 16 de outubro");
    assert.equal(tituloDoDia("2026-10-17", "2026-10-16"), "Amanhã — 17 de outubro");
    assert.equal(tituloDoDia("2026-10-15", "2026-10-16"), "Ontem — 15 de outubro");
    assert.equal(tituloDoDia("2026-10-23", "2026-10-16"), "sexta, 23 de outubro");
  });

  it("dia em ordem: agendamentos e bloqueios de horário juntos; dia inteiro à parte", () => {
    const dia = arrumarDia({
      agendamentos: [agendamento("10:15", "Barba"), agendamento("09:00", "Corte")],
      bloqueios: [bloqueio("14:00", "16:00", "Compromisso"), bloqueio(null, null, "Férias")],
    });
    assert.deepEqual(dia.diaInteiro.map((item) => item.motivo), ["Férias"]);
    assert.deepEqual(
      dia.itens.map((item) => (item.tipo === "agendamento" ? item.agendamento.hora : `bloqueio ${item.bloqueio.horaInicio}`)),
      ["09:00", "10:15", "bloqueio 14:00"],
    );
  });

  it("textos de bloqueio e do serviço", () => {
    assert.equal(textoBloqueio(bloqueio("14:00", "16:00", "Compromisso")), "Bloqueado — Compromisso");
    assert.equal(textoBloqueio(bloqueio(null, null, null)), "Dia bloqueado");
    assert.equal(linhaServico(agendamento("09:00", "Barba"), (c) => `R$ ${c / 100}`), "Barba · 30\u00a0min · R$\u00a020");
  });

  it("mês vizinho vira o ano", () => {
    assert.equal(mesVizinho("2026-12", 1), "2027-01");
    assert.equal(mesVizinho("2026-01", -1), "2025-12");
    assert.equal(mesVizinho("2026-10", 1), "2026-11");
  });
});
