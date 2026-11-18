import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Agendamento } from "@jaa/contratos";
import { descreverEvento, outraParte, quandoAgendamento, textoCancelamento, textoPrazoAlteracao } from "./apresentacao-agendamentos";

const fuso = "America/Sao_Paulo";
const parte = (nome: string) => ({ identidadeId: "00000000-0000-4000-8000-000000000001", nomeExibicao: nome, nomeUsuario: nome.toLowerCase() });

describe("apresentação do agendamento", () => {
  it("quando: dia da semana, data e faixa local", () => {
    assert.equal(quandoAgendamento({ data: "2026-10-20", hora: "10:00", fim: "2026-10-20T14:00:00.000Z", fusoHorario: fuso }), "ter, 20/10 · 10:00–11:00");
  });

  it("a outra parte depende de quem vê", () => {
    const base = { cliente: parte("Ana"), profissional: parte("Lia") } as Pick<Agendamento, "cliente" | "profissional">;
    assert.equal(outraParte({ ...base, papel: "cliente" }).nomeExibicao, "Lia");
    assert.equal(outraParte({ ...base, papel: "profissional" }).nomeExibicao, "Ana");
  });

  it("eventos do histórico em uma linha, no fuso do agendamento", () => {
    assert.deepEqual(descreverEvento({ evento: "confirmado", em: "2026-10-15T17:32:00.000Z", por: "cliente", anterior: null, novo: null }, fuso), {
      titulo: "Agendado pelo cliente",
      quando: "15/10 às 14:32",
    });
    assert.equal(
      descreverEvento(
        { evento: "reagendado", em: "2026-10-16T12:00:00.000Z", por: "profissional", anterior: { data: "2026-10-20", hora: "10:00" }, novo: { data: "2026-10-21", hora: "14:00" } },
        fuso,
      ).titulo,
      "Reagendado pelo profissional: ter, 20/10 10:00 → qua, 21/10 14:00",
    );
    assert.equal(descreverEvento({ evento: "nao_compareceu", em: "2026-10-20T15:00:00.000Z", por: "profissional", anterior: null, novo: null }, fuso).titulo, "Marcado como não compareceu");
  });

  it("cancelamento por extenso", () => {
    assert.equal(textoCancelamento({ cancelamento: { por: "cliente", em: "2026-10-15T17:32:00.000Z" }, fusoHorario: fuso }), "Cancelado pelo cliente em 15/10 às 14:32");
    assert.equal(textoCancelamento({ cancelamento: null, fusoHorario: fuso }), null);
  });
});

describe("prazo de alteração no detalhe", () => {
  const base = { data: "2026-10-20", fusoHorario: "America/Sao_Paulo" };
  it("mesmo dia: só a hora; outro dia: dia e hora; prazo 0: até o horário; sem prazo: nada", () => {
    assert.equal(textoPrazoAlteracao({ ...base, alteracaoClienteAte: { instante: "2026-10-20T11:00:00.000Z", ateOInicio: false } }), "Cancelamento e reagendamento disponíveis até 08:00.");
    assert.equal(textoPrazoAlteracao({ ...base, alteracaoClienteAte: { instante: "2026-10-19T13:00:00.000Z", ateOInicio: false } }), "Cancelamento e reagendamento disponíveis até 19/10 às 10:00.");
    assert.equal(textoPrazoAlteracao({ ...base, alteracaoClienteAte: { instante: "2026-10-20T13:00:00.000Z", ateOInicio: true } }), "Cancelamento e reagendamento disponíveis até o horário do atendimento.");
    assert.equal(textoPrazoAlteracao({ ...base, alteracaoClienteAte: null }), null);
  });
});
