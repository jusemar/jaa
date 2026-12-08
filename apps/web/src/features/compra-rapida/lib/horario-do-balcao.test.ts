import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EstadoFuncionamento } from "@jaa/contratos";
import { esperaAteReler, momentoDaProximaVirada } from "./horario-do-balcao";

const base: EstadoFuncionamento = { controlado: true, abertoAgora: true, fechaAs: "23:00", proximaAbertura: null, reabreHoje: false, resumo: null, aviso: null };
const agora = new Date(2026, 11, 8, 22, 30, 0);
const MIN = 60_000;

describe("virada do horário com o cardápio aberto", () => {
  it("aberta: relê logo depois do fechamento", () => {
    assert.equal(esperaAteReler(base, agora), 30 * MIN + 5_000);
  });

  it("aberta até depois da meia-noite: fecha amanhã", () => {
    assert.deepEqual(momentoDaProximaVirada({ ...base, fechaAs: "02:00" }, agora), new Date(2026, 11, 9, 2, 0, 0));
    assert.deepEqual(momentoDaProximaVirada({ ...base, fechaAs: "24:00" }, agora), new Date(2026, 11, 9, 0, 0, 0));
  });

  it("fechada: relê na próxima abertura, hoje ou dias à frente", () => {
    const fechada = { ...base, abertoAgora: false, fechaAs: null };
    assert.deepEqual(momentoDaProximaVirada({ ...fechada, proximaAbertura: { diaSemana: 3, hora: "07:30", diasAFrente: 1 } }, agora), new Date(2026, 11, 9, 7, 30, 0));
    assert.equal(esperaAteReler({ ...fechada, proximaAbertura: { diaSemana: 2, hora: "22:45", diasAFrente: 0 } }, agora), 15 * MIN + 5_000);
  });

  it("nunca espera mais que 6 h nem relê sem parar", () => {
    const fechada = { ...base, abertoAgora: false, fechaAs: null };
    assert.equal(esperaAteReler({ ...fechada, proximaAbertura: { diaSemana: 5, hora: "07:00", diasAFrente: 3 } }, agora), 6 * 60 * MIN);
    assert.equal(esperaAteReler({ ...base, fechaAs: null }, agora), 6 * 60 * MIN);
    assert.equal(esperaAteReler({ ...base, controlado: false }, agora), 6 * 60 * MIN);
    // Servidor ainda não virou: diferença pequena de relógio tenta em 1 min; grande (outro fuso), em 15 min.
    assert.equal(esperaAteReler({ ...fechada, proximaAbertura: { diaSemana: 2, hora: "22:28", diasAFrente: 0 } }, agora), MIN);
    assert.equal(esperaAteReler({ ...fechada, proximaAbertura: { diaSemana: 2, hora: "20:00", diasAFrente: 0 } }, agora), 15 * MIN);
  });
});
