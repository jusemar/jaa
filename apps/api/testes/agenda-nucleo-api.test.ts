import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { agendas, mensagens, notificacoes, participantesConversa, perfisProfissionais } from "@jaa/banco/schema";
import { agendamentoSchema, dadosNotificacaoAgendamentoSchema, dataLocalDoInstante, respostaPerfilProfissionalSchema, somarDias, type PerfilProfissionalDoDono } from "@jaa/contratos";
import { and, eq, inArray } from "drizzle-orm";
import { processarLembretes } from "../src/features/agendamentos/casos-de-uso/lembretes-agendamento.js";
import { apagarAgendamentosDosPerfis } from "./apoio/agendamentos.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * NÚCLEO DA AGENDA PELA AGENDA, pelas rotas e pela rotina de sempre: confirmação concorrente (trava e
 * conflito pela agenda), o card na conversa com o dono da AGENDA e os lembretes (configuração e nome do
 * prestador pela agenda). Lia: agenda = perfil, São Paulo, lembretes padrão (24 h e 1 h). Rui: agenda
 * A ≠ perfil P, em Manaus (o perfil ficou em São Paulo), só o lembrete de 1 h. Ana marca.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const MINUTO = 60_000;
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 3 }, (_, i) => `+553198717200${i}`), prefixoIp: "198.18.172." });
let lia: Pessoa;
let rui: Pessoa;
let ana: Pessoa;
const agendaDoRui = randomUUID();
const perfis = { lia: { id: "", corte: "" }, rui: { id: "", corte: "" } };

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return data;
  }
}
const emSaoPaulo = (hora: string) => new Date(`${proximaTerca()}T${hora}:00-03:00`).toISOString();
const emManaus = (hora: string) => new Date(`${proximaTerca()}T${hora}:00-04:00`).toISOString();

async function exigir(pessoa: Pessoa, metodo: "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown): Promise<PerfilProfissionalDoDono> {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  assert.ok(resposta.statusCode < 300, `${caminho}: ${resposta.body}`);
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.json()).perfil;
  assert.ok(perfil);
  return perfil;
}

async function profissional(pessoa: Pessoa, regras: Record<string, unknown>) {
  await exigir(pessoa, "POST", "/profissional/perfil");
  await exigir(pessoa, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigir(pessoa, "PUT", "/profissional/perfil/base/ponto", { latitude: -19.9191, longitude: -43.9386 });
  let perfil = await exigir(pessoa, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  const atividade = perfil.atividades[0]?.id ?? "";
  await exigir(pessoa, "PUT", `/profissional/perfil/atividades/${atividade}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }] });
  perfil = await exigir(pessoa, "POST", `/profissional/perfil/atividades/${atividade}/servicos`, { nome: "Corte", duracaoMinutos: 60, precoCentavos: 4000 });
  await exigir(pessoa, "PATCH", `/profissional/perfil/atividades/${atividade}/configuracao`, { permiteAgendamento: true });
  await exigir(pessoa, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 0, intervaloMinutos: 0, janelaMaximaDias: 60, ...regras });
  await exigir(pessoa, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  perfil = await exigir(pessoa, "POST", "/profissional/perfil/ativar");
  return { id: perfil.id, corte: perfil.atividades[0]?.servicosOferecidos[0]?.id ?? "" };
}

const marcar = (de: Pessoa, servicoId: string, inicio: string) => ctx.api(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: de.identidadeId, servicoId, inicio });
const lembretes = (agora: Date) => processarLembretes({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens }, agora);

before(async () => {
  await ctx.iniciar();
  [lia, rui, ana] = await Promise.all([ctx.criarPessoa(0, "nc_lia", "Lia"), ctx.criarPessoa(1, "nc_rui", "Rui"), ctx.criarPessoa(2, "nc_ana", "Ana")]);
  await ctx.banco.insert(agendas).values({ id: agendaDoRui, identidadeId: rui.identidadeId, fusoHorario: "America/Manaus" });
  perfis.lia = await profissional(lia, {});
  perfis.rui = await profissional(rui, { lembretesMinutos: [60] });
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, [perfis.lia.id, perfis.rui.id].filter(Boolean));
  const todas = [lia, rui, ana].filter(Boolean).map((pessoa) => pessoa.identidadeId);
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, todas));
  await ctx.banco.delete(agendas).where(inArray(agendas.identidadeId, todas));
  await ctx.encerrar();
});

let doRui = "";
let daLia = "";

describe("confirmação concorrente pelas rotas", () => {
  it("8 + 10. mesma agenda (Rui, A ≠ P), mesmo horário, ao mesmo tempo: um 201, o outro 409 de horário indisponível", async () => {
    const respostas = await Promise.all([marcar(rui, perfis.rui.corte, emManaus("09:00")), marcar(rui, perfis.rui.corte, emManaus("09:00"))]);
    assert.deepEqual(respostas.map((resposta) => resposta.statusCode).sort(), [201, 409]);
    const recusa = respostas.find((resposta) => resposta.statusCode === 409);
    assert.equal(recusa?.json().codigo, "HORARIO_INDISPONIVEL");
    doRui = agendamentoSchema.parse(respostas.find((resposta) => resposta.statusCode === 201)?.json()).id;
  });

  it("2 + 9. agendas diferentes no mesmo instante, ao mesmo tempo: as duas gravam", async () => {
    // 09:00 de São Paulo = 08:00 de Manaus: o mesmo instante nas duas agendas.
    const respostas = await Promise.all([marcar(lia, perfis.lia.corte, emSaoPaulo("09:00")), marcar(rui, perfis.rui.corte, emManaus("08:00"))]);
    assert.deepEqual(respostas.map((resposta) => resposta.statusCode), [201, 201]);
    daLia = agendamentoSchema.parse(respostas[0]?.json()).id;
  });
});

describe("card na conversa", () => {
  it("11 + 12 + 17. cada card está na conversa entre a Ana e o dono da AGENDA (A ≠ P incluído)", async () => {
    for (const [agendamentoId, dono] of [[doRui, rui], [daLia, lia]] as const) {
      const [card] = await ctx.banco.select({ conversa: mensagens.conversaId }).from(mensagens).where(eq(mensagens.agendamentoId, agendamentoId));
      assert.ok(card);
      const participantes = await ctx.banco.select({ identidade: participantesConversa.identidadeId }).from(participantesConversa).where(eq(participantesConversa.conversaId, card.conversa));
      assert.deepEqual(participantes.map((linha) => linha.identidade).sort(), [ana.identidadeId, dono.identidadeId].sort());
    }
  });
});

describe("lembretes pela agenda", () => {
  const doAgendamento = async (agendamentoId: string) =>
    ctx.banco.select().from(notificacoes).where(and(eq(notificacoes.agendamentoId, agendamentoId), eq(notificacoes.tipo, "agendamento_lembrete")));

  it("18 + 26. 24 h antes: a Lia (padrão) gera o de 24 h; o Rui escolheu só o de 1 h, então nada", async () => {
    const inicioRui = new Date(emManaus("09:00"));
    await lembretes(new Date(inicioRui.getTime() - 1440 * MINUTO + MINUTO));
    assert.equal((await doAgendamento(doRui)).length, 0, "configuração da agenda do Rui");
    const daLiaAgora = await doAgendamento(daLia);
    assert.deepEqual(daLiaAgora.map((linha) => dadosNotificacaoAgendamentoSchema.parse(linha.dados).minutosAntes), [1440]);
  });

  it("19 + 20 + 21 + 22. 1 h antes: o do Rui sai para a Ana, com o nome do dono da agenda e a hora de MANAUS", async () => {
    const inicioRui = new Date(emManaus("09:00"));
    await lembretes(new Date(inicioRui.getTime() - 60 * MINUTO + MINUTO));
    const [aviso] = await doAgendamento(doRui);
    assert.ok(aviso);
    assert.equal(aviso.identidadeId, ana.identidadeId);
    const dados = dadosNotificacaoAgendamentoSchema.parse(aviso.dados);
    assert.deepEqual([dados.papel, dados.outraParteNome, dados.hora, dados.minutosAntes], ["cliente", "Rui", "09:00", 60]);
  });

  it("23 + 24. de novo, no mesmo instante: nenhum duplicado", async () => {
    const inicioRui = new Date(emManaus("09:00"));
    await lembretes(new Date(inicioRui.getTime() - 60 * MINUTO + MINUTO));
    assert.equal((await doAgendamento(doRui)).length, 1);
  });

  it("25. cancelado não recebe", async () => {
    const resposta = await marcar(rui, perfis.rui.corte, emManaus("14:00"));
    const cancelado = agendamentoSchema.parse(resposta.json()).id;
    assert.equal((await ctx.api(ana, "POST", `/agendamentos/${cancelado}/cancelar`)).statusCode, 200);
    await lembretes(new Date(new Date(emManaus("14:00")).getTime() - 60 * MINUTO + MINUTO));
    assert.equal((await doAgendamento(cancelado)).length, 0);
  });

  it("27. a retenção continua: a Ana não passa de 20 avisos", async () => {
    const total = await ctx.banco.select({ id: notificacoes.id }).from(notificacoes).where(eq(notificacoes.identidadeId, ana.identidadeId));
    assert.ok(total.length <= 20);
  });
});
