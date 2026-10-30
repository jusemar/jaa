import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classificarEncaixe } from "./encaixe.js";

const as = (hora: string) => new Date(`2026-11-03T${hora}:00-03:00`);
const base = { intervaloMinutos: 0, bloqueios: [], agora: as("08:00") };

describe("cabe o encaixe?", () => {
  it("seguro: livre 14:20–15:00, serviço de 20 min", () => {
    const analise = classificarEncaixe({ ...base, inicio: as("14:20"), duracaoMinutos: 20, ocupados: [{ inicio: as("15:00"), fim: as("15:30") }] });
    assert.deepEqual([analise.situacao, analise.minutosLivres], ["seguro", 40]);
  });
  it("risco: não termina antes do próximo; e conta o intervalo", () => {
    assert.equal(classificarEncaixe({ ...base, inicio: as("14:50"), duracaoMinutos: 20, ocupados: [{ inicio: as("15:00"), fim: as("15:30") }] }).situacao, "risco");
    assert.equal(classificarEncaixe({ ...base, intervaloMinutos: 15, inicio: as("14:30"), duracaoMinutos: 20, ocupados: [{ inicio: as("15:00"), fim: as("15:30") }] }).situacao, "risco");
  });
  it("conflito: começa dentro de um atendimento, de um bloqueio ou de quem está passando do previsto", () => {
    assert.equal(classificarEncaixe({ ...base, inicio: as("15:10"), duracaoMinutos: 20, ocupados: [{ inicio: as("15:00"), fim: as("15:30") }] }).situacao, "conflito");
    assert.equal(classificarEncaixe({ ...base, inicio: as("12:30"), duracaoMinutos: 20, ocupados: [], bloqueios: [{ inicio: as("12:00"), fim: as("13:00") }] }).situacao, "conflito");
    assert.equal(classificarEncaixe({ ...base, agora: as("15:45"), inicio: as("15:40"), duracaoMinutos: 20, ocupados: [{ inicio: as("15:00"), fim: as("15:30"), emAndamento: true }] }).situacao, "conflito");
  });
  it("agenda vazia: seguro, sem próximo", () => {
    assert.deepEqual(classificarEncaixe({ ...base, inicio: as("09:00"), duracaoMinutos: 30, ocupados: [] }), { situacao: "seguro", proximo: null, minutosLivres: null });
  });
});
