import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detalhesDoCardAgendamento, duracaoPorExtenso, modeloCardAgendamento, papelNoCardAgendamento, quandoCardAgendamento, valorDoCardAgendamento, resumoAgendamentoNaConversaSchema, tituloCardAgendamento } from "./agendamento-na-conversa.ts";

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

describe("card inteligente de agendamento", () => {
  const base = { id: "00000000-0000-7000-8000-000000000001", status: "confirmado" as const, clienteIdentidadeId: "00000000-0000-7000-8000-000000000002", servicoNome: "Corte infantil", data: "2026-12-02", hora: "10:15", duracaoMinutos: 35, precoCentavos: 3500 };
  it("confirmado: data com dia da semana, hora 10h15, duração por extenso e valor do serviço", () => {
    const m = modeloCardAgendamento(base);
    assert.deepEqual([m.titulo, m.tom, m.data, m.diaDaSemana, m.hora, m.duracao, m.riscado], ["Agendamento confirmado", "confirmado", "02/12/2026", "Quarta-feira", "10h15", "35 minutos", false]);
    assert.deepEqual(m.valor, { rotulo: "Valor do serviço", valor: "R$ 35,00", detalhe: null });
  });
  it("concluído: 'Pagamento registrado' só com o registro; sem ele, o valor do serviço (nada presumido)", () => {
    assert.equal(modeloCardAgendamento({ ...base, status: "concluido" }).valor.rotulo, "Valor do serviço");
    assert.deepEqual(modeloCardAgendamento({ ...base, status: "concluido", cobranca: { situacao: "pago", valorCentavos: 4000, descontoCentavos: 0 } }).valor, { rotulo: "Pagamento registrado", valor: "R$ 40,00", detalhe: null });
    assert.equal(modeloCardAgendamento({ ...base, status: "concluido", cobranca: { situacao: "total", valorCentavos: 4500, descontoCentavos: 0 } }).valor.rotulo, "Total do atendimento");
  });
  it("cancelado: riscado e tom neutro; em atendimento: título da etapa", () => {
    assert.deepEqual([modeloCardAgendamento({ ...base, status: "cancelado" }).riscado, modeloCardAgendamento({ ...base, status: "cancelado" }).tom], [true, "cancelado"]);
    assert.deepEqual([modeloCardAgendamento({ ...base, etapa: "em_atendimento" }).tom, modeloCardAgendamento({ ...base, status: "nao_compareceu" }).tom], ["andamento", "falta"]);
    assert.deepEqual([duracaoPorExtenso(60), duracaoPorExtenso(90), duracaoPorExtenso(1)], ["1 hora", "1h30", "1 minuto"]);
  });
  it("detalhes por perfil: só o pertinente, sem repetir o card e sem valores internos", () => {
    const parte = (nome: string) => ({ identidadeId: base.id, nomeExibicao: nome, nomeUsuario: nome.toLowerCase() });
    const naEquipe = { profissional: parte("Cláudia"), cliente: parte("Isaque"), clienteExterno: null, empresa: parte("Barbearia Top"), observacao: " Sem pressa " };
    assert.deepEqual(detalhesDoCardAgendamento(naEquipe, "cliente").map((l) => `${l.rotulo}:${l.valor}`), ["Empresa:Barbearia Top", "Profissional:Cláudia", "Observação:Sem pressa"]);
    assert.deepEqual(detalhesDoCardAgendamento(naEquipe, "profissional").map((l) => l.rotulo), ["Cliente", "Empresa", "Observação"]);
    assert.deepEqual(detalhesDoCardAgendamento(naEquipe, "empresa").map((l) => `${l.rotulo}:${l.valor}`), ["Cliente:Isaque", "Profissional:Cláudia"]);
    const agendaDaEmpresa = { ...naEquipe, profissional: parte("Barbearia Top"), observacao: null };
    assert.deepEqual(detalhesDoCardAgendamento(agendaDaEmpresa, "cliente").map((l) => l.rotulo), ["Empresa"], "a agenda da própria empresa não vira 'profissional'");
    assert.deepEqual(detalhesDoCardAgendamento(naEquipe, "cliente", "Barbearia Top").map((l) => l.rotulo), ["Profissional", "Observação"], "a contraparte do cabeçalho não se repete");
    assert.deepEqual(detalhesDoCardAgendamento({ ...naEquipe, empresa: null, profissional: parte("Barbearia Top"), observacao: null }, "cliente", "Barbearia Top"), [], "agenda da própria empresa: nada a repetir");
    const independente = { ...naEquipe, empresa: null, clienteExterno: { nome: "Ana Externa", telefone: null } };
    assert.deepEqual(detalhesDoCardAgendamento(independente, "profissional").map((l) => `${l.rotulo}:${l.valor}`), ["Cliente:Ana Externa", "Observação:Sem pressa"]);
  });
});
