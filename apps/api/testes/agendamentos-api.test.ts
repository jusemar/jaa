import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { agendamentos, identidades, perfisProfissionais, users } from "@jaa/banco/schema";
import {
  agendamentoSchema,
  dataLocalDoInstante,
  disponibilidadeServicoSchema,
  respostaPerfilProfissionalSchema,
  somarDias,
  type PerfilProfissionalDoDono,
} from "@jaa/contratos";
import { and, eq, inArray, ne } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { apagarAgendamentosDosPerfis, gravarAgendamentoDireto } from "./apoio/agendamentos.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * AGENDAMENTO pela API: confirmação com revalidação total, snapshot, idempotência e — principal —
 * nenhum conflito de horário no PERFIL inteiro, nem com duas confirmações ao mesmo tempo.
 * Lia: Cabeleireiro (Corte 60 min, Barba 30 min) e Mototáxi (Corrida 30 min, sem agendamento), terça
 * 08:00–12:00 e 14:00–18:00, sem antecedência. Rui: outro profissional com a mesma grade.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const MOTOTAXI = "0199b000-0000-7000-8000-000000000012";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 4 }, (_, i) => `+553198711700${i}`), prefixoIp: "198.18.117." });
let lia: Pessoa;
let rui: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
const ids = { cabeleireiro: "", mototaxi: "", corte: "", barba: "", corrida: "", corteRui: "", perfilLia: "", perfilRui: "" };

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return data;
  }
}
// Hora local de São Paulo (UTC−3, sem horário de verão) → instante ISO.
const instante = (hora: string, data = proximaTerca()) => new Date(`${data}T${hora}:00-03:00`).toISOString();

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as Record<string, unknown> };
}

async function exigir(pessoa: Pessoa, metodo: "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown): Promise<PerfilProfissionalDoDono> {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.ok(resposta.status < 300, `${caminho}: ${JSON.stringify(resposta.corpo)}`);
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.corpo).perfil;
  assert.ok(perfil);
  return perfil;
}

function confirmar(cliente: Pessoa, servicoId: string, hora: string, extra: { observacao?: string; idCliente?: string; profissional?: Pessoa; data?: string } = {}) {
  return chamar(cliente, "POST", "/agendamentos", {
    idCliente: extra.idCliente ?? randomUUID(),
    profissionalIdentidadeId: (extra.profissional ?? lia).identidadeId,
    servicoId,
    inicio: instante(hora, extra.data),
    ...(extra.observacao === undefined ? {} : { observacao: extra.observacao }),
  });
}

async function livres(servicoId: string, profissional: Pessoa = lia) {
  const resposta = await chamar(ana, "GET", `/profissionais/${profissional.identidadeId}/agenda/servicos/${servicoId}/disponibilidade?data=${proximaTerca()}`);
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  return disponibilidadeServicoSchema.parse(resposta.corpo).horarios.map((horario) => horario.hora);
}

async function profissional(pessoa: Pessoa, servicos: Array<{ nome: string; duracaoMinutos: number }>) {
  await exigir(pessoa, "POST", "/profissional/perfil");
  await exigir(pessoa, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigir(pessoa, "PUT", "/profissional/perfil/base/ponto", { latitude: -19.9191, longitude: -43.9386 });
  let perfil = await exigir(pessoa, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  const atividade = perfil.atividades.find((item) => item.atividadeId === CABELEIREIRO)?.id ?? "";
  await exigir(pessoa, "PUT", `/profissional/perfil/atividades/${atividade}/horarios`, {
    periodos: [
      { diaSemana: 2, inicio: "08:00", fim: "12:00" },
      { diaSemana: 2, inicio: "14:00", fim: "18:00" },
    ],
  });
  for (const servico of servicos) perfil = await exigir(pessoa, "POST", `/profissional/perfil/atividades/${atividade}/servicos`, { ...servico, precoCentavos: servico.duracaoMinutos === 60 ? 4000 : 2000 });
  await exigir(pessoa, "PATCH", `/profissional/perfil/atividades/${atividade}/configuracao`, { permiteAgendamento: true });
  await exigir(pessoa, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 0, intervaloMinutos: 0 });
  await exigir(pessoa, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  perfil = await exigir(pessoa, "POST", "/profissional/perfil/ativar");
  return { perfil, atividade };
}

const servicoPorNome = (perfil: PerfilProfissionalDoDono, nome: string) => perfil.atividades.flatMap((atividade) => atividade.servicosOferecidos).find((servico) => servico.nome === nome)?.id ?? "";

before(async () => {
  await ctx.iniciar();
  lia = await ctx.criarPessoa(0, "ag_lia", "Lia");
  rui = await ctx.criarPessoa(1, "ag_rui", "Rui");
  ana = await ctx.criarPessoa(2, "ag_ana", "Ana");
  beto = await ctx.criarPessoa(3, "ag_beto", "Beto");
  const daLia = await profissional(lia, [
    { nome: "Corte", duracaoMinutos: 60 },
    { nome: "Barba", duracaoMinutos: 30 },
  ]);
  ids.cabeleireiro = daLia.atividade;
  ids.corte = servicoPorNome(daLia.perfil, "Corte");
  ids.barba = servicoPorNome(daLia.perfil, "Barba");
  ids.perfilLia = daLia.perfil.id;
  let perfil = await exigir(lia, "POST", "/profissional/perfil/atividades", { servicoId: MOTOTAXI });
  ids.mototaxi = perfil.atividades.find((item) => item.atividadeId === MOTOTAXI)?.id ?? "";
  perfil = await exigir(lia, "POST", `/profissional/perfil/atividades/${ids.mototaxi}/servicos`, { nome: "Corrida", precoCentavos: 1000, duracaoMinutos: 30 });
  ids.corrida = servicoPorNome(perfil, "Corrida");
  const doRui = await profissional(rui, [{ nome: "Corte", duracaoMinutos: 60 }]);
  ids.corteRui = servicoPorNome(doRui.perfil, "Corte");
  ids.perfilRui = doRui.perfil.id;
});

after(async () => {
  // Histórico é RESTRICT: os agendamentos saem antes de perfis e identidades.
  await apagarAgendamentosDosPerfis(ctx.banco, [ids.perfilLia, ids.perfilRui].filter((id): id is string => Boolean(id)));
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [lia, rui, ana, beto].filter(Boolean).map((p) => p.identidadeId)));
  await ctx.encerrar();
});

describe("confirmação", () => {
  it("cria o agendamento confirmado com snapshot, horário local e observação; resposta sem dado interno", async () => {
    const resposta = await confirmar(ana, ids.corte, "10:00", { observacao: "  Quero corte baixo.  " });
    assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
    const agendamento = agendamentoSchema.parse(resposta.corpo);
    assert.deepEqual(
      { ...agendamento, id: "x", criadoEm: "x", operacao: undefined },
      {
        id: "x",
        criadoEm: "x",
        status: "confirmado",
        inicio: instante("10:00"),
        fim: instante("11:00"),
        data: proximaTerca(),
        hora: "10:00",
        fusoHorario: "America/Sao_Paulo",
        servico: { nome: "Corte", precoCentavos: 4000, duracaoMinutos: 60 },
        atividade: { nome: "Cabeleireiro" },
        profissional: { identidadeId: lia.identidadeId, nomeExibicao: "Lia", nomeUsuario: "ag_lia" },
        cliente: { identidadeId: ana.identidadeId, nomeExibicao: "Ana", nomeUsuario: "ag_ana" },
        empresa: null,
        observacao: "Quero corte baixo.",
        operacao: undefined,
        papel: "cliente",
        cancelamento: null,
        acoes: ["cancelar", "reagendar"],
        // Política padrão (0): o cliente altera até o horário começar.
        alteracaoClienteAte: { instante: instante("10:00"), ateOInicio: true },
      },
    );
    const texto = JSON.stringify(resposta.corpo);
    for (const interno of ["perfilId", ids.perfilLia, "idCliente", "servicoOferecidoId", ids.cabeleireiro]) assert.equal(texto.includes(interno), false, interno);
  });

  it("o horário reservado some da disponibilidade de TODOS os serviços do perfil, na hora", async () => {
    const corte = await livres(ids.corte);
    assert.deepEqual(corte.filter((hora) => hora < "12:00"), ["08:00", "08:15", "08:30", "08:45", "09:00", "11:00"]);
    const barba = await livres(ids.barba);
    assert.deepEqual(barba.filter((hora) => hora >= "09:00" && hora < "12:00"), ["09:00", "09:15", "09:30", "11:00", "11:15", "11:30"]);
  });

  it("horário já reservado e conflito com OUTRO serviço do mesmo profissional: 409", async () => {
    for (const [servico, hora] of [
      [ids.corte, "10:00"],
      [ids.corte, "09:30"],
      [ids.barba, "10:30"],
      [ids.barba, "09:45"],
    ] as const) {
      const resposta = await confirmar(beto, servico, hora);
      assert.deepEqual([resposta.status, resposta.corpo.codigo], [409, "HORARIO_INDISPONIVEL"], `${hora}`);
    }
  });

  it("horários adjacentes (encostando, sem intervalo) são permitidos", async () => {
    assert.equal((await confirmar(beto, ids.barba, "09:30")).status, 201);
    assert.equal((await confirmar(beto, ids.barba, "11:00")).status, 201);
  });

  it("intervalo entre atendimentos: com 15 min, depois de um atendimento que termina 14:30 o próximo só às 14:45", async () => {
    await exigir(lia, "PATCH", "/profissional/perfil/agenda", { intervaloMinutos: 15 });
    try {
      assert.equal((await confirmar(ana, ids.barba, "14:00")).status, 201);
      assert.deepEqual([(await confirmar(beto, ids.barba, "14:30")).status], [409]);
      assert.equal((await livres(ids.barba)).includes("14:30"), false);
      assert.equal((await confirmar(beto, ids.barba, "14:45")).status, 201);
      // E ANTES: um atendimento que terminaria 13:45+… não cabe; o de 15:15 precisa começar só às 15:30.
      assert.equal((await confirmar(ana, ids.barba, "15:15")).status, 409);
      assert.equal((await confirmar(ana, ids.barba, "15:30")).status, 201);
    } finally {
      await exigir(lia, "PATCH", "/profissional/perfil/agenda", { intervaloMinutos: 0 });
    }
  });

  it("agendamento de outro profissional não interfere", async () => {
    assert.equal((await confirmar(ana, ids.corteRui, "10:00", { profissional: rui })).status, 201);
    assert.ok((await livres(ids.corteRui, rui)).includes("11:00"));
    assert.equal((await livres(ids.corte)).includes("11:00"), false, "11:00 da Lia está ocupado pela Barba do Beto, não pelo Rui");
    assert.ok((await livres(ids.corte)).includes("08:00"));
  });

  it("início que não está na grade de 15 min, fora da janela ou fora do horário de trabalho: 409", async () => {
    assert.equal((await confirmar(ana, ids.corte, "08:07")).status, 409);
    assert.equal((await confirmar(ana, ids.corte, "12:30")).status, 409);
    assert.equal((await confirmar(ana, ids.corte, "17:30")).status, 409); // não cabe até 18:00
    assert.equal((await confirmar(ana, ids.corte, "10:00", { data: somarDias(proximaTerca(), 35) })).status, 409); // além da janela de 30 dias
  });
});

describe("o que mudou entre a consulta e a confirmação", () => {
  it("serviço desativado: 404; reativado volta a aceitar", async () => {
    assert.ok((await livres(ids.barba)).includes("16:00"));
    await exigir(lia, "PATCH", `/profissional/perfil/atividades/${ids.cabeleireiro}/servicos/${ids.barba}`, { ativo: false });
    try {
      assert.deepEqual([(await confirmar(ana, ids.barba, "16:00")).status, (await confirmar(ana, ids.barba, "16:00")).corpo.codigo], [404, "SERVICO_OFERECIDO_NAO_ENCONTRADO"]);
    } finally {
      await exigir(lia, "PATCH", `/profissional/perfil/atividades/${ids.cabeleireiro}/servicos/${ids.barba}`, { ativo: true });
    }
  });

  it("'Permitir agendamento' desligado: 404 (e a atividade que nunca permitiu também)", async () => {
    await exigir(lia, "PATCH", `/profissional/perfil/atividades/${ids.cabeleireiro}/configuracao`, { permiteAgendamento: false });
    try {
      assert.equal((await confirmar(ana, ids.corte, "16:00")).status, 404);
    } finally {
      await exigir(lia, "PATCH", `/profissional/perfil/atividades/${ids.cabeleireiro}/configuracao`, { permiteAgendamento: true });
    }
    assert.equal((await confirmar(ana, ids.corrida, "16:00")).status, 404);
  });

  it("bloqueio criado depois da consulta: 409", async () => {
    assert.ok((await livres(ids.corte)).includes("16:30"));
    const perfil = await exigir(lia, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: proximaTerca(), horaInicio: "17:00", horaFim: "17:15" });
    try {
      assert.deepEqual([(await confirmar(ana, ids.corte, "16:30")).status, (await confirmar(ana, ids.corte, "16:30")).corpo.codigo], [409, "HORARIO_INDISPONIVEL"]);
    } finally {
      for (const bloqueio of perfil.agenda.bloqueios) await ctx.api(lia, "DELETE", `/profissional/perfil/agenda/bloqueios/${bloqueio.id}`);
    }
  });

  it("serviço editado depois: o agendamento guarda o que foi contratado (snapshot)", async () => {
    const tentativa = randomUUID();
    const criado = agendamentoSchema.parse((await confirmar(ana, ids.corte, "08:00", { idCliente: tentativa })).corpo);
    await exigir(lia, "PATCH", `/profissional/perfil/atividades/${ids.cabeleireiro}/servicos/${ids.corte}`, { nome: "Corte premium", precoCentavos: 9900, duracaoMinutos: 45 });
    try {
      const repetido = await confirmar(ana, ids.corte, "08:00", { idCliente: tentativa });
      assert.equal(repetido.status, 200);
      const agendamento = agendamentoSchema.parse(repetido.corpo);
      assert.deepEqual([agendamento.id, agendamento.servico], [criado.id, { nome: "Corte", precoCentavos: 4000, duracaoMinutos: 60 }]);
      const [linha] = await ctx.banco.select().from(agendamentos).where(eq(agendamentos.id, criado.id));
      assert.deepEqual([linha?.servicoNome, linha?.precoCentavos, linha?.duracaoMinutos], ["Corte", 4000, 60]);
    } finally {
      await exigir(lia, "PATCH", `/profissional/perfil/atividades/${ids.cabeleireiro}/servicos/${ids.corte}`, { nome: "Corte", precoCentavos: 4000, duracaoMinutos: 60 });
    }
  });
});

describe("concorrência e idempotência", () => {
  it("dois clientes no MESMO horário ao mesmo tempo: exatamente um agendamento", async () => {
    const respostas = await Promise.all([confirmar(ana, ids.barba, "16:00"), confirmar(beto, ids.barba, "16:00")]);
    assert.deepEqual(respostas.map((resposta) => resposta.status).sort(), [201, 409]);
    const linhas = await ctx.banco
      .select({ id: agendamentos.id })
      .from(agendamentos)
      .where(and(eq(agendamentos.perfilId, ids.perfilLia), eq(agendamentos.inicio, new Date(instante("16:00"))), ne(agendamentos.status, "cancelado")));
    assert.equal(linhas.length, 1);
  });

  it("muitos clientes ao mesmo tempo em serviços DIFERENTES que se cruzam: um só vence", async () => {
    const respostas = await Promise.all([
      confirmar(ana, ids.corte, "16:30"),
      confirmar(beto, ids.barba, "16:45"),
      confirmar(ana, ids.barba, "17:00"),
      confirmar(beto, ids.corte, "16:30"),
    ]);
    assert.equal(respostas.filter((resposta) => resposta.status === 201).length, 1, JSON.stringify(respostas.map((r) => r.status)));
  });

  it("o BANCO recusa conflito mesmo sem a API: duas gravações diretas simultâneas, uma falha", async () => {
    const base = { perfilId: ids.perfilRui, servicoOferecidoId: ids.corteRui, servicoNome: "Corte", atividadeNome: "Cabeleireiro", precoCentavos: 4000, duracaoMinutos: 60, fusoHorario: "America/Sao_Paulo" };
    const gravar = (cliente: Pessoa, hora: string) =>
      gravarAgendamentoDireto(ctx.banco, { ...base, clienteIdentidadeId: cliente.identidadeId, idCliente: randomUUID(), inicio: new Date(instante(hora)), fim: new Date(new Date(instante(hora)).getTime() + 3_600_000) }, rui.identidadeId);
    const resultados = await Promise.allSettled([gravar(ana, "15:00"), gravar(beto, "15:30")]);
    assert.deepEqual(resultados.map((resultado) => resultado.status).sort(), ["fulfilled", "rejected"]);
    const falha = resultados.find((resultado) => resultado.status === "rejected");
    assert.match(String((falha as PromiseRejectedResult).reason?.cause?.constraint ?? (falha as PromiseRejectedResult).reason), /agendamentos_sem_conflito/);
  });

  it("duplo clique e retry com a mesma tentativa: um agendamento só, o mesmo devolvido", async () => {
    const tentativa = randomUUID();
    const [um, dois] = await Promise.all([confirmar(ana, ids.barba, "17:30", { idCliente: tentativa }), confirmar(ana, ids.barba, "17:30", { idCliente: tentativa })]);
    assert.deepEqual([um.status, dois.status].sort(), [200, 201]);
    assert.equal(um.corpo.id, dois.corpo.id);
    const retry = await confirmar(ana, ids.barba, "17:30", { idCliente: tentativa });
    assert.deepEqual([retry.status, retry.corpo.id], [200, um.corpo.id]);
    assert.equal((await ctx.banco.select().from(agendamentos).where(eq(agendamentos.idCliente, tentativa))).length, 1);
    // A mesma tentativa com outro horário não é repetição.
    const outra = await confirmar(ana, ids.barba, "08:30", { idCliente: tentativa });
    assert.deepEqual([outra.status, outra.corpo.codigo], [409, "ID_CLIENTE_REUTILIZADO"]);
  });
});

describe("estados, conta e histórico", () => {
  it("cancelado não prende o horário (a disponibilidade e a confirmação voltam a aceitar)", async () => {
    const criado = agendamentoSchema.parse((await confirmar(ana, ids.corte, "08:30", { data: somarDias(proximaTerca(), 7) })).corpo);
    assert.equal((await chamar(ana, "POST", `/agendamentos/${criado.id}/cancelar`)).status, 200);
    assert.equal((await confirmar(beto, ids.corte, "08:30", { data: somarDias(proximaTerca(), 7) })).status, 201);
  });

  it("visitante não confirma (CONTA_NECESSARIA); sem sessão, 401; consigo mesmo, 400", async () => {
    const anonimo: Pessoa = { cookie: "", identidadeId: "", nomeExibicao: "", ip: "198.18.117.60" };
    const criado = await ctx.api({ ...anonimo, ip: "198.18.117.61" }, "POST", "/visitantes", {});
    assert.equal(criado.statusCode, 201);
    const cookie = criado.cookies.find((item) => item.name === "better-auth.session_token");
    const visitanteId = (criado.json() as { identidadeId: string }).identidadeId;
    const visitante: Pessoa = { cookie: `${cookie?.name}=${cookie?.value}`, identidadeId: visitanteId, nomeExibicao: "Visitante", ip: "198.18.117.61" };
    try {
      const resposta = await confirmar(visitante, ids.corte, "14:00");
      assert.deepEqual([resposta.status, resposta.corpo.codigo], [403, "CONTA_NECESSARIA"]);
      assert.equal((await confirmar(anonimo, ids.corte, "14:00")).status, 401);
    } finally {
      const [dona] = await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, visitanteId));
      if (dona?.usuarioId) {
        await ctx.banco.delete(identidades).where(eq(identidades.usuarioId, dona.usuarioId));
        await ctx.banco.delete(users).where(eq(users.id, dona.usuarioId));
      }
    }
    const proprio = await confirmar(lia, ids.corte, "14:00");
    assert.deepEqual([proprio.status, proprio.corpo.codigo], [400, "DADOS_INVALIDOS"]);
  });

  it("o cliente não escolhe preço, duração, perfil nem status: campo extra é recusado", async () => {
    const resposta = await chamar(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.corte, inicio: instante("14:00"), precoCentavos: 1, status: "concluido" });
    assert.equal(resposta.status, 400);
    const longa = await confirmar(ana, ids.corte, "14:00", { observacao: "x".repeat(501) });
    assert.equal(longa.status, 400);
  });

  it("serviço ou atividade com agendamento não é apagado (o histórico fica): 409, desativar continua possível", async () => {
    const servico = await chamar(lia, "DELETE", `/profissional/perfil/atividades/${ids.cabeleireiro}/servicos/${ids.corte}`);
    assert.deepEqual([servico.status, servico.corpo.codigo], [409, "SERVICO_COM_AGENDAMENTOS"]);
    const atividade = await chamar(lia, "DELETE", `/profissional/perfil/atividades/${ids.cabeleireiro}`);
    assert.deepEqual([atividade.status, atividade.corpo.codigo], [409, "ATIVIDADE_COM_AGENDAMENTOS"]);
  });
});
