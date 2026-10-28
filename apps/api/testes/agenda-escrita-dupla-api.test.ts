import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { agendamentos, agendas, bloqueiosAgenda, configuracoesAgenda, perfisProfissionais, servicosOferecidos, servicosPerfil } from "@jaa/banco/schema";
import { agendamentoSchema, dataLocalDoInstante, respostaPerfilProfissionalSchema, somarDias, type PerfilProfissionalDoDono } from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { garantirAgendaDoPerfil } from "../src/features/agendas/repositorios/repositorio-agendas.js";
import { apagarAgendamentosDosPerfis } from "./apoio/agendamentos.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * ESCRITA DUPLA DA AGENDA (pelas rotas de sempre): tudo o que o Perfil Profissional grava leva perfil_id
 * E agenda_id — a agenda da IDENTIDADE do perfil. Lia: ninguém tinha agenda (a dela nasce com o id do
 * perfil). Rui: já tinha uma agenda de id próprio antes do perfil (reutilizada; ids diferentes). Ana marca.
 * Nada visível muda: as respostas são as de sempre.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 4 }, (_, i) => `+553198715200${i}`), prefixoIp: "198.18.152." });
let lia: Pessoa;
let rui: Pessoa;
let ana: Pessoa;
let gil: Pessoa;
const agendaDoRui = randomUUID();
const perfis = { lia: { id: "", corte: "", atividade: "" }, rui: { id: "", corte: "", atividade: "" } };

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return data;
  }
}
const instante = (hora: string) => new Date(`${proximaTerca()}T${hora}:00-03:00`).toISOString();

async function exigir(pessoa: Pessoa, metodo: "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown): Promise<PerfilProfissionalDoDono> {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  assert.ok(resposta.statusCode < 300, `${caminho}: ${resposta.body}`);
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.json()).perfil;
  assert.ok(perfil);
  return perfil;
}

// O caminho completo de sempre: perfil, base, atividade com horário, serviço, regras, bloqueio, área e ativar.
async function profissional(pessoa: Pessoa) {
  await exigir(pessoa, "POST", "/profissional/perfil");
  await exigir(pessoa, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigir(pessoa, "PUT", "/profissional/perfil/base/ponto", { latitude: -19.9191, longitude: -43.9386 });
  let perfil = await exigir(pessoa, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  const atividade = perfil.atividades[0]?.id ?? "";
  await exigir(pessoa, "PUT", `/profissional/perfil/atividades/${atividade}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }] });
  perfil = await exigir(pessoa, "POST", `/profissional/perfil/atividades/${atividade}/servicos`, { nome: "Corte", duracaoMinutos: 60, precoCentavos: 4000 });
  await exigir(pessoa, "PATCH", `/profissional/perfil/atividades/${atividade}/configuracao`, { permiteAgendamento: true });
  await exigir(pessoa, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 0, intervaloMinutos: 0, janelaMaximaDias: 60 });
  await exigir(pessoa, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: somarDias(hoje(), 90) });
  await exigir(pessoa, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  perfil = await exigir(pessoa, "POST", "/profissional/perfil/ativar");
  return { id: perfil.id, atividade, corte: perfil.atividades[0]?.servicosOferecidos[0]?.id ?? "" };
}

async function marcar(cliente: Pessoa, de: Pessoa, servicoId: string, hora: string) {
  const resposta = await ctx.api(cliente, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: de.identidadeId, servicoId, inicio: instante(hora) });
  assert.equal(resposta.statusCode, 201, resposta.body);
  return agendamentoSchema.parse(resposta.json());
}

/** perfil_id e agenda_id de tudo o que o perfil gravou. */
async function donos(perfilId: string) {
  const linhas = await Promise.all([
    ctx.banco.select({ perfil: configuracoesAgenda.perfilId, agenda: configuracoesAgenda.agendaId }).from(configuracoesAgenda).where(eq(configuracoesAgenda.perfilId, perfilId)),
    ctx.banco.select({ perfil: bloqueiosAgenda.perfilId, agenda: bloqueiosAgenda.agendaId }).from(bloqueiosAgenda).where(eq(bloqueiosAgenda.perfilId, perfilId)),
    ctx.banco.select({ perfil: servicosPerfil.perfilId, agenda: servicosPerfil.agendaId }).from(servicosPerfil).where(eq(servicosPerfil.perfilId, perfilId)),
    ctx.banco.select({ perfil: servicosOferecidos.perfilId, agenda: servicosOferecidos.agendaId }).from(servicosOferecidos).where(eq(servicosOferecidos.perfilId, perfilId)),
    ctx.banco.select({ perfil: agendamentos.perfilId, agenda: agendamentos.agendaId }).from(agendamentos).where(eq(agendamentos.perfilId, perfilId)),
  ]);
  return Object.fromEntries(["configuracao", "bloqueio", "atividade", "servico", "agendamento"].map((nome, i) => [nome, linhas[i] ?? []]));
}
const agendasDe = (pessoa: Pessoa) => ctx.banco.select().from(agendas).where(eq(agendas.identidadeId, pessoa.identidadeId));

before(async () => {
  await ctx.iniciar();
  [lia, rui, ana, gil] = await Promise.all([ctx.criarPessoa(0, "ed_lia", "Lia"), ctx.criarPessoa(1, "ed_rui", "Rui"), ctx.criarPessoa(2, "ed_ana", "Ana"), ctx.criarPessoa(3, "ed_gil", "Gil")]);
  // O Rui já tinha uma agenda (como terá quem ativar Agenda sem Perfil Profissional), com fuso próprio.
  await ctx.banco.insert(agendas).values({ id: agendaDoRui, identidadeId: rui.identidadeId, fusoHorario: "America/Manaus" });
  perfis.lia = await profissional(lia);
  perfis.rui = await profissional(rui);
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, [perfis.lia.id, perfis.rui.id].filter(Boolean));
  const todas = [lia, rui, ana, gil].filter(Boolean).map((pessoa) => pessoa.identidadeId);
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, todas));
  await ctx.banco.delete(agendas).where(inArray(agendas.identidadeId, todas));
  await ctx.encerrar();
});

describe("a agenda do perfil", () => {
  it("1 + 2. perfil novo de quem não tinha agenda: a agenda nasce junto, com o id, a identidade e o fuso do perfil", async () => {
    assert.deepEqual(
      (await agendasDe(lia)).map((agenda) => [agenda.id, agenda.fusoHorario, agenda.ativa]),
      [[perfis.lia.id, "America/Sao_Paulo", true]],
    );
  });

  it("3 + 4. quem JÁ tinha agenda: o perfil (id diferente) reutiliza a mesma — sem segunda agenda, sem trocar o fuso dela", async () => {
    assert.notEqual(perfis.rui.id, agendaDoRui);
    assert.deepEqual((await agendasDe(rui)).map((agenda) => [agenda.id, agenda.fusoHorario]), [[agendaDoRui, "America/Manaus"]]);
  });

  it("16. cinco 'criar perfil' simultâneos para a mesma identidade: um perfil, UMA agenda, nenhum erro", async () => {
    const respostas = await Promise.all(Array.from({ length: 5 }, () => ctx.api(gil, "POST", "/profissional/perfil")));
    assert.ok(respostas.every((resposta) => resposta.statusCode < 300), respostas.map((resposta) => resposta.body).join("\n"));
    const doGil = await ctx.banco.select({ id: perfisProfissionais.id }).from(perfisProfissionais).where(eq(perfisProfissionais.identidadeId, gil.identidadeId));
    assert.equal(doGil.length, 1);
    assert.deepEqual((await agendasDe(gil)).map((agenda) => agenda.id), [doGil[0]?.id]);
    // E a garantia direta em paralelo devolve sempre a mesma.
    const ids = await Promise.all(Array.from({ length: 5 }, () => ctx.banco.transaction((transacao) => garantirAgendaDoPerfil(transacao, doGil[0]?.id ?? ""))));
    assert.deepEqual(new Set(ids), new Set([doGil[0]?.id]));
  });
});

describe("escrita dupla: perfil_id E a agenda da identidade", () => {
  it("5–9. configuração, bloqueio, atividade, serviço e agendamento da Lia: perfil = agenda = id do perfil", async () => {
    await marcar(ana, lia, perfis.lia.corte, "10:00");
    const ambos = [{ perfil: perfis.lia.id, agenda: perfis.lia.id }];
    assert.deepEqual(await donos(perfis.lia.id), { configuracao: ambos, bloqueio: ambos, atividade: ambos, servico: ambos, agendamento: ambos });
  });

  it("4 + 5–9. os mesmos do Rui: perfil_id = P e agenda_id = A (a agenda que ele já tinha)", async () => {
    await marcar(ana, rui, perfis.rui.corte, "11:00");
    const ambos = [{ perfil: perfis.rui.id, agenda: agendaDoRui }];
    assert.deepEqual(await donos(perfis.rui.id), { configuracao: ambos, bloqueio: ambos, atividade: ambos, servico: ambos, agendamento: ambos });
  });

  it("reagendar e cancelar não tiram o agendamento da agenda dele", async () => {
    const marcado = await marcar(ana, rui, perfis.rui.corte, "14:00");
    assert.equal((await ctx.api(ana, "POST", `/agendamentos/${marcado.id}/reagendar`, { inicio: instante("15:00") })).statusCode, 200);
    assert.equal((await ctx.api(ana, "POST", `/agendamentos/${marcado.id}/cancelar`)).statusCode, 200);
    const [linha] = await ctx.banco.select({ agenda: agendamentos.agendaId, status: agendamentos.status }).from(agendamentos).where(eq(agendamentos.id, marcado.id));
    assert.deepEqual(linha, { agenda: agendaDoRui, status: "cancelado" });
  });

  it("mudar o fuso do perfil muda o da agenda dele (os dois andam juntos)", async () => {
    await exigir(rui, "PATCH", "/profissional/perfil/preferencias", { fusoHorario: "America/Sao_Paulo" });
    const [perfil] = await ctx.banco.select({ fuso: perfisProfissionais.fusoHorario }).from(perfisProfissionais).where(eq(perfisProfissionais.id, perfis.rui.id));
    assert.deepEqual([perfil?.fuso, (await agendasDe(rui))[0]?.fusoHorario], ["America/Sao_Paulo", "America/Sao_Paulo"]);
    // Outra preferência não mexe no fuso.
    await exigir(rui, "PATCH", "/profissional/perfil/preferencias", { recebeOportunidadesOutrasRegioes: true });
    assert.equal((await agendasDe(rui))[0]?.fusoHorario, "America/Sao_Paulo");
  });
});
