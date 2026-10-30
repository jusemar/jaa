import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { acoesPermitidas, limiteAlteracaoCliente, podeAlterarAgendamento } from "./agendamento.ts";
import { rotuloAlteracaoCliente } from "../profissionais/agenda.ts";

// Atendimento às 10:00 de São Paulo (13:00 UTC): a regra usa o INSTANTE, não a hora local.
const inicio = new Date("2026-10-20T10:00:00-03:00");
const as = (hora: string) => new Date(`2026-10-20T${hora}:00-03:00`);
const agendamento = (antecedenciaAlteracaoClienteMinutos: number, status: "confirmado" | "cancelado" | "concluido" | "nao_compareceu" = "confirmado") => ({ status, inicio, antecedenciaAlteracaoClienteMinutos });

describe("ações do agendamento: prazo do cliente e início para o profissional", () => {
  it("cliente com prazo de 2 h para as 10:00: até 08:00 inclusive", () => {
    const comPrazo = agendamento(120);
    assert.deepEqual(acoesPermitidas(comPrazo, "cliente", as("07:59")), ["cancelar", "reagendar"]);
    assert.deepEqual(acoesPermitidas(comPrazo, "cliente", as("08:00")), ["cancelar", "reagendar"]);
    assert.deepEqual(acoesPermitidas(comPrazo, "cliente", as("08:01")), []);
    assert.deepEqual(acoesPermitidas(comPrazo, "cliente", as("10:00")), []);
    assert.deepEqual(acoesPermitidas(comPrazo, "cliente", as("11:00")), []);
    assert.equal(limiteAlteracaoCliente(comPrazo).toISOString(), as("08:00").toISOString());
  });

  it("cliente com prazo 0: um minuto antes sim; no instante do início, não", () => {
    assert.deepEqual(acoesPermitidas(agendamento(0), "cliente", as("09:59")), ["cancelar", "reagendar"]);
    assert.deepEqual(acoesPermitidas(agendamento(0), "cliente", as("10:00")), []);
  });

  it("profissional: altera até antes do início (o prazo do cliente não vale para ele); do início em diante, conclui ou não compareceu", () => {
    assert.deepEqual(acoesPermitidas(agendamento(1440), "profissional", as("09:59")), ["cancelar", "reagendar"]);
    assert.deepEqual(acoesPermitidas(agendamento(1440), "profissional", as("10:00")), ["concluir"], "não compareceu só depois da tolerância");
    assert.deepEqual(acoesPermitidas(agendamento(1440), "profissional", as("10:15")), ["concluir", "nao_compareceu"]);
    assert.deepEqual(acoesPermitidas(agendamento(1440), "profissional", as("12:00")), ["concluir", "nao_compareceu"]);
    assert.equal(podeAlterarAgendamento(agendamento(0), "profissional", as("10:00")), false);
  });

  it("estados finais: nenhuma ação, para ninguém", () => {
    for (const status of ["cancelado", "concluido", "nao_compareceu"] as const) {
      assert.deepEqual(acoesPermitidas(agendamento(0, status), "cliente", as("07:00")), []);
      assert.deepEqual(acoesPermitidas(agendamento(0, status), "profissional", as("11:00")), []);
    }
  });

  it("rótulos da configuração", () => {
    assert.equal(rotuloAlteracaoCliente(0), "Até o horário do atendimento");
    assert.equal(rotuloAlteracaoCliente(60), "Até 1 hora antes");
    assert.equal(rotuloAlteracaoCliente(2880), "Até 48 horas antes");
  });
});
