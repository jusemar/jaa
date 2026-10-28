import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { capacidadeContaSchema, capacidadeRecebidaSchema, capacidadesConhecidas, contextoContaSchema } from "../usuarios/contexto-conta.ts";
import { agendaDaIdentidadeSchema, criarAtividadeAgendaEntradaSchema, editarAtividadeAgendaEntradaSchema, preferenciasAgendaEntradaSchema } from "./agenda-pessoal.ts";

const IDENTIDADE = "0199b000-0000-7000-8000-0000000000a1";
const agenda = { tipo: "agenda", estado: "ativa", identidadeId: IDENTIDADE, resumo: { proximos: 2 } };

describe("capacidade \"agenda\" (aditiva)", () => {
  it("diz DE QUAL identidade é a agenda", () => {
    assert.deepEqual(capacidadeContaSchema.parse(agenda), agenda);
    assert.throws(() => capacidadeContaSchema.parse({ ...agenda, identidadeId: undefined }), "sem identidade não vale");
  });

  it("app ANTIGO: a leitura tolerante aceita o contexto com o tipo novo e ignora o que não conhece", () => {
    const contexto = {
      versao: 1,
      conta: { telefoneMascarado: null, cadastroCompleto: true },
      identidadePessoal: null,
      identidadesOperaveis: [],
      capacidades: [{ tipo: "agenda_profissional", estado: "ativa", resumo: { proximos: 1 } }, agenda, { tipo: "algo_do_futuro", estado: "ativa" }],
    };
    const lido = contextoContaSchema.parse(contexto);
    assert.ok(lido.capacidades.every((capacidade) => capacidadeRecebidaSchema.safeParse(capacidade).success));
    // O app antigo só conhecia as três de antes: "agenda" e o tipo do futuro somem, sem erro.
    const antigas = new Set(["entregador_empresa", "perfil_profissional", "agenda_profissional"]);
    assert.deepEqual(capacidadesConhecidas(lido.capacidades).filter((capacidade) => antigas.has(capacidade.tipo)).map((capacidade) => capacidade.tipo), ["agenda_profissional"]);
    // Esta versão conhece a nova.
    assert.deepEqual(capacidadesConhecidas(lido.capacidades).map((capacidade) => capacidade.tipo), ["agenda_profissional", "agenda"]);
  });
});

describe("entradas da agenda", () => {
  it("nome da atividade livre: espaços colapsados, obrigatório, até 60", () => {
    assert.deepEqual(criarAtividadeAgendaEntradaSchema.parse({ nome: "  Aulas   particulares " }), { nome: "Aulas particulares" });
    assert.throws(() => criarAtividadeAgendaEntradaSchema.parse({ nome: "   " }));
    assert.throws(() => criarAtividadeAgendaEntradaSchema.parse({ nome: "x".repeat(61) }));
    assert.throws(() => editarAtividadeAgendaEntradaSchema.parse({}), "nada para alterar");
    assert.deepEqual(editarAtividadeAgendaEntradaSchema.parse({ permiteAgendamento: true }), { permiteAgendamento: true });
  });

  it("fuso da agenda: nome IANA", () => {
    assert.deepEqual(preferenciasAgendaEntradaSchema.parse({ fusoHorario: "America/Manaus" }), { fusoHorario: "America/Manaus" });
    assert.throws(() => preferenciasAgendaEntradaSchema.parse({ fusoHorario: "Lua/Base" }));
  });

  it("visão da dona: origem livre ou catálogo", () => {
    const base = { id: IDENTIDADE, identidadeId: IDENTIDADE, ativa: true, fusoHorario: "America/Sao_Paulo", antecedenciaMinimaMinutos: 60, janelaMaximaDias: 30, intervaloMinutos: 0, lembretesMinutos: [1440, 60], antecedenciaAlteracaoClienteMinutos: 0, passoHorariosMinutos: 15, bloqueios: [] };
    const atividade = { id: IDENTIDADE, nome: "Aulas particulares", origem: "livre", periodos: [], permiteAgendamento: true, servicosOferecidos: [] };
    assert.ok(agendaDaIdentidadeSchema.safeParse({ ...base, atividades: [atividade] }).success);
    assert.ok(!agendaDaIdentidadeSchema.safeParse({ ...base, atividades: [{ ...atividade, origem: "outra" }] }).success);
  });
});
