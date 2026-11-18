import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { notificacaoSchema, textoNotificacao } from "./notificacao.ts";

const base = { papel: "profissional" as const, servicoNome: "Corte", outraParteNome: "Maria", data: "2026-10-20", hora: "10:00" };

describe("textos das notificações de agendamento", () => {
  it("novo, reagendado, cancelado e lembretes", () => {
    assert.deepEqual(textoNotificacao("agendamento_novo", base), { titulo: "Novo agendamento", texto: "Maria marcou Corte para 20/10 às 10:00." });
    assert.equal(textoNotificacao("agendamento_reagendado", { ...base, data: "2026-10-21", hora: "14:00", dataAnterior: "2026-10-20", horaAnterior: "10:00" }).texto, "Corte com Maria mudou de 20/10 às 10:00 para 21/10 às 14:00.");
    assert.equal(textoNotificacao("agendamento_cancelado", base).texto, "Corte com Maria de 20/10 às 10:00 foi cancelado.");
    assert.equal(textoNotificacao("agendamento_lembrete", { ...base, papel: "cliente", outraParteNome: "Bruno", minutosAntes: 1440 }).texto, "Corte com Bruno — 20/10 às 10:00. Faltam 24 horas.");
    assert.equal(textoNotificacao("agendamento_lembrete", { ...base, papel: "cliente", outraParteNome: "Bruno", minutosAntes: 60 }).texto, "Corte com Bruno — 20/10 às 10:00. Falta 1 hora.");
  });

  it("DTO estrito: nada além do aviso e do destino", () => {
    const aviso = { id: "0199b000-0000-7000-8000-000000000001", tipo: "agendamento_novo", titulo: "t", texto: "x", agendamento: { id: "0199b000-0000-7000-8000-000000000002", papel: "profissional" }, lida: false, criadoEm: "2026-10-15T12:00:00.000Z" };
    assert.ok(notificacaoSchema.safeParse(aviso).success);
    assert.equal(notificacaoSchema.safeParse({ ...aviso, identidadeId: "x" }).success, false);
  });
});
