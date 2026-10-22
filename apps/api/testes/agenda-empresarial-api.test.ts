import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { agendamentos, agendas, contatos, empresas, identidades, mensagens, notificacoes, participantesConversa, perfisProfissionais } from "@jaa/banco/schema";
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
  respostaAgendaDaIdentidadeSchema,
  somarDias,
  type AgendaDaIdentidade,
} from "@jaa/contratos";
import { and, eq, inArray } from "drizzle-orm";
import { processarLembretes } from "../src/features/agendamentos/casos-de-uso/lembretes-agendamento.js";
import { gravarAgendamentoDireto } from "./apoio/agendamentos.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * AGENDA DA IDENTIDADE EMPRESARIAL, pela API de verdade. Junior (pessoa, agenda própria com "Consultoria")
 * opera a PADARIA CENTRAL — zero Perfil Profissional — que ativa a SUA agenda com "Encomendas" → "Bolo
 * personalizado" (60 min, R$ 150) às terças 08:00–12:00. Ana (pessoa) conversa com a Padaria e marca.
 * Junior também opera a OFICINA (outra empresa, outra agenda); Beto é um estranho a tudo isso.
 * Cada identidade tem a SUA agenda: nada atravessa de uma para outra.
 */

const MINUTO = 60_000;
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 3 }, (_, i) => `+553198719300${i}`), prefixoIp: "198.18.193." });
let junior: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
let padaria: Pessoa;
let oficina: Pessoa;
const empresa = { padaria: { id: "", identidadeId: "" }, oficina: { id: "", identidadeId: "" } };
const ids = { agendaPadaria: "", agendaJunior: "", agendaOficina: "", encomendas: "", bolo: "", consultoria: "", sessao: "", revisao: "", marcado: "", doJunior: "" };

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

async function naAgenda(pessoa: Pessoa, metodo: "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown): Promise<AgendaDaIdentidade> {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.ok([200, 201].includes(resposta.status), `${caminho}: ${resposta.status} ${JSON.stringify(resposta.corpo)}`);
  const { agenda } = respostaAgendaDaIdentidadeSchema.parse(resposta.corpo);
  assert.ok(agenda);
  return agenda;
}

const lerAgenda = async (pessoa: Pessoa) => respostaAgendaDaIdentidadeSchema.parse((await chamar(pessoa, "GET", "/agenda")).corpo).agenda;
const contexto = async (pessoa: Pessoa) => capacidadesConhecidas(contextoContaSchema.parse((await chamar(pessoa, "GET", "/conta/contexto")).corpo).capacidades);
const marcar = (servicoId: string, dona: string, inicio: string) => chamar(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: dona, servicoId, inicio });
const lista = async (pessoa: Pessoa) => listaAgendamentosPaginadaSchema.parse((await chamar(pessoa, "GET", "/agenda/agendamentos?situacao=proximos&porPagina=50&ordem=asc")).corpo);

async function criarEmpresa(nome: string, nomeUsuario: string) {
  const criada = await chamar(junior, "POST", "/empresas", { nome, nomeUsuario, slug: nomeUsuario.replace("_", "-") });
  assert.equal(criada.status, 201, JSON.stringify(criada.corpo));
  return { id: String(criada.corpo.id), identidadeId: String(criada.corpo.identidadeId) };
}

before(async () => {
  await ctx.iniciar();
  [junior, ana, beto] = await Promise.all([ctx.criarPessoa(0, "ae_junior", "Junior"), ctx.criarPessoa(1, "ae_ana", "Ana"), ctx.criarPessoa(2, "ae_beto", "Beto")]);
  empresa.padaria = await criarEmpresa("Padaria Central", "ae_padaria");
  empresa.oficina = await criarEmpresa("Oficina AE", "ae_oficina");
  padaria = como(junior, empresa.padaria.identidadeId);
  oficina = como(junior, empresa.oficina.identidadeId);
});

after(async () => {
  const todas = [junior, ana, beto].filter(Boolean).map((pessoa) => pessoa.identidadeId).concat([empresa.padaria.identidadeId, empresa.oficina.identidadeId].filter(Boolean));
  const agendasDeTodos = (await ctx.banco.select({ id: agendas.id }).from(agendas).where(inArray(agendas.identidadeId, todas))).map((linha) => linha.id);
  if (agendasDeTodos.length > 0) {
    const daAgenda = ctx.banco.select({ id: agendamentos.id }).from(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
    await ctx.banco.delete(mensagens).where(inArray(mensagens.agendamentoId, daAgenda));
    await ctx.banco.delete(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
  }
  await ctx.banco.delete(agendas).where(inArray(agendas.identidadeId, todas));
  await ctx.encerrar();
});

describe("1–10. a empresa ativa a SUA agenda", () => {
  it("antes: a empresa não tem agenda (nem herda a pessoal de quem opera); não aparece por identidade", async () => {
    await naAgenda(junior, "POST", "/agenda/ativar");
    assert.equal(await lerAgenda(padaria), null);
    assert.equal((await chamar(ana, "GET", `/identidades/${empresa.padaria.identidadeId}/agenda`)).status, 404);
  });

  it("1 + 2 + 9 + 10. a Padaria ativa: agenda DELA, regras padrão (as mesmas da pessoa), fuso da empresa, sem Perfil Profissional", async () => {
    const agenda = await naAgenda(padaria, "POST", "/agenda/ativar");
    ids.agendaPadaria = agenda.id;
    const pessoal = await lerAgenda(junior);
    assert.ok(pessoal);
    ids.agendaJunior = pessoal.id;
    assert.notEqual(agenda.id, pessoal.id);
    assert.equal(agenda.identidadeId, empresa.padaria.identidadeId);
    const regras = (a: AgendaDaIdentidade) => [a.ativa, a.janelaMaximaDias, a.antecedenciaMinimaMinutos, a.intervaloMinutos, a.passoHorariosMinutos, a.lembretesMinutos, a.antecedenciaAlteracaoClienteMinutos];
    assert.deepEqual(regras(agenda), regras(pessoal));
    assert.deepEqual([agenda.fusoHorario, agenda.atividades], ["America/Sao_Paulo", []], "o horário de funcionamento nunca vira horário da agenda");
    const [linha] = await ctx.banco.select({ identidade: agendas.identidadeId }).from(agendas).where(eq(agendas.id, agenda.id));
    assert.equal(linha?.identidade, empresa.padaria.identidadeId);
    assert.equal((await ctx.banco.select({ id: perfisProfissionais.id }).from(perfisProfissionais).where(eq(perfisProfissionais.identidadeId, empresa.padaria.identidadeId))).length, 0);
  });

  it("3. ativar de novo (até em paralelo): a mesma agenda, uma só", async () => {
    const [a, b] = await Promise.all([naAgenda(padaria, "POST", "/agenda/ativar"), naAgenda(padaria, "POST", "/agenda/ativar")]);
    assert.deepEqual([a.id, b.id], [ids.agendaPadaria, ids.agendaPadaria]);
    assert.equal((await ctx.banco.select({ id: agendas.id }).from(agendas).where(eq(agendas.identidadeId, empresa.padaria.identidadeId))).length, 1);
  });

  it("10. fuso: a agenda nova nasce no fuso da EMPRESA; depois é dela (mudar a agenda não muda a empresa)", async () => {
    await ctx.banco.update(empresas).set({ fusoHorario: "America/Manaus" }).where(eq(empresas.id, empresa.oficina.id));
    const agenda = await naAgenda(oficina, "POST", "/agenda/ativar");
    ids.agendaOficina = agenda.id;
    assert.equal(agenda.fusoHorario, "America/Manaus");
    assert.equal((await naAgenda(oficina, "PATCH", "/agenda/preferencias", { fusoHorario: "America/Sao_Paulo" })).fusoHorario, "America/Sao_Paulo");
    const [daEmpresa] = await ctx.banco.select({ fuso: empresas.fusoHorario }).from(empresas).where(eq(empresas.id, empresa.oficina.id));
    assert.equal(daEmpresa?.fuso, "America/Manaus");
  });

  it("5 + 6. ninguém opera a agenda de identidade que não pode operar; ids no corpo não escolhem o dono", async () => {
    // Beto agindo como a Padaria: barrado antes de qualquer agenda.
    for (const [metodo, caminho] of [["GET", "/agenda"], ["POST", "/agenda/ativar"], ["POST", "/agenda/desativar"], ["GET", "/agenda/agendamentos"]] as const) {
      assert.equal((await chamar(como(beto, empresa.padaria.identidadeId), metodo, caminho)).status, 403, caminho);
    }
    // Ana (sem agenda), mandando o id da Padaria no corpo: continua sendo a agenda DELA (inexistente).
    assert.equal((await chamar(ana, "POST", "/agenda/atividades", { nome: "Encomendas", identidadeId: empresa.padaria.identidadeId, agendaId: ids.agendaPadaria })).status, 400);
    assert.equal((await chamar(ana, "POST", "/agenda/atividades", { nome: "Encomendas" })).status, 404);
    assert.equal(await lerAgenda(ana), null);
  });
});

describe("11–15. atividade, serviço, horários, bloqueio e regras da empresa", () => {
  it("11 + 12 + 13. Encomendas → Bolo personalizado (60 min, R$ 150), terças 08:00–12:00", async () => {
    let agenda = await naAgenda(padaria, "POST", "/agenda/atividades", { nome: "Encomendas" });
    ids.encomendas = agenda.atividades[0]?.id ?? "";
    assert.deepEqual(agenda.atividades.map((atividade) => [atividade.nome, atividade.origem]), [["Encomendas", "livre"]]);
    agenda = await naAgenda(padaria, "POST", `/agenda/atividades/${ids.encomendas}/servicos`, { nome: "Bolo personalizado", duracaoMinutos: 60, precoCentavos: 15000 });
    ids.bolo = agenda.atividades[0]?.servicosOferecidos[0]?.id ?? "";
    agenda = await naAgenda(padaria, "PUT", `/agenda/atividades/${ids.encomendas}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "12:00" }] });
    assert.deepEqual(agenda.atividades[0]?.periodos, [{ diaSemana: 2, inicio: "08:00", fim: "12:00" }]);
    // A pessoal (Consultoria) e a da Oficina (Revisão), cada uma na sua.
    const pessoal = await naAgenda(junior, "POST", "/agenda/atividades", { nome: "Consultoria" });
    ids.consultoria = pessoal.atividades[0]?.id ?? "";
    const comSessao = await naAgenda(junior, "POST", `/agenda/atividades/${ids.consultoria}/servicos`, { nome: "Sessão", duracaoMinutos: 60, precoCentavos: 20000 });
    ids.sessao = comSessao.atividades[0]?.servicosOferecidos[0]?.id ?? "";
    await naAgenda(junior, "PUT", `/agenda/atividades/${ids.consultoria}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "12:00" }] });
    await naAgenda(junior, "PATCH", `/agenda/atividades/${ids.consultoria}`, { permiteAgendamento: true });
    await naAgenda(junior, "PATCH", "/agenda/configuracao", { passoHorariosMinutos: 30 });
    ids.revisao = (await naAgenda(oficina, "POST", "/agenda/atividades", { nome: "Revisão" })).atividades[0]?.id ?? "";
  });

  it("14 + 15. bloqueio e regras ficam na agenda da empresa", async () => {
    let agenda = await naAgenda(padaria, "POST", "/agenda/bloqueios", { dataInicio: proximaTerca(1), motivo: "Inventário" });
    assert.deepEqual(agenda.bloqueios.map((bloqueio) => bloqueio.motivo), ["Inventário"]);
    agenda = await naAgenda(padaria, "PATCH", "/agenda/configuracao", { passoHorariosMinutos: 30, intervaloMinutos: 0 });
    assert.equal(agenda.passoHorariosMinutos, 30);
    assert.deepEqual((await lerAgenda(junior))?.bloqueios, [], "a pessoal não ganha o bloqueio da empresa");
  });

  it("8 + 32. isolamento: cada identidade só vê e alcança as SUAS atividades", async () => {
    assert.deepEqual((await lerAgenda(padaria))?.atividades.map((atividade) => atividade.nome), ["Encomendas"]);
    assert.deepEqual((await lerAgenda(junior))?.atividades.map((atividade) => atividade.nome), ["Consultoria"]);
    assert.deepEqual((await lerAgenda(oficina))?.atividades.map((atividade) => atividade.nome), ["Revisão"]);
    // Atividade de outra agenda = inexistente, mesmo sendo a mesma conta.
    assert.equal((await chamar(oficina, "PATCH", `/agenda/atividades/${ids.encomendas}`, { nome: "Roubada" })).status, 404);
    assert.equal((await chamar(junior, "PUT", `/agenda/atividades/${ids.encomendas}/horarios`, { periodos: [] })).status, 404);
    assert.equal((await chamar(padaria, "DELETE", `/agenda/atividades/${ids.consultoria}`)).status, 404);
  });
});

describe("16–18. descoberta pública por identidade", () => {
  it("18. incompleta não aparece: sem 'Permitir agendamento'; sem serviço; e sem horário, nenhum dia", async () => {
    assert.equal((await chamar(ana, "GET", `/identidades/${empresa.padaria.identidadeId}/agenda`)).status, 404, "atividade sem agendamento permitido");
    await naAgenda(oficina, "PATCH", `/agenda/atividades/${ids.revisao}`, { permiteAgendamento: true });
    assert.equal((await chamar(ana, "GET", `/identidades/${empresa.oficina.identidadeId}/agenda`)).status, 404, "atividade sem serviço");
    const comServico = await naAgenda(oficina, "POST", `/agenda/atividades/${ids.revisao}/servicos`, { nome: "Troca de óleo", duracaoMinutos: 60, precoCentavos: 9000 });
    const oleo = comServico.atividades[0]?.servicosOferecidos[0]?.id ?? "";
    const dias = diasDisponiveisServicoSchema.parse((await chamar(ana, "GET", `/identidades/${empresa.oficina.identidadeId}/agenda/servicos/${oleo}/dias?mes=${proximaTerca().slice(0, 7)}`)).corpo);
    assert.deepEqual(dias.datas, [], "sem horário: nenhum dia oferecido");
  });

  it("16. completa: a Padaria aparece pela identidade dela, com a atividade livre e sem Perfil Profissional", async () => {
    await naAgenda(padaria, "PATCH", `/agenda/atividades/${ids.encomendas}`, { permiteAgendamento: true });
    const publica = agendaPublicaSchema.parse((await chamar(ana, "GET", `/identidades/${empresa.padaria.identidadeId}/agenda`)).corpo);
    assert.deepEqual(publica.servicos.map((servico) => [servico.nome, servico.atividade.nome, servico.precoCentavos, servico.duracaoMinutos]), [["Bolo personalizado", "Encomendas", 15000, 60]]);
    // A porta antiga (Perfil Profissional) continua exigindo perfil: a empresa não entra na busca/vitrine.
    assert.equal((await chamar(ana, "GET", `/profissionais/${empresa.padaria.identidadeId}/agenda`)).status, 404);
  });

  it("dias (sem a terça bloqueada) e horários da terça", async () => {
    const dias = diasDisponiveisServicoSchema.parse((await chamar(ana, "GET", `/identidades/${empresa.padaria.identidadeId}/agenda/servicos/${ids.bolo}/dias?mes=${proximaTerca(1).slice(0, 7)}`)).corpo);
    assert.ok(!dias.datas.includes(proximaTerca(1)));
    const horarios = disponibilidadeServicoSchema.parse((await chamar(ana, "GET", `/identidades/${empresa.padaria.identidadeId}/agenda/servicos/${ids.bolo}/disponibilidade?data=${proximaTerca()}`)).corpo);
    assert.deepEqual(horarios.horarios.map((horario) => horario.inicio), passos30(8, 11));
  });
});

describe("19–32. Ana agenda a Padaria", () => {
  it("19 + 20 + 21. confirma: card na conversa Ana ↔ Padaria; Ana nos contatos da PADARIA (não do Junior)", async () => {
    await ctx.abrirConversa(ana, "ae_padaria");
    const resposta = await marcar(ids.bolo, empresa.padaria.identidadeId, emSaoPaulo("09:00"));
    assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
    const agendamento = agendamentoSchema.parse(resposta.corpo);
    ids.marcado = agendamento.id;
    assert.deepEqual([agendamento.servico.nome, agendamento.atividade.nome, agendamento.profissional.identidadeId, agendamento.profissional.nomeExibicao], ["Bolo personalizado", "Encomendas", empresa.padaria.identidadeId, "Padaria Central"]);
    const [registro] = await ctx.banco.select({ agenda: agendamentos.agendaId, perfil: agendamentos.perfilId, cliente: agendamentos.clienteIdentidadeId }).from(agendamentos).where(eq(agendamentos.id, ids.marcado));
    assert.deepEqual(registro, { agenda: ids.agendaPadaria, perfil: null, cliente: ana.identidadeId });
    const [card] = await ctx.banco.select({ conversa: mensagens.conversaId }).from(mensagens).where(eq(mensagens.agendamentoId, ids.marcado));
    assert.ok(card);
    const participantes = (await ctx.banco.select({ identidade: participantesConversa.identidadeId }).from(participantesConversa).where(eq(participantesConversa.conversaId, card.conversa))).map((linha) => linha.identidade);
    assert.deepEqual(participantes.sort(), [ana.identidadeId, empresa.padaria.identidadeId].sort());
    const contatoDe = async (dona: string) => (await ctx.banco.select({ id: contatos.identidadeId }).from(contatos).where(and(eq(contatos.identidadeId, dona), eq(contatos.contatoIdentidadeId, ana.identidadeId)))).length;
    assert.deepEqual([await contatoDe(empresa.padaria.identidadeId), await contatoDe(junior.identidadeId)], [1, 0]);
  });

  it("31. a notificação do novo agendamento é da identidade EMPRESARIAL, não da pessoal do operador", async () => {
    const avisos = await ctx.banco.select({ identidade: notificacoes.identidadeId, tipo: notificacoes.tipo }).from(notificacoes).where(eq(notificacoes.agendamentoId, ids.marcado));
    assert.deepEqual(avisos, [{ identidade: empresa.padaria.identidadeId, tipo: "agendamento_novo" }]);
    const listar = async (pessoa: Pessoa) => (await chamar(pessoa, "GET", "/notificacoes")).corpo;
    assert.ok(JSON.stringify(await listar(padaria)).includes(ids.marcado));
    assert.ok(!JSON.stringify(await listar(junior)).includes(ids.marcado), "a pessoal do Junior não recebe");
    assert.ok(!JSON.stringify(await listar(oficina)).includes(ids.marcado), "nem a outra empresa");
  });

  it("24 + 25. conflito na agenda da Padaria; a agenda PESSOAL do mesmo dono, no mesmo horário, é outra", async () => {
    const cruzado = await marcar(ids.bolo, empresa.padaria.identidadeId, emSaoPaulo("09:30"));
    assert.deepEqual([cruzado.status, cruzado.corpo.codigo], [409, "HORARIO_INDISPONIVEL"]);
    const pessoal = await marcar(ids.sessao, junior.identidadeId, emSaoPaulo("09:00"));
    assert.equal(pessoal.status, 201, "sem trava por conta: agendas diferentes não se cruzam");
    ids.doJunior = agendamentoSchema.parse(pessoal.corpo).id;
  });

  it("22 + 23 + 26 (enunciado). cada identidade vê SÓ os seus agendamentos", async () => {
    assert.deepEqual((await lista(padaria)).itens.map((item) => item.id), [ids.marcado]);
    assert.deepEqual((await lista(junior)).itens.map((item) => item.id), [ids.doJunior]);
    assert.deepEqual((await lista(oficina)).itens, []);
    const dia = agendaDoDiaSchema.parse((await chamar(padaria, "GET", `/agenda/dia?data=${proximaTerca()}`)).corpo);
    assert.deepEqual(dia.agendamentos.map((item) => item.id), [ids.marcado]);
    assert.equal((await chamar(junior, "GET", `/agenda/agendamentos/${ids.marcado}`)).status, 404, "a pessoa do operador não vê o da empresa");
    assert.equal((await chamar(oficina, "POST", `/agenda/agendamentos/${ids.marcado}/cancelar`)).status, 404);
    // A porta do Perfil Profissional continua só da pessoa.
    assert.equal((await chamar(padaria, "GET", "/profissional/agendamentos")).status, 403);
  });

  it("26 + 27 + 30. reagenda a Ana, depois a Padaria; o histórico conta tudo", async () => {
    assert.equal((await chamar(ana, "POST", `/agendamentos/${ids.marcado}/reagendar`, { inicio: emSaoPaulo("10:30") })).status, 200);
    assert.equal((await chamar(padaria, "POST", `/agenda/agendamentos/${ids.marcado}/reagendar`, { inicio: emSaoPaulo("08:00") })).status, 200);
    const detalhe = detalheAgendamentoSchema.parse((await chamar(padaria, "GET", `/agenda/agendamentos/${ids.marcado}`)).corpo);
    assert.deepEqual(detalhe.historico.map((evento) => [evento.evento, evento.por]), [["confirmado", "cliente"], ["reagendado", "cliente"], ["reagendado", "profissional"]]);
    // O aviso do reagendamento pela cliente também é da Padaria.
    const daPadaria = await ctx.banco.select({ tipo: notificacoes.tipo }).from(notificacoes).where(and(eq(notificacoes.agendamentoId, ids.marcado), eq(notificacoes.identidadeId, empresa.padaria.identidadeId)));
    assert.deepEqual(daPadaria.map((aviso) => aviso.tipo).sort(), ["agendamento_novo", "agendamento_reagendado"]);
  });

  it("32. lembrete para a Ana, com o nome da Padaria (sem Perfil Profissional)", async () => {
    await processarLembretes({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens }, new Date(new Date(emSaoPaulo("08:00")).getTime() - 60 * MINUTO + MINUTO));
    const [aviso] = await ctx.banco.select().from(notificacoes).where(and(eq(notificacoes.agendamentoId, ids.marcado), eq(notificacoes.tipo, "agendamento_lembrete")));
    assert.ok(aviso);
    assert.equal(aviso.identidadeId, ana.identidadeId);
    assert.equal(dadosNotificacaoAgendamentoSchema.parse(aviso.dados).outraParteNome, "Padaria Central");
  });

  it("a Padaria agenda um cliente direto (combinou com a Ana) pela porta da agenda", async () => {
    const resposta = await chamar(padaria, "POST", "/agenda/agendamentos", { idCliente: randomUUID(), clienteIdentidadeId: ana.identidadeId, servicoId: ids.bolo, inicio: emSaoPaulo("11:00") });
    assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
    assert.equal(agendamentoSchema.parse(resposta.corpo).profissional.identidadeId, empresa.padaria.identidadeId);
  });

  it("28 + 29. a Padaria cancela; conclui um passado e marca não comparecimento em outro", async () => {
    assert.equal((await chamar(padaria, "POST", `/agenda/agendamentos/${ids.marcado}/cancelar`)).status, 200);
    const passado = async (horasAtras: number) => {
      const inicio = new Date(Date.now() - horasAtras * 3_600_000);
      inicio.setUTCMinutes(0, 0, 0);
      return gravarAgendamentoDireto(
        ctx.banco,
        { servicoOferecidoId: ids.bolo, clienteIdentidadeId: ana.identidadeId, inicio, fim: new Date(inicio.getTime() + 60 * MINUTO), servicoNome: "Bolo personalizado", atividadeNome: "Encomendas", precoCentavos: 15000, duracaoMinutos: 60, fusoHorario: "America/Sao_Paulo", idCliente: randomUUID() },
        empresa.padaria.identidadeId,
      );
    };
    const [um, outro] = [await passado(30), await passado(54)];
    assert.equal((await chamar(padaria, "POST", `/agenda/agendamentos/${um}/concluir`)).status, 200);
    assert.equal((await chamar(padaria, "POST", `/agenda/agendamentos/${outro}/nao-compareceu`)).status, 200);
    assert.equal((await chamar(junior, "POST", `/agenda/agendamentos/${um}/concluir`)).status, 404, "a pessoal não encerra o da empresa");
  });
});

describe("33–37. capacidades", () => {
  it("33 + 34 + 35. uma capacidade `agenda` por identidade, cada uma com o SEU identidadeId", async () => {
    const daConta = (await contexto(junior)).filter((capacidade) => capacidade.tipo === "agenda");
    const porIdentidade = new Map(daConta.map((capacidade) => [capacidade.tipo === "agenda" ? capacidade.identidadeId : "", capacidade.estado]));
    assert.equal(daConta.length, 3);
    assert.deepEqual(
      [porIdentidade.get(junior.identidadeId), porIdentidade.get(empresa.padaria.identidadeId), porIdentidade.get(empresa.oficina.identidadeId)],
      ["ativa", "ativa", "ativa"],
    );
    // 36 + 37. sem Perfil Profissional, nada de `agenda_profissional`; quem lê só as conhecidas continua lendo.
    assert.ok(!(await contexto(junior)).some((capacidade) => capacidade.tipo === "agenda_profissional"));
    assert.ok(!(await contexto(ana)).some((capacidade) => capacidade.tipo === "agenda"));
  });
});

describe("17 + 42. desativar a agenda da empresa", () => {
  it("some da descoberta e não aceita marcar; o que existe fica administrável; a pessoal não muda; reativar volta", async () => {
    const agenda = await naAgenda(padaria, "POST", "/agenda/desativar");
    assert.deepEqual([agenda.ativa, agenda.atividades.map((atividade) => atividade.nome), agenda.atividades[0]?.servicosOferecidos.length, agenda.atividades[0]?.periodos.length], [false, ["Encomendas"], 1, 1]);
    assert.equal((await chamar(ana, "GET", `/identidades/${empresa.padaria.identidadeId}/agenda`)).status, 404);
    assert.equal((await marcar(ids.bolo, empresa.padaria.identidadeId, emSaoPaulo("10:00", proximaTerca(2)))).status, 404);
    assert.equal((await chamar(padaria, "GET", `/agenda/agendamentos/${ids.marcado}`)).status, 200, "o histórico fica");
    assert.equal((await naAgenda(padaria, "PATCH", "/agenda/configuracao", { janelaMaximaDias: 60 })).janelaMaximaDias, 60, "desativada continua administrável");
    const estados = new Map((await contexto(junior)).flatMap((capacidade) => (capacidade.tipo === "agenda" ? [[capacidade.identidadeId, capacidade.estado] as const] : [])));
    assert.deepEqual([estados.get(empresa.padaria.identidadeId), estados.get(junior.identidadeId)], ["inativa", "ativa"]);
    assert.equal((await lerAgenda(junior))?.ativa, true);
    assert.equal((await naAgenda(padaria, "POST", "/agenda/ativar")).id, ids.agendaPadaria, "reativar = a mesma agenda");
    assert.equal((await chamar(ana, "GET", `/identidades/${empresa.padaria.identidadeId}/agenda`)).status, 200);
  });

  it("banco: uma agenda por identidade, donos coerentes, nenhuma empresa com Perfil Profissional", async () => {
    const linhas = await ctx.banco.select({ id: agendas.id, identidade: agendas.identidadeId, tipo: identidades.tipo }).from(agendas).innerJoin(identidades, eq(identidades.id, agendas.identidadeId)).where(inArray(agendas.id, [ids.agendaPadaria, ids.agendaOficina, ids.agendaJunior]));
    assert.deepEqual(
      linhas.map((linha) => [linha.identidade, linha.tipo]).sort(),
      [
        [empresa.padaria.identidadeId, "empresarial"],
        [empresa.oficina.identidadeId, "empresarial"],
        [junior.identidadeId, "pessoal"],
      ].sort(),
    );
    const perfisDeEmpresa = await ctx.banco.select({ id: perfisProfissionais.id }).from(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [empresa.padaria.identidadeId, empresa.oficina.identidadeId]));
    assert.equal(perfisDeEmpresa.length, 0);
  });
});
