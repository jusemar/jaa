import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { agendamentos, agendas, contatos, mensagens, notificacoes, participantesConversa, perfisProfissionais, servicosPerfil } from "@jaa/banco/schema";
import {
  agendaDoDiaSchema,
  agendaPublicaSchema,
  agendamentoSchema,
  capacidadesConhecidas,
  contextoContaSchema,
  dadosNotificacaoAgendamentoSchema,
  dataLocalDoInstante,
  detalheAgendamentoSchema,
  diasDisponiveisServicoSchema,
  disponibilidadeServicoSchema,
  listaAgendamentosPaginadaSchema,
  paginaProfissionaisEncontradosSchema,
  respostaAgendaDaIdentidadeSchema,
  respostaPerfilProfissionalSchema,
  somarDias,
  type AgendaDaIdentidade,
  type PerfilProfissionalDoDono,
} from "@jaa/contratos";
import { and, eq, inArray } from "drizzle-orm";
import { processarLembretes } from "../src/features/agendamentos/casos-de-uso/lembretes-agendamento.js";
import { apagarAgendamentosDosPerfis, gravarAgendamentoDireto } from "./apoio/agendamentos.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * AGENDA PESSOAL (sem Perfil Profissional), pela API de verdade. Bia é uma PESSOA que ativa a agenda,
 * cria a atividade LIVRE "Aulas particulares" com "Aula de matemática" (60 min, R$ 80) às terças
 * 08:00–12:00, e recebe a Ana — que a encontra pela identidade, escolhe dia e horário e confirma. Lia tem
 * Perfil Profissional (catálogo): nada do que ela já tinha muda, e a agenda dela é a mesma pelas duas portas.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const MINUTO = 60_000;
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 3 }, (_, i) => `+553198719200${i}`), prefixoIp: "198.18.192." });
let bia: Pessoa;
let ana: Pessoa;
let lia: Pessoa;
const ids = { agendaBia: "", aulas: "", matematica: "", fisica: "", perfilLia: "", corteLia: "" };

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(semanas = 0): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return somarDias(data, semanas * 7);
  }
}
const emSaoPaulo = (hora: string, data = proximaTerca()) => new Date(`${data}T${hora}:00-03:00`).toISOString();
const passos30 = (de: number, ate: number) => Array.from({ length: (ate - de) * 2 + 1 }, (_, i) => emSaoPaulo(`${String(de + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`));

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as Record<string, unknown> };
}

/** Mutação na agenda: devolve a agenda atualizada (visão da dona). */
async function naAgenda(pessoa: Pessoa, metodo: "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown, status = [200, 201]): Promise<AgendaDaIdentidade> {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.ok(status.includes(resposta.status), `${caminho}: ${resposta.status} ${JSON.stringify(resposta.corpo)}`);
  const { agenda } = respostaAgendaDaIdentidadeSchema.parse(resposta.corpo);
  assert.ok(agenda);
  return agenda;
}

async function exigirPerfil(pessoa: Pessoa, metodo: "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown): Promise<PerfilProfissionalDoDono> {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.ok(resposta.status < 300, `${caminho}: ${JSON.stringify(resposta.corpo)}`);
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.corpo).perfil;
  assert.ok(perfil);
  return perfil;
}

async function profissionalLia() {
  await exigirPerfil(lia, "POST", "/profissional/perfil");
  await exigirPerfil(lia, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigirPerfil(lia, "PUT", "/profissional/perfil/base/ponto", { latitude: -19.9191, longitude: -43.9386 });
  let perfil = await exigirPerfil(lia, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  const atividade = perfil.atividades[0]?.id ?? "";
  await exigirPerfil(lia, "PUT", `/profissional/perfil/atividades/${atividade}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }] });
  perfil = await exigirPerfil(lia, "POST", `/profissional/perfil/atividades/${atividade}/servicos`, { nome: "Corte", duracaoMinutos: 60, precoCentavos: 4000 });
  await exigirPerfil(lia, "PATCH", `/profissional/perfil/atividades/${atividade}/configuracao`, { permiteAgendamento: true });
  await exigirPerfil(lia, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  perfil = await exigirPerfil(lia, "POST", "/profissional/perfil/ativar");
  ids.perfilLia = perfil.id;
  ids.corteLia = perfil.atividades[0]?.servicosOferecidos[0]?.id ?? "";
}

const contexto = async (pessoa: Pessoa) => capacidadesConhecidas(contextoContaSchema.parse((await chamar(pessoa, "GET", "/conta/contexto")).corpo).capacidades);
const lembretes = (agora: Date) => processarLembretes({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens }, agora);

before(async () => {
  await ctx.iniciar();
  [bia, ana, lia] = await Promise.all([ctx.criarPessoa(0, "ag_bia", "Bia"), ctx.criarPessoa(1, "ag_ana", "Ana"), ctx.criarPessoa(2, "ag_lia", "Lia")]);
  await profissionalLia();
});

after(async () => {
  const todas = [bia, ana, lia].filter(Boolean).map((pessoa) => pessoa.identidadeId);
  const agendasDeTodos = (await ctx.banco.select({ id: agendas.id }).from(agendas).where(inArray(agendas.identidadeId, todas))).map((linha) => linha.id);
  await apagarAgendamentosDosPerfis(ctx.banco, [ids.perfilLia].filter(Boolean));
  if (agendasDeTodos.length > 0) {
    const daAgenda = ctx.banco.select({ id: agendamentos.id }).from(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
    await ctx.banco.delete(mensagens).where(inArray(mensagens.agendamentoId, daAgenda));
    await ctx.banco.delete(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
  }
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, todas));
  await ctx.banco.delete(agendas).where(inArray(agendas.identidadeId, todas));
  await ctx.encerrar();
});

describe("ativar a agenda", () => {
  it("antes de ativar: GET /agenda = null; não aparece por identidade; sem capacidade de agenda", async () => {
    assert.deepEqual(respostaAgendaDaIdentidadeSchema.parse((await chamar(bia, "GET", "/agenda")).corpo), { agenda: null });
    assert.equal((await chamar(ana, "GET", `/identidades/${bia.identidadeId}/agenda`)).status, 404);
    assert.ok(!(await contexto(bia)).some((capacidade) => capacidade.tipo === "agenda"));
  });

  it("1 + 3 + 7 + 8. Bia ativa: agenda ativa, regras padrão, fuso padrão — e nenhum Perfil Profissional", async () => {
    const agenda = await naAgenda(bia, "POST", "/agenda/ativar");
    ids.agendaBia = agenda.id;
    assert.deepEqual(
      [agenda.identidadeId, agenda.ativa, agenda.fusoHorario, agenda.janelaMaximaDias, agenda.antecedenciaMinimaMinutos, agenda.intervaloMinutos, agenda.passoHorariosMinutos, agenda.lembretesMinutos, agenda.atividades],
      [bia.identidadeId, true, "America/Sao_Paulo", 30, 60, 0, 15, [1440, 60], []],
    );
    assert.equal((await ctx.banco.select({ id: perfisProfissionais.id }).from(perfisProfissionais).where(eq(perfisProfissionais.identidadeId, bia.identidadeId))).length, 0);
  });

  it("2 + 5. ativar de novo (até em paralelo): a mesma agenda, uma só", async () => {
    const [a, b] = await Promise.all([naAgenda(bia, "POST", "/agenda/ativar"), naAgenda(bia, "POST", "/agenda/ativar")]);
    assert.deepEqual([a.id, b.id], [ids.agendaBia, ids.agendaBia]);
    assert.equal((await ctx.banco.select({ id: agendas.id }).from(agendas).where(eq(agendas.identidadeId, bia.identidadeId))).length, 1);
  });

  it("4. Lia (com Perfil Profissional) ativa: é a MESMA agenda do perfil, com a atividade do catálogo nela", async () => {
    const agenda = await naAgenda(lia, "POST", "/agenda/ativar");
    assert.equal(agenda.id, ids.perfilLia, "a agenda que nasceu com o perfil");
    assert.deepEqual(agenda.atividades.map((atividade) => [atividade.nome, atividade.origem]), [["Cabeleireiro", "catalogo"]]);
    assert.equal((await ctx.banco.select({ id: agendas.id }).from(agendas).where(eq(agendas.identidadeId, lia.identidadeId))).length, 1);
  });

  it("6. como empresa: a agenda é a DA EMPRESA (ainda nenhuma) — nunca a pessoal de quem opera", async () => {
    const empresa = await chamar(lia, "POST", "/empresas", { nome: "Salão AG", nomeUsuario: "ag_salao", slug: "ag-salao" });
    assert.equal(empresa.status, 201);
    const comoEmpresa = como(lia, empresa.corpo.identidadeId as string);
    assert.deepEqual(respostaAgendaDaIdentidadeSchema.parse((await chamar(comoEmpresa, "GET", "/agenda")).corpo), { agenda: null });
    for (const [metodo, caminho] of [["GET", "/agenda/dia"], ["POST", "/agenda/atividades"]] as const) {
      assert.equal((await chamar(comoEmpresa, metodo, caminho, metodo === "POST" ? { nome: "X" } : undefined)).status, 404, caminho);
    }
    // A capacidade de agenda é da identidade PESSOAL da Lia, não da empresa que ela opera.
    const daLia = (await contexto(lia)).filter((capacidade) => capacidade.tipo === "agenda");
    assert.deepEqual(daLia.map((capacidade) => capacidade.tipo === "agenda" && capacidade.identidadeId), [lia.identidadeId]);
  });
});

describe("a agenda da Bia: atividade livre, serviços, horários, regras e bloqueio", () => {
  it("9 + 10 + 11. atividade LIVRE \"Aulas particulares\": sem catálogo e sem perfil", async () => {
    const agenda = await naAgenda(bia, "POST", "/agenda/atividades", { nome: "  Aulas   particulares " });
    const [aulas] = agenda.atividades;
    assert.deepEqual([aulas?.nome, aulas?.origem, aulas?.permiteAgendamento], ["Aulas particulares", "livre", false]);
    ids.aulas = aulas?.id ?? "";
    const [linha] = await ctx.banco.select({ perfil: servicosPerfil.perfilId, catalogo: servicosPerfil.servicoId, agenda: servicosPerfil.agendaId }).from(servicosPerfil).where(eq(servicosPerfil.id, ids.aulas));
    assert.deepEqual(linha, { perfil: null, catalogo: null, agenda: ids.agendaBia });
  });

  it("12 + 16. nome obrigatório; o mesmo nome (maiúsculas/acentos/espaços) não se repete; a do perfil não é renomeada por aqui", async () => {
    assert.equal((await chamar(bia, "POST", "/agenda/atividades", { nome: "   " })).status, 400);
    const repetida = await chamar(bia, "POST", "/agenda/atividades", { nome: "AULAS  PARTICULARES" });
    assert.deepEqual([repetida.status, repetida.corpo.codigo], [409, "ATIVIDADE_DUPLICADA"]);
    const daLia = (await naAgenda(lia, "POST", "/agenda/ativar")).atividades[0]?.id;
    const renomear = await chamar(lia, "PATCH", `/agenda/atividades/${daLia}`, { nome: "Outro" });
    assert.deepEqual([renomear.status, renomear.corpo.codigo], [409, "ATIVIDADE_DO_PERFIL_PROFISSIONAL"]);
    // Atividade de OUTRA agenda: inexistente.
    assert.equal((await chamar(bia, "PATCH", `/agenda/atividades/${daLia}`, { permiteAgendamento: true })).status, 404);
  });

  it("17 + 18 + 19 + 22. serviços (preço, duração, descrição, ordem, ativo), horários e regras pela porta da agenda", async () => {
    let agenda = await naAgenda(bia, "POST", `/agenda/atividades/${ids.aulas}/servicos`, { nome: "Aula de matemática", descricao: "Ensino médio", duracaoMinutos: 60, precoCentavos: 8000 });
    agenda = await naAgenda(bia, "POST", `/agenda/atividades/${ids.aulas}/servicos`, { nome: "Aula de física", duracaoMinutos: 90, precoCentavos: 12000 });
    const servicos = agenda.atividades[0]?.servicosOferecidos ?? [];
    ids.matematica = servicos[0]?.id ?? "";
    ids.fisica = servicos[1]?.id ?? "";
    agenda = await naAgenda(bia, "PUT", `/agenda/atividades/${ids.aulas}/servicos/ordem`, { ids: [ids.fisica, ids.matematica] });
    assert.deepEqual(agenda.atividades[0]?.servicosOferecidos.map((servico) => servico.nome), ["Aula de física", "Aula de matemática"]);
    agenda = await naAgenda(bia, "PATCH", `/agenda/atividades/${ids.aulas}/servicos/${ids.fisica}`, { ativo: false });
    assert.deepEqual(agenda.atividades[0]?.servicosOferecidos.map((servico) => [servico.nome, servico.descricao, servico.precoCentavos, servico.duracaoMinutos, servico.ativo]), [
      ["Aula de física", null, 12000, 90, false],
      ["Aula de matemática", "Ensino médio", 8000, 60, true],
    ]);
    agenda = await naAgenda(bia, "PUT", `/agenda/atividades/${ids.aulas}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "12:00" }] });
    assert.deepEqual(agenda.atividades[0]?.periodos, [{ diaSemana: 2, inicio: "08:00", fim: "12:00" }]);
    agenda = await naAgenda(bia, "PATCH", "/agenda/configuracao", { antecedenciaMinimaMinutos: 0, janelaMaximaDias: 60, intervaloMinutos: 15, passoHorariosMinutos: 30 });
    assert.deepEqual([agenda.antecedenciaMinimaMinutos, agenda.janelaMaximaDias, agenda.intervaloMinutos, agenda.passoHorariosMinutos], [0, 60, 15, 30]);
  });

  it("21. bloqueio pela porta da agenda (e removível)", async () => {
    let agenda = await naAgenda(bia, "POST", "/agenda/bloqueios", { dataInicio: proximaTerca(1), motivo: "Prova" });
    assert.deepEqual(agenda.bloqueios.map((bloqueio) => [bloqueio.dataInicio, bloqueio.motivo]), [[proximaTerca(1), "Prova"]]);
    const extra = await naAgenda(bia, "POST", "/agenda/bloqueios", { dataInicio: proximaTerca(3) });
    const idExtra = extra.bloqueios.find((bloqueio) => bloqueio.dataInicio === proximaTerca(3))?.id;
    agenda = await naAgenda(bia, "DELETE", `/agenda/bloqueios/${idExtra}`);
    assert.equal(agenda.bloqueios.length, 1);
  });
});

describe("Ana marca com a Bia (fluxo real)", () => {
  let marcado = "";

  it("24. só depois de \"Permitir agendamento\" a Bia aparece como agenda pública; a atividade vem com o nome livre", async () => {
    assert.equal((await chamar(ana, "GET", `/identidades/${bia.identidadeId}/agenda`)).status, 404, "sem atividade aceitando");
    await naAgenda(bia, "PATCH", `/agenda/atividades/${ids.aulas}`, { permiteAgendamento: true });
    const publica = agendaPublicaSchema.parse((await chamar(ana, "GET", `/identidades/${bia.identidadeId}/agenda`)).corpo);
    // 25. só o serviço ATIVO, com a atividade livre.
    assert.deepEqual(publica.servicos.map((servico) => [servico.nome, servico.atividade.nome]), [["Aula de matemática", "Aulas particulares"]]);
    assert.equal(publica.fusoHorario, "America/Sao_Paulo");
  });

  it("26 + 27 + 20 + 23. dias (sem a terça bloqueada) e horários da terça (passo 30 da agenda)", async () => {
    const mes = proximaTerca(1).slice(0, 7);
    const dias = diasDisponiveisServicoSchema.parse((await chamar(ana, "GET", `/identidades/${bia.identidadeId}/agenda/servicos/${ids.matematica}/dias?mes=${mes}`)).corpo);
    assert.ok(!dias.datas.includes(proximaTerca(1)));
    const horarios = disponibilidadeServicoSchema.parse((await chamar(ana, "GET", `/identidades/${bia.identidadeId}/agenda/servicos/${ids.matematica}/disponibilidade?data=${proximaTerca()}`)).corpo);
    assert.deepEqual(horarios.horarios.map((horario) => horario.inicio), passos30(8, 11));
  });

  it("28 + 29 + 31. Ana confirma: card na conversa Ana ↔ Bia, snapshot com a atividade livre, Ana nos contatos da Bia", async () => {
    await ctx.abrirConversa(ana, "ag_bia");
    const resposta = await chamar(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: bia.identidadeId, servicoId: ids.matematica, inicio: emSaoPaulo("09:00") });
    assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
    const agendamento = agendamentoSchema.parse(resposta.corpo);
    marcado = agendamento.id;
    assert.deepEqual([agendamento.servico.nome, agendamento.atividade.nome, agendamento.profissional.identidadeId], ["Aula de matemática", "Aulas particulares", bia.identidadeId]);
    const [card] = await ctx.banco.select({ conversa: mensagens.conversaId }).from(mensagens).where(eq(mensagens.agendamentoId, marcado));
    assert.ok(card);
    const participantes = (await ctx.banco.select({ identidade: participantesConversa.identidadeId }).from(participantesConversa).where(eq(participantesConversa.conversaId, card.conversa))).map((linha) => linha.identidade);
    assert.deepEqual(participantes.sort(), [ana.identidadeId, bia.identidadeId].sort());
    const contato = await ctx.banco.select({ id: contatos.identidadeId }).from(contatos).where(and(eq(contatos.identidadeId, bia.identidadeId), eq(contatos.contatoIdentidadeId, ana.identidadeId)));
    assert.equal(contato.length, 1);
  });

  it("30. a Bia vê na Agenda dela (dia e Próximos), pela porta da agenda", async () => {
    const dia = agendaDoDiaSchema.parse((await chamar(bia, "GET", `/agenda/dia?data=${proximaTerca()}`)).corpo);
    assert.deepEqual(dia.agendamentos.map((item) => item.id), [marcado]);
    const proximos = listaAgendamentosPaginadaSchema.parse((await chamar(bia, "GET", "/agenda/agendamentos?situacao=proximos&porPagina=10&ordem=desc")).corpo);
    assert.deepEqual([proximos.total, proximos.itens[0]?.id], [1, marcado]);
  });

  it("32. conflito: 09:30 cruza (com o intervalo de 15) — recusado", async () => {
    const resposta = await chamar(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: bia.identidadeId, servicoId: ids.matematica, inicio: emSaoPaulo("09:30") });
    assert.deepEqual([resposta.status, resposta.corpo.codigo], [409, "HORARIO_INDISPONIVEL"]);
  });

  it("33 + 34 + 36. reagenda a Ana, depois a Bia (pela porta da agenda); o histórico conta tudo", async () => {
    assert.equal((await chamar(ana, "POST", `/agendamentos/${marcado}/reagendar`, { inicio: emSaoPaulo("10:30") })).status, 200);
    assert.equal((await chamar(bia, "POST", `/agenda/agendamentos/${marcado}/reagendar`, { inicio: emSaoPaulo("08:00") })).status, 200);
    const detalhe = detalheAgendamentoSchema.parse((await chamar(bia, "GET", `/agenda/agendamentos/${marcado}`)).corpo);
    assert.deepEqual(detalhe.historico.map((evento) => [evento.evento, evento.por]), [["confirmado", "cliente"], ["reagendado", "cliente"], ["reagendado", "profissional"]]);
  });

  it("37. lembrete de 1 h para a Ana, com o nome da dona da agenda", async () => {
    await lembretes(new Date(new Date(emSaoPaulo("08:00")).getTime() - 60 * MINUTO + MINUTO));
    const [aviso] = await ctx.banco.select().from(notificacoes).where(and(eq(notificacoes.agendamentoId, marcado), eq(notificacoes.tipo, "agendamento_lembrete")));
    assert.ok(aviso);
    assert.equal(aviso.identidadeId, ana.identidadeId);
    assert.equal(dadosNotificacaoAgendamentoSchema.parse(aviso.dados).outraParteNome, "Bia");
  });

  it("35 + concluir. a Bia cancela; um atendimento passado ela conclui (porta da agenda)", async () => {
    assert.equal((await chamar(bia, "POST", `/agenda/agendamentos/${marcado}/cancelar`)).status, 200);
    const inicio = new Date(Date.now() - 30 * 3_600_000);
    inicio.setUTCMinutes(0, 0, 0);
    const passado = await gravarAgendamentoDireto(
      ctx.banco,
      { servicoOferecidoId: ids.matematica, clienteIdentidadeId: ana.identidadeId, inicio, fim: new Date(inicio.getTime() + 60 * MINUTO), servicoNome: "Aula de matemática", atividadeNome: "Aulas particulares", precoCentavos: 8000, duracaoMinutos: 60, fusoHorario: "America/Sao_Paulo", idCliente: randomUUID() },
      bia.identidadeId,
    );
    assert.equal((await chamar(bia, "POST", `/agenda/agendamentos/${passado}/concluir`)).status, 200);
  });

  it("capacidade \"agenda\" da Bia (identidade dela, ativa) e nenhuma capacidade profissional", async () => {
    const capacidades = await contexto(bia);
    assert.deepEqual(capacidades.map((capacidade) => capacidade.tipo), ["agenda"]);
    const [agenda] = capacidades;
    assert.ok(agenda?.tipo === "agenda");
    assert.deepEqual([agenda.identidadeId, agenda.estado], [bia.identidadeId, "ativa"]);
    assert.ok(!(await contexto(ana)).some((capacidade) => capacidade.tipo === "agenda"), "quem não ativou não tem");
  });

  it("27. desativar: some da descoberta e não aceita marcar; o que já existe fica; reativar volta", async () => {
    const agenda = await naAgenda(bia, "POST", "/agenda/desativar");
    assert.equal(agenda.ativa, false);
    assert.equal((await chamar(ana, "GET", `/identidades/${bia.identidadeId}/agenda`)).status, 404);
    assert.equal((await chamar(ana, "GET", `/identidades/${bia.identidadeId}/agenda/servicos/${ids.matematica}/disponibilidade?data=${proximaTerca()}`)).status, 404);
    const recusado = await chamar(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: bia.identidadeId, servicoId: ids.matematica, inicio: emSaoPaulo("11:00") });
    assert.equal(recusado.status, 404);
    assert.equal((await chamar(bia, "GET", `/agenda/agendamentos/${marcado}`)).status, 200, "o histórico fica");
    const capacidade = (await contexto(bia)).find((item) => item.tipo === "agenda");
    assert.equal(capacidade?.estado, "inativa");
    assert.equal((await naAgenda(bia, "POST", "/agenda/ativar")).ativa, true);
    assert.equal((await chamar(ana, "GET", `/identidades/${bia.identidadeId}/agenda`)).status, 200);
  });
});

describe("o Perfil Profissional continua igual", () => {
  it("38 + 39 + 40 + 41. Lia: rota antiga, serviço de catálogo, capacidade antiga e a nova (mesma agenda)", async () => {
    const antiga = agendaPublicaSchema.parse((await chamar(ana, "GET", `/profissionais/${lia.identidadeId}/agenda`)).corpo);
    assert.deepEqual(antiga.servicos.map((servico) => [servico.nome, servico.atividade.nome]), [["Corte", "Cabeleireiro"]]);
    const resposta = await chamar(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.corteLia, inicio: emSaoPaulo("14:00") });
    assert.equal(resposta.status, 201);
    const tipos = (await contexto(lia)).map((capacidade) => capacidade.tipo).sort();
    assert.deepEqual(tipos, ["agenda", "agenda_profissional", "perfil_profissional"]);
    // A nova porta pública também a encontra (a mesma agenda).
    assert.equal((await chamar(ana, "GET", `/identidades/${lia.identidadeId}/agenda`)).status, 200);
  });

  it("15 + 44. a Bia não está na rota do Perfil Profissional nem na busca; a Lia está", async () => {
    assert.equal((await chamar(ana, "GET", `/profissionais/${bia.identidadeId}/agenda`)).status, 404);
    assert.equal((await chamar(ana, "GET", `/profissionais/${bia.identidadeId}/agenda/servicos/${ids.matematica}/disponibilidade?data=${proximaTerca()}`)).status, 404);
    const busca = await chamar(ana, "GET", `/profissionais/busca?servicoId=${CABELEIREIRO}&latitude=-19.9191&longitude=-43.9386&raioKm=20`);
    assert.equal(busca.status, 200, JSON.stringify(busca.corpo));
    const nomes = paginaProfissionaisEncontradosSchema.parse(busca.corpo).itens.map((item) => item.nomeUsuario);
    assert.ok(nomes.includes("ag_lia") && !nomes.includes("ag_bia"));
  });
});
