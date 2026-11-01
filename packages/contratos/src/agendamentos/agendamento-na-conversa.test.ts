import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { papelNoCardAgendamento, quandoCardAgendamento, valorDoCardAgendamento, resumoAgendamentoNaConversaSchema, tituloCardAgendamento } from "./agendamento-na-conversa.ts";

describe("agendamento na conversa", () => {
  it("título pelo status real", () => {
    assert.equal(tituloCardAgendamento("confirmado"), "Agendamento confirmado");
    assert.equal(tituloCardAgendamento("cancelado"), "Agendamento cancelado");
    assert.equal(tituloCardAgendamento("concluido"), "Atendimento concluído");
    assert.equal(tituloCardAgendamento("nao_compareceu"), "Não compareceu");
  });

  it("quando: dd/mm às hh:mm", () => {
    assert.equal(quandoCardAgendamento({ data: "2026-10-20", hora: "10:00" }), "20/10 às 10:00");
  });

  it("lado: vem do cliente do agendamento (não de quem enviou o card)", () => {
    assert.equal(papelNoCardAgendamento({ clienteIdentidadeId: "a" }, "a"), "cliente");
    assert.equal(papelNoCardAgendamento({ clienteIdentidadeId: "a" }, "b"), "profissional");
  });

  it("valor do card: o contratado só quando é o que vale; depois, o valor real", () => {
    assert.deepEqual(valorDoCardAgendamento({ precoCentavos: 10000 }), { principal: "R$ 100,00", detalhe: null });
    assert.deepEqual(valorDoCardAgendamento({ precoCentavos: 10000, cobranca: null }), { principal: "R$ 100,00", detalhe: null });
    assert.deepEqual(valorDoCardAgendamento({ precoCentavos: 10000, cobranca: { situacao: "pago", valorCentavos: 9000, descontoCentavos: 1000 } }), { principal: "Pago R$ 90,00", detalhe: "Valor original R$ 100,00, desconto de R$ 10,00" });
    assert.deepEqual(valorDoCardAgendamento({ precoCentavos: 10000, cobranca: { situacao: "a_pagar", valorCentavos: 14000, descontoCentavos: 0 } }), { principal: "A pagar R$ 140,00", detalhe: null });
  });

  it("resumo estrito: nada além do necessário", () => {
    const base = { id: "0199b000-0000-7000-8000-000000000001", status: "confirmado", clienteIdentidadeId: "0199b000-0000-7000-8000-000000000009", servicoNome: "Corte", data: "2026-10-20", hora: "10:00", duracaoMinutos: 60, precoCentavos: 4000 };
    assert.ok(resumoAgendamentoNaConversaSchema.safeParse(base).success);
    assert.equal(resumoAgendamentoNaConversaSchema.safeParse({ ...base, observacao: "x" }).success, false);
  });
});
