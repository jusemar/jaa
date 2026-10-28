import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { agendamentos, perfisProfissionais } from "@jaa/banco/schema";
import {
  agendaDoDiaSchema,
  agendamentoSchema,
  contextoContaRespostaSchema,
  dataLocalDoInstante,
  respostaPerfilProfissionalSchema,
  resumoMesAgendaSchema,
  somarDias,
  type PerfilProfissionalDoDono,
} from "@jaa/contratos";
import { inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { apagarAgendamentosDosPerfis } from "./apoio/agendamentos.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * ÁREA "AGENDA" do profissional: a capacidade no contexto da conta (navegação) e as leituras do dia e do
 * mês (agendamentos + bloqueios), sempre do PRÓPRIO perfil.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 5 }, (_, i) => `+553198712200${i}`), prefixoIp: "198.18.122." });
let lia: Pessoa;
let rui: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
let caio: Pessoa;
const ids = { atividadeLia: "", corte: "", barba: "", perfilLia: "", perfilRui: "", corteRui: "" };

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return data;
  }
}
const instante = (hora: string, data = proximaTerca()) => new Date(`${data}T${hora}:00-03:00`).toISOString();

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as Record<string, unknown> };
}

async function exigir(pessoa: Pessoa, metodo: "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown): Promise<PerfilProfissionalDoDono> {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.ok(resposta.status < 300, `${caminho}: ${JSON.stringify(resposta.corpo)}`);
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.corpo).perfil;
  assert.ok(perfil);
  return perfil;
}

async function agendar(cliente: Pessoa, profissional: Pessoa, servicoId: string, hora: string) {
  const resposta = await chamar(cliente, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: profissional.identidadeId, servicoId, inicio: instante(hora) });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
  return agendamentoSchema.parse(resposta.corpo);
}

const capacidadeAgenda = async (pessoa: Pessoa) =>
  contextoContaRespostaSchema.parse((await chamar(pessoa, "GET", "/conta/contexto")).corpo).capacidades.find((capacidade) => capacidade.tipo === "agenda_profissional") ?? null;

async function profissional(pessoa: Pessoa, servicos: Array<{ nome: string; duracaoMinutos: number }>, permitir = true) {
  await exigir(pessoa, "POST", "/profissional/perfil");
  await exigir(pessoa, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigir(pessoa, "PUT", "/profissional/perfil/base/ponto", { latitude: -3.1019, longitude: -60.025 });
  let perfil = await exigir(pessoa, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  const atividade = perfil.atividades[0]?.id ?? "";
  await exigir(pessoa, "PUT", `/profissional/perfil/atividades/${atividade}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }] });
  for (const servico of servicos) perfil = await exigir(pessoa, "POST", `/profissional/perfil/atividades/${atividade}/servicos`, { ...servico, precoCentavos: servico.duracaoMinutos === 60 ? 4000 : 2000 });
  if (permitir) await exigir(pessoa, "PATCH", `/profissional/perfil/atividades/${atividade}/configuracao`, { permiteAgendamento: true });
  await exigir(pessoa, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 0, intervaloMinutos: 0 });
  await exigir(pessoa, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  perfil = await exigir(pessoa, "POST", "/profissional/perfil/ativar");
  return { perfil, atividade };
}

const servicoPorNome = (perfil: PerfilProfissionalDoDono, nome: string) => perfil.atividades.flatMap((atividade) => atividade.servicosOferecidos).find((servico) => servico.nome === nome)?.id ?? "";

before(async () => {
  await ctx.iniciar();
  [lia, rui, ana, beto, caio] = await Promise.all([
    ctx.criarPessoa(0, "aa_lia", "Lia"),
    ctx.criarPessoa(1, "aa_rui", "Rui"),
    ctx.criarPessoa(2, "aa_ana", "Ana"),
    ctx.criarPessoa(3, "aa_beto", "Beto"),
    ctx.criarPessoa(4, "aa_caio", "Caio"),
  ]);
  const daLia = await profissional(lia, [
    { nome: "Corte", duracaoMinutos: 60 },
    { nome: "Barba", duracaoMinutos: 30 },
  ]);
  ids.atividadeLia = daLia.atividade;
  ids.corte = servicoPorNome(daLia.perfil, "Corte");
  ids.barba = servicoPorNome(daLia.perfil, "Barba");
  ids.perfilLia = daLia.perfil.id;
  const doRui = await profissional(rui, [{ nome: "Corte", duracaoMinutos: 60 }]);
  ids.corteRui = servicoPorNome(doRui.perfil, "Corte");
  ids.perfilRui = doRui.perfil.id;
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, [ids.perfilLia, ids.perfilRui].filter((id): id is string => Boolean(id)));
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [lia, rui, ana, beto, caio].filter(Boolean).map((p) => p.identidadeId)));
  await ctx.encerrar();
});

describe("capacidade 'agenda_profissional' (navegação)", () => {
  it("pessoa comum não tem; profissional com agendamento permitido tem, ativa", async () => {
    assert.equal(await capacidadeAgenda(caio), null);
    assert.deepEqual(await capacidadeAgenda(lia), { tipo: "agenda_profissional", estado: "ativa", resumo: { proximos: 0 } });
  });

  it("conta os próximos; desligar o agendamento não esconde a Agenda de quem já tem agendamentos", async () => {
    await agendar(ana, lia, ids.corte, "09:00");
    assert.deepEqual((await capacidadeAgenda(lia))?.resumo, { proximos: 1 });
    await exigir(lia, "PATCH", `/profissional/perfil/atividades/${ids.atividadeLia}/configuracao`, { permiteAgendamento: false });
    try {
      assert.deepEqual(await capacidadeAgenda(lia), { tipo: "agenda_profissional", estado: "inativa", resumo: { proximos: 1 } });
    } finally {
      await exigir(lia, "PATCH", `/profissional/perfil/atividades/${ids.atividadeLia}/configuracao`, { permiteAgendamento: true });
    }
  });

  it("perfil profissional sem atividade aceitando agendamento e sem agendamentos: sem Agenda", async () => {
    await profissional(caio, [{ nome: "Corte", duracaoMinutos: 60 }], false);
    assert.equal(await capacidadeAgenda(caio), null);
  });
});

describe("agenda do dia", () => {
  it("sem data = hoje (no fuso do perfil); dia sem nada vem vazio", async () => {
    const corpo = agendaDoDiaSchema.parse((await chamar(lia, "GET", "/profissional/agenda/dia")).corpo);
    assert.deepEqual([corpo.data, corpo.hoje, corpo.fusoHorario], [hoje(), hoje(), "America/Sao_Paulo"]);
  });

  it("agendamentos do dia em ordem (todos os estados), com o cliente; bloqueios com o motivo; nada de outro profissional", async () => {
    const barba = await agendar(beto, lia, ids.barba, "08:00");
    const cancelado = await agendar(beto, lia, ids.barba, "11:00");
    await chamar(beto, "POST", `/agendamentos/${cancelado.id}/cancelar`);
    await agendar(ana, rui, ids.corteRui, "10:00");
    await exigir(lia, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: proximaTerca(), horaInicio: "14:00", horaFim: "16:00", motivo: "Compromisso" });

    const corpo = agendaDoDiaSchema.parse((await chamar(lia, "GET", `/profissional/agenda/dia?data=${proximaTerca()}`)).corpo);
    assert.deepEqual(
      corpo.agendamentos.map((item) => [item.hora, item.servico.nome, item.cliente.nomeExibicao, item.status, item.papel]),
      [
        ["08:00", "Barba", "Beto", "confirmado", "profissional"],
        ["09:00", "Corte", "Ana", "confirmado", "profissional"],
        ["11:00", "Barba", "Beto", "cancelado", "profissional"],
      ],
    );
    assert.equal(corpo.agendamentos[0]?.id, barba.id);
    assert.deepEqual(corpo.bloqueios.map(({ id: _id, ...bloqueio }) => bloqueio), [{ dataInicio: proximaTerca(), dataFim: proximaTerca(), horaInicio: "14:00", horaFim: "16:00", motivo: "Compromisso" }]);

    const doRui = agendaDoDiaSchema.parse((await chamar(rui, "GET", `/profissional/agenda/dia?data=${proximaTerca()}`)).corpo);
    assert.deepEqual(doRui.agendamentos.map((item) => item.cliente.nomeExibicao), ["Ana"]);
    assert.deepEqual(doRui.bloqueios, []);
  });

  it("data inválida → 400; sem perfil profissional → 404; agindo como empresa → 403", async () => {
    assert.equal((await chamar(lia, "GET", "/profissional/agenda/dia?data=2026-02-30")).status, 400);
    const semPerfil = await chamar(beto, "GET", "/profissional/agenda/dia");
    assert.deepEqual([semPerfil.status, semPerfil.corpo.codigo], [404, "AGENDA_NAO_ENCONTRADA"]);
    const empresa = await chamar(rui, "POST", "/empresas", { nome: "Empresa AA", nomeUsuario: "aa_empresa", slug: "aa-empresa" });
    assert.equal((await chamar(como(rui, empresa.corpo.identidadeId as string), "GET", "/profissional/agenda/dia")).status, 403);
  });
});

describe("resumo do mês (calendário)", () => {
  it("conta por dia sem os cancelados e marca dia bloqueado ou bloqueio parcial", async () => {
    const amanhaDaTerca = somarDias(proximaTerca(), 1);
    await exigir(lia, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: amanhaDaTerca, motivo: "Folga" });
    const meses = [...new Set([proximaTerca().slice(0, 7), amanhaDaTerca.slice(0, 7)])];
    const dias = new Map<string, { agendamentos: number; bloqueio: string | null }>();
    for (const mes of meses) {
      const resumo = resumoMesAgendaSchema.parse((await chamar(lia, "GET", `/profissional/agenda/mes?mes=${mes}`)).corpo);
      for (const dia of resumo.dias) dias.set(dia.data, dia);
    }
    assert.deepEqual(dias.get(proximaTerca()), { data: proximaTerca(), agendamentos: 2, bloqueio: "parcial" });
    assert.deepEqual(dias.get(amanhaDaTerca), { data: amanhaDaTerca, agendamentos: 0, bloqueio: "dia" });
    assert.equal((await chamar(lia, "GET", "/profissional/agenda/mes?mes=2026-13")).status, 400);
  });
});
