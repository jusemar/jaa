import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { agendamentos, mensagens, perfisProfissionais } from "@jaa/banco/schema";
import { dataLocalDoInstante, diasParaReagendarSchema, respostaPerfilProfissionalSchema, somarDias, type PerfilProfissionalDoDono } from "@jaa/contratos";
import { and, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { diasParaReagendar, horariosParaReagendar, reagendarAgendamento } from "../src/features/agendamentos/casos-de-uso/gerir-agendamento.js";
import { apagarAgendamentosDosPerfis, gravarAgendamentoDireto } from "./apoio/agendamentos.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * REAGENDAMENTO INTELIGENTE: quem reagenda decide as regras (o profissional sem a antecedência do
 * cliente, todo o resto igual), a consulta e a gravação usam a MESMA regra, o próprio agendamento não
 * ocupa o horário que vai trocar e o calendário (dias) sai do MESMO motor, com a duração CONTRATADA.
 *
 * Lia: Cabeleireiro, terça 08–12 e 14–18, antecedência mínima de 2 h, intervalo 0. Na terça T1 há um
 * bloqueio 14:00–15:00 e o Beto ocupa 11:00–12:00. Os casos de uso recebem `agora` fixo (T1 às 09:00
 * ou 07:00) para a antecedência ser testada sem depender do relógio.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const FUSO = "America/Sao_Paulo";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 4 }, (_, i) => `+553198712900${i}`), prefixoIp: "198.18.129." });
let lia: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
let caio: Pessoa;
const ids = { corte: "", perfil: "" };

function terca(semanasDepois: number): string {
  for (let dias = 3; ; dias += 1) {
    const data = somarDias(dataLocalDoInstante(new Date(), FUSO), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return somarDias(data, semanasDepois * 7);
  }
}
const T1 = () => terca(0);
const T2 = () => terca(1);
const as = (hora: string, data = T1()) => new Date(`${data}T${hora}:00-03:00`);
const comCard = () => ({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens });
const ladoDe = (pessoa: Pessoa, papel: "cliente" | "profissional") => ({ papel, identidadeId: pessoa.identidadeId });

async function exigir(pessoa: Pessoa, metodo: "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown): Promise<PerfilProfissionalDoDono> {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  assert.ok(resposta.statusCode < 300, `${caminho}: ${resposta.body}`);
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.json()).perfil;
  assert.ok(perfil);
  return perfil;
}

// Agendamento gravado direto (com histórico e card, como a confirmação faz). `duracao`: o SNAPSHOT contratado.
async function agendamento(cliente: Pessoa, inicio: Date, duracao = 60, antecedenciaAlteracaoClienteMinutos = 0): Promise<string> {
  return gravarAgendamentoDireto(
    ctx.banco,
    {
      perfilId: ids.perfil,
      servicoOferecidoId: ids.corte,
      clienteIdentidadeId: cliente.identidadeId,
      inicio,
      fim: new Date(inicio.getTime() + duracao * 60_000),
      servicoNome: "Corte",
      atividadeNome: "Cabeleireiro",
      precoCentavos: 4000,
      duracaoMinutos: duracao,
      fusoHorario: FUSO,
      antecedenciaAlteracaoClienteMinutos,
      idCliente: randomUUID(),
    },
    lia.identidadeId,
  );
}

async function horas(pessoa: Pessoa, papel: "cliente" | "profissional", id: string, agora: Date, data = T1()) {
  const resultado = await horariosParaReagendar(ctx.banco, ladoDe(pessoa, papel), id, { data }, agora);
  assert.equal(resultado.tipo, "ok", JSON.stringify(resultado));
  return resultado.tipo === "ok" ? resultado.disponibilidade.horarios.map((horario) => horario.hora) : [];
}

async function dias(pessoa: Pessoa, papel: "cliente" | "profissional", id: string, agora: Date) {
  const datas: string[] = [];
  for (const mes of new Set([T1().slice(0, 7), T2().slice(0, 7)])) {
    const resultado = await diasParaReagendar(ctx.banco, ladoDe(pessoa, papel), id, { mes }, agora);
    assert.equal(resultado.tipo, "ok", JSON.stringify(resultado));
    if (resultado.tipo === "ok") datas.push(...resultado.dias.datas);
  }
  return datas;
}

before(async () => {
  await ctx.iniciar();
  [lia, ana, beto, caio] = await Promise.all([ctx.criarPessoa(0, "ri_lia", "Lia"), ctx.criarPessoa(1, "ri_ana", "Ana"), ctx.criarPessoa(2, "ri_beto", "Beto"), ctx.criarPessoa(3, "ri_caio", "Caio")]);
  await exigir(lia, "POST", "/profissional/perfil");
  await exigir(lia, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigir(lia, "PUT", "/profissional/perfil/base/ponto", { latitude: -3.1019, longitude: -60.025 });
  let perfil = await exigir(lia, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  const atividade = perfil.atividades[0]?.id ?? "";
  await exigir(lia, "PUT", `/profissional/perfil/atividades/${atividade}/horarios`, {
    periodos: [
      { diaSemana: 2, inicio: "08:00", fim: "12:00" },
      { diaSemana: 2, inicio: "14:00", fim: "18:00" },
    ],
  });
  perfil = await exigir(lia, "POST", `/profissional/perfil/atividades/${atividade}/servicos`, { nome: "Corte", duracaoMinutos: 60, precoCentavos: 4000 });
  await exigir(lia, "PATCH", `/profissional/perfil/atividades/${atividade}/configuracao`, { permiteAgendamento: true });
  await exigir(lia, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 120, intervaloMinutos: 0, passoHorariosMinutos: 15 });
  await exigir(lia, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: T1(), horaInicio: "14:00", horaFim: "15:00" });
  await exigir(lia, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  perfil = await exigir(lia, "POST", "/profissional/perfil/ativar");
  ids.perfil = perfil.id;
  ids.corte = perfil.atividades.flatMap((item) => item.servicosOferecidos).find((servico) => servico.nome === "Corte")?.id ?? "";
  // O Beto ocupa 11:00–12:00 da T1: ninguém reagenda por cima dele.
  await agendamento(beto, as("11:00"));
});

// Cada caso começa só com o do Beto: os da Ana (e os cards deles) saem depois de cada um.
afterEach(async () => {
  if (!ana) return;
  const daAna = ctx.banco.select({ id: agendamentos.id }).from(agendamentos).where(and(eq(agendamentos.perfilId, ids.perfil), eq(agendamentos.clienteIdentidadeId, ana.identidadeId)));
  await ctx.banco.delete(mensagens).where(inArray(mensagens.agendamentoId, daAna));
  await ctx.banco.delete(agendamentos).where(and(eq(agendamentos.perfilId, ids.perfil), eq(agendamentos.clienteIdentidadeId, ana.identidadeId)));
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, ids.perfil ? [ids.perfil] : []);
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [lia, ana, beto, caio].filter(Boolean).map((p) => p.identidadeId)));
  await ctx.encerrar();
});

describe("antecedência: só o cliente fica preso a ela", () => {
  it("agora 09:00, antecedência 2 h: o PROFISSIONAL vê 09:00/09:30/10:00; o CLIENTE só a partir das 11:00 (e 11:00 está ocupada)", async () => {
    const id = await agendamento(ana, as("16:00"));
    const agora = as("09:00");
    const doProfissional = await horas(lia, "profissional", id, agora);
    for (const hora of ["09:00", "09:30", "10:00"]) assert.ok(doProfissional.includes(hora), `profissional ${hora}`);
    const doCliente = await horas(ana, "cliente", id, agora);
    for (const hora of ["09:00", "09:30", "10:00", "10:45"]) assert.ok(!doCliente.includes(hora), `cliente ${hora}`);
    assert.equal(doCliente[0], "15:00", "o primeiro do cliente é depois do bloqueio da tarde");
  });

  it("a GRAVAÇÃO usa a mesma regra: o profissional reagenda para 09:30; o cliente, para o mesmo 09:30, é recusado e nada muda", async () => {
    const id = await agendamento(ana, as("16:30"));
    const agora = as("09:00");
    const doCliente = await reagendarAgendamento(comCard(), ladoDe(ana, "cliente"), id, { inicio: as("09:30").toISOString() }, agora);
    assert.equal(doCliente.tipo, "horario-indisponivel");
    const [intacto] = await ctx.banco.select({ inicio: agendamentos.inicio }).from(agendamentos).where(eq(agendamentos.id, id));
    assert.equal(intacto?.inicio.toISOString(), as("16:30").toISOString());

    const doProfissional = await reagendarAgendamento(comCard(), ladoDe(lia, "profissional"), id, { inicio: as("09:30").toISOString() }, agora);
    assert.equal(doProfissional.tipo, "ok", JSON.stringify(doProfissional));
    if (doProfissional.tipo === "ok") {
      assert.equal(doProfissional.detalhe.agendamento.hora, "09:30");
      // O histórico registra quem reagendou e de onde para onde.
      const reagendado = doProfissional.detalhe.historico.find((evento) => evento.evento === "reagendado");
      assert.ok(reagendado, "evento de reagendamento no histórico");
    }
  });

  it("o profissional continua sem passado, conflito, bloqueio ou fora do período", async () => {
    const id = await agendamento(ana, as("17:00"));
    const agora = as("09:00");
    for (const [hora, motivo] of [
      ["08:30", "passado"],
      ["10:30", "cruza o Beto às 11:00"],
      ["14:00", "bloqueio 14–15"],
      ["12:00", "fora do período (12–14 fechado)"],
      ["17:30", "não cabe até 18:00"],
    ] as const) {
      const resultado = await reagendarAgendamento(comCard(), ladoDe(lia, "profissional"), id, { inicio: as(hora).toISOString() }, agora);
      assert.equal(resultado.tipo, "horario-indisponivel", `${hora}: ${motivo}`);
    }
    const doProfissional = await horas(lia, "profissional", id, agora);
    for (const hora of ["08:30", "10:15", "10:30", "14:00", "14:30", "12:00", "17:30"]) assert.ok(!doProfissional.includes(hora), hora);
  });

  it("o próprio agendamento não ocupa o horário que vai trocar; os outros continuam ocupando", async () => {
    const id = await agendamento(ana, as("15:00"));
    const agora = as("07:00");
    const doProfissional = await horas(lia, "profissional", id, agora);
    assert.ok(doProfissional.includes("15:00") && doProfissional.includes("15:15"), "o horário dele mesmo continua oferecido");
    assert.ok(!doProfissional.includes("11:00") && !doProfissional.includes("10:30"), "o do Beto não");
  });
});

describe("prazo do cliente para alterar (não é a antecedência)", () => {
  it("prazo de 24 h vencido: o cliente não ganha horários nem calendário; o profissional sim", async () => {
    const id = await agendamento(ana, as("17:00"), 60, 1440);
    const agora = as("09:00");
    assert.equal((await horariosParaReagendar(ctx.banco, ladoDe(ana, "cliente"), id, { data: T1() }, agora)).tipo, "prazo-encerrado");
    assert.equal((await diasParaReagendar(ctx.banco, ladoDe(ana, "cliente"), id, { mes: T1().slice(0, 7) }, agora)).tipo, "prazo-encerrado");
    assert.equal((await diasParaReagendar(ctx.banco, ladoDe(lia, "profissional"), id, { mes: T1().slice(0, 7) }, agora)).tipo, "ok");
  });
});

describe("dias para reagendar: o calendário do mesmo motor", () => {
  it("só datas com pelo menos um horário, só terças (a grade), e as regras de quem pergunta", async () => {
    const id = await agendamento(ana, as("08:00", T2()));
    const agora = as("07:00");
    const datas = await dias(lia, "profissional", id, agora);
    assert.ok(datas.length > 0 && datas.every((data) => new Date(`${data}T12:00:00Z`).getUTCDay() === 2), JSON.stringify(datas));
    assert.ok(datas.includes(T1()) && datas.includes(T2()));
  });

  it("usa a duração CONTRATADA (snapshot de 4 h, não os 60 min do catálogo): T1 sem 4 h livres some; T2 fica", async () => {
    // Na T1, de manhã o Beto (11–12) corta as 4 h; à tarde, o bloqueio (14–15) também.
    const id = await agendamento(ana, as("08:00", T2()), 240);
    const agora = as("07:00");
    const datas = await dias(lia, "profissional", id, agora);
    assert.ok(!datas.includes(T1()), "T1 não comporta 4 h inteiras");
    assert.ok(datas.includes(T2()), "T2 comporta (o próprio agendamento não conta)");
    const daT1 = await horariosParaReagendar(ctx.banco, ladoDe(lia, "profissional"), id, { data: T1() }, agora);
    assert.ok(daT1.tipo === "ok" && daT1.disponibilidade.horarios.length === 0 && daT1.disponibilidade.duracaoMinutos === 240);
  });

  it("fuso e janela do profissional na resposta; horas em hora LOCAL", async () => {
    const id = await agendamento(ana, as("16:00", T2()));
    const agora = as("07:00");
    const resultado = await diasParaReagendar(ctx.banco, ladoDe(lia, "profissional"), id, { mes: T1().slice(0, 7) }, agora);
    assert.ok(resultado.tipo === "ok");
    if (resultado.tipo !== "ok") return;
    assert.equal(resultado.dias.fusoHorario, FUSO);
    assert.equal(resultado.dias.primeiraData, T1(), "hoje (no fuso do perfil) = o dia do 'agora'");
    assert.equal(resultado.dias.ultimaData, somarDias(T1(), 30), "janela de 30 dias, como sempre (hoje + N)");
    const horarios = await horariosParaReagendar(ctx.banco, ladoDe(lia, "profissional"), id, { data: T1() }, agora);
    assert.ok(horarios.tipo === "ok" && horarios.disponibilidade.horarios[0]?.hora === "08:00" && horarios.disponibilidade.horarios[0].inicio === as("08:00").toISOString());
  });
});

describe("rota GET …/:agendamentoId/dias", () => {
  it("cada lado pela sua rota; terceiro e lado errado = 404; formato do contrato", async () => {
    const id = await agendamento(ana, as("16:00", T2()));
    const mes = T2().slice(0, 7);
    for (const [pessoa, caminho] of [
      [ana, `/agendamentos/${id}/dias?mes=${mes}`],
      [lia, `/profissional/agendamentos/${id}/dias?mes=${mes}`],
    ] as const) {
      const resposta = await ctx.api(pessoa, "GET", caminho);
      assert.equal(resposta.statusCode, 200, resposta.body);
      const lido = diasParaReagendarSchema.parse(resposta.json());
      assert.ok(lido.datas.includes(T2()));
      assert.equal(resposta.headers["cache-control"], "no-store");
    }
    for (const [pessoa, caminho] of [
      [caio, `/agendamentos/${id}/dias?mes=${mes}`],
      [ana, `/profissional/agendamentos/${id}/dias?mes=${mes}`],
    ] as const) {
      assert.equal((await ctx.api(pessoa, "GET", caminho)).statusCode, 404, caminho);
    }
    assert.equal((await ctx.api(ana, "GET", `/agendamentos/${id}/dias?mes=2026-13`)).statusCode, 400);
  });
});
