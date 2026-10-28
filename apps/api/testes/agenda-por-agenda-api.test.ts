import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { agendamentos, agendas, perfisProfissionais } from "@jaa/banco/schema";
import {
  agendaDoDiaSchema,
  agendaPublicaSchema,
  agendamentoSchema,
  contextoContaSchema,
  dataLocalDoInstante,
  diasDisponiveisServicoSchema,
  diasParaReagendarSchema,
  disponibilidadeServicoSchema,
  listaAgendamentosPaginadaSchema,
  respostaPerfilProfissionalSchema,
  resumoMesAgendaSchema,
  somarDias,
  type PerfilProfissionalDoDono,
} from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { apagarAgendamentosDosPerfis, gravarAgendamentoDireto } from "./apoio/agendamentos.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * O MOTOR E AS LEITURAS PELA AGENDA (agenda_id), com as rotas de sempre.
 * - Lia: agenda = perfil (o caso de todo mundo hoje), São Paulo; regras padrão (passo 15, sem intervalo).
 * - Rui: a agenda (A) existia ANTES do perfil (P ≠ A) e está em MANAUS, enquanto o perfil ficou no fuso
 *   padrão (São Paulo). Regras próprias: passo 30, intervalo 15 e um dia bloqueado. Se alguma leitura
 *   ainda usasse perfil_id (ou "agenda.id = perfil.id"), não acharia a configuração, os bloqueios, as
 *   ocupações nem o fuso dele — e os números abaixo não bateriam.
 * Grade de ambos: terça 08:00–12:00 (hora LOCAL de cada agenda); serviço de 60 min. Ana marca.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 3 }, (_, i) => `+553198716200${i}`), prefixoIp: "198.18.162." });
let lia: Pessoa;
let rui: Pessoa;
let ana: Pessoa;
const agendaDoRui = randomUUID();
const perfis = { lia: { id: "", corte: "" }, rui: { id: "", corte: "" } };

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(semanas = 0): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return somarDias(data, semanas * 7);
  }
}
const TERCA = () => proximaTerca();
// Terça bloqueada do Rui (dia inteiro).
const BLOQUEADA = () => proximaTerca(1);
const emSaoPaulo = (hora: string, data = TERCA()) => new Date(`${data}T${hora}:00-03:00`).toISOString();
const emManaus = (hora: string, data = TERCA()) => new Date(`${data}T${hora}:00-04:00`).toISOString();
const passos = (de: string, ate: string, minutos: number) => {
  const lista: string[] = [];
  const paraMinuto = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
  for (let minuto = paraMinuto(de); minuto <= paraMinuto(ate); minuto += minutos) lista.push(`${String(Math.floor(minuto / 60)).padStart(2, "0")}:${String(minuto % 60).padStart(2, "0")}`);
  return lista;
};

async function exigir(pessoa: Pessoa, metodo: "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown): Promise<PerfilProfissionalDoDono> {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  assert.ok(resposta.statusCode < 300, `${caminho}: ${resposta.body}`);
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.json()).perfil;
  assert.ok(perfil);
  return perfil;
}

// As rotas públicas da agenda são lidas pela Ana (qualquer um vê o mesmo).
async function ler<T>(pessoa: Pessoa, caminho: string, schema: { parse: (valor: unknown) => T }): Promise<T> {
  const resposta = await ctx.api(pessoa, "GET", caminho);
  assert.equal(resposta.statusCode, 200, `${caminho}: ${resposta.body}`);
  return schema.parse(resposta.json());
}

async function profissional(pessoa: Pessoa, regras: Record<string, number>) {
  await exigir(pessoa, "POST", "/profissional/perfil");
  await exigir(pessoa, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigir(pessoa, "PUT", "/profissional/perfil/base/ponto", { latitude: -19.9191, longitude: -43.9386 });
  let perfil = await exigir(pessoa, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  const atividade = perfil.atividades[0]?.id ?? "";
  await exigir(pessoa, "PUT", `/profissional/perfil/atividades/${atividade}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "12:00" }] });
  perfil = await exigir(pessoa, "POST", `/profissional/perfil/atividades/${atividade}/servicos`, { nome: "Corte", duracaoMinutos: 60, precoCentavos: 4000 });
  await exigir(pessoa, "PATCH", `/profissional/perfil/atividades/${atividade}/configuracao`, { permiteAgendamento: true });
  await exigir(pessoa, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 0, janelaMaximaDias: 60, ...regras });
  await exigir(pessoa, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  perfil = await exigir(pessoa, "POST", "/profissional/perfil/ativar");
  return { id: perfil.id, corte: perfil.atividades[0]?.servicosOferecidos[0]?.id ?? "" };
}

async function marcar(de: Pessoa, servicoId: string, inicio: string) {
  const resposta = await ctx.api(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: de.identidadeId, servicoId, inicio });
  assert.equal(resposta.statusCode, 201, resposta.body);
  return agendamentoSchema.parse(resposta.json());
}

const publicos = async (de: Pessoa, servicoId: string, data = TERCA()) =>
  (await ler(ana, `/profissionais/${de.identidadeId}/agenda/servicos/${servicoId}/disponibilidade?data=${data}`, disponibilidadeServicoSchema)).horarios.map((horario) => horario.inicio);

let agendamentoDaAna = "";

before(async () => {
  await ctx.iniciar();
  [lia, rui, ana] = await Promise.all([ctx.criarPessoa(0, "pa_lia2", "Lia"), ctx.criarPessoa(1, "pa_rui2", "Rui"), ctx.criarPessoa(2, "pa_ana2", "Ana")]);
  await ctx.banco.insert(agendas).values({ id: agendaDoRui, identidadeId: rui.identidadeId, fusoHorario: "America/Manaus" });
  perfis.lia = await profissional(lia, { intervaloMinutos: 0 });
  perfis.rui = await profissional(rui, { intervaloMinutos: 15, passoHorariosMinutos: 30 });
  await exigir(rui, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: BLOQUEADA(), motivo: "Folga" });
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, [perfis.lia.id, perfis.rui.id].filter(Boolean));
  const todas = [lia, rui, ana].filter(Boolean).map((pessoa) => pessoa.identidadeId);
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, todas));
  await ctx.banco.delete(agendas).where(inArray(agendas.identidadeId, todas));
  await ctx.encerrar();
});

describe("o cenário", () => {
  it("2 + 18. Rui: agenda A ≠ perfil P, e o fuso da agenda (Manaus) diverge do do perfil (São Paulo)", async () => {
    assert.notEqual(perfis.rui.id, agendaDoRui);
    const [perfil] = await ctx.banco.select({ fuso: perfisProfissionais.fusoHorario }).from(perfisProfissionais).where(eq(perfisProfissionais.id, perfis.rui.id));
    const [agenda] = await ctx.banco.select({ fuso: agendas.fusoHorario }).from(agendas).where(eq(agendas.id, agendaDoRui));
    assert.deepEqual([perfil?.fuso, agenda?.fuso], ["America/Sao_Paulo", "America/Manaus"]);
  });
});

describe("disponibilidade pela agenda", () => {
  it("1 + 9. Lia (agenda = perfil): os mesmos horários de sempre — de 15 em 15, 08:00–11:00 de São Paulo", async () => {
    assert.deepEqual(await publicos(lia, perfis.lia.corte), passos("08:00", "11:00", 15).map((hora) => emSaoPaulo(hora)));
  });

  it("2 + 3 + 5 + 18. Rui (A ≠ P): passo 30 da configuração DELE e horas de MANAUS (o fuso da agenda vence o do perfil)", async () => {
    const agenda = await ler(ana, `/profissionais/${rui.identidadeId}/agenda`, agendaPublicaSchema);
    assert.equal(agenda.fusoHorario, "America/Manaus");
    assert.deepEqual(agenda.servicos.map((servico) => servico.id), [perfis.rui.corte], "o serviço da agenda dele");
    assert.deepEqual(await publicos(rui, perfis.rui.corte), passos("08:00", "11:00", 30).map((hora) => emManaus(hora)));
  });

  it("4 + 10. o bloqueio da agenda do Rui zera a terça seguinte; os dias do mês não a trazem", async () => {
    assert.deepEqual(await publicos(rui, perfis.rui.corte, BLOQUEADA()), []);
    const mes = BLOQUEADA().slice(0, 7);
    const { datas, fusoHorario } = await ler(ana, `/profissionais/${rui.identidadeId}/agenda/servicos/${perfis.rui.corte}/dias?mes=${mes}`, diasDisponiveisServicoSchema);
    assert.equal(fusoHorario, "America/Manaus");
    assert.ok(!datas.includes(BLOQUEADA()));
    if (TERCA().startsWith(mes)) assert.ok(datas.includes(TERCA()));
  });

  it("6 + 7. agendamento da Lia às 12:00Z NÃO ocupa a agenda do Rui (08:00 de Manaus é o mesmo instante e continua livre)", async () => {
    await marcar(lia, perfis.lia.corte, emSaoPaulo("09:00"));
    assert.equal(emSaoPaulo("09:00"), emManaus("08:00"));
    assert.ok((await publicos(rui, perfis.rui.corte)).includes(emManaus("08:00")));
    assert.ok(!(await publicos(lia, perfis.lia.corte)).includes(emSaoPaulo("09:00")), "na agenda da Lia, ocupa");
  });

  it("6 + 8. agendamento na agenda do Rui ocupa a agenda dele com o INTERVALO dele (15 min antes e depois)", async () => {
    const marcado = await marcar(rui, perfis.rui.corte, emManaus("09:00"));
    agendamentoDaAna = marcado.id;
    // 09:00–10:00 + 15: 08:00…10:00 saem (encostariam no intervalo); 10:30 e 11:00 ficam.
    assert.deepEqual(await publicos(rui, perfis.rui.corte), ["10:30", "11:00"].map((hora) => emManaus(hora)));
    // Snapshot do novo agendamento: o fuso da AGENDA (a hora é a de Manaus).
    assert.deepEqual([marcado.fusoHorario, marcado.hora], ["America/Manaus", "09:00"]);
    const [linha] = await ctx.banco.select({ agenda: agendamentos.agendaId, perfil: agendamentos.perfilId }).from(agendamentos).where(eq(agendamentos.id, marcado.id));
    assert.deepEqual(linha, { agenda: agendaDoRui, perfil: perfis.rui.id });
  });

  it("o horário da agenda é recusado na confirmação pelo motor da agenda (mesmo instante, outro cliente)", async () => {
    const resposta = await ctx.api(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: rui.identidadeId, servicoId: perfis.rui.corte, inicio: emManaus("09:30") });
    assert.equal(resposta.statusCode, 409, resposta.body);
  });
});

describe("a Agenda do Rui (área do profissional)", () => {
  it("11. Hoje/dia: agendamentos e bloqueios da agenda dele, no fuso dela", async () => {
    const dia = await ler(rui, `/profissional/agenda/dia?data=${TERCA()}`, agendaDoDiaSchema);
    assert.equal(dia.fusoHorario, "America/Manaus");
    assert.deepEqual(dia.agendamentos.map((item) => [item.id, item.hora]), [[agendamentoDaAna, "09:00"]]);
    const bloqueado = await ler(rui, `/profissional/agenda/dia?data=${BLOQUEADA()}`, agendaDoDiaSchema);
    assert.deepEqual(bloqueado.bloqueios.map((bloqueio) => [bloqueio.dataInicio, bloqueio.motivo]), [[BLOQUEADA(), "Folga"]]);
    assert.equal(dia.hoje, dataLocalDoInstante(new Date(), "America/Manaus"));
  });

  it("14. mês: a contagem e o bloqueio são os da agenda dele", async () => {
    const resumo = await ler(rui, `/profissional/agenda/mes?mes=${TERCA().slice(0, 7)}`, resumoMesAgendaSchema);
    assert.equal(resumo.dias.find((dia) => dia.data === TERCA())?.agendamentos, 1);
    const doBloqueio = await ler(rui, `/profissional/agenda/mes?mes=${BLOQUEADA().slice(0, 7)}`, resumoMesAgendaSchema);
    assert.equal(doBloqueio.dias.find((dia) => dia.data === BLOQUEADA())?.bloqueio, "dia");
  });

  it("12 + 13 + 15. Próximos e Histórico pela agenda, com a ordem e a paginação de sempre", async () => {
    const inicio = new Date(Date.now() - 30 * 3_600_000);
    inicio.setUTCMinutes(0, 0, 0);
    await gravarAgendamentoDireto(
      ctx.banco,
      { perfilId: perfis.rui.id, servicoOferecidoId: perfis.rui.corte, clienteIdentidadeId: ana.identidadeId, inicio, fim: new Date(inicio.getTime() + 3_600_000), servicoNome: "Corte", atividadeNome: "Cabeleireiro", precoCentavos: 4000, duracaoMinutos: 60, fusoHorario: "America/Manaus", idCliente: randomUUID() },
      rui.identidadeId,
    );
    const proximos = await ler(rui, "/profissional/agendamentos?situacao=proximos&porPagina=10&ordem=desc", listaAgendamentosPaginadaSchema);
    assert.deepEqual([proximos.total, proximos.itens.map((item) => item.id)], [1, [agendamentoDaAna]]);
    const historico = await ler(rui, "/profissional/agendamentos?situacao=anteriores&porPagina=10&ordem=desc", listaAgendamentosPaginadaSchema);
    assert.deepEqual([historico.total, historico.totalPaginas, historico.itens.length], [1, 1, 1]);
    // A Lia só vê o dela.
    const daLia = await ler(lia, "/profissional/agendamentos?situacao=proximos&porPagina=10", listaAgendamentosPaginadaSchema);
    assert.equal(daLia.total, 1);
    assert.notEqual(daLia.itens[0]?.id, agendamentoDaAna);
  });

  it("capacidade agenda_profissional: o resumo é o da agenda dele", async () => {
    const contexto = await ler(rui, "/conta/contexto", contextoContaSchema);
    const agenda = contexto.capacidades.find((capacidade) => capacidade.tipo === "agenda_profissional");
    assert.deepEqual([agenda?.estado, (agenda as { resumo?: { proximos?: number } } | undefined)?.resumo?.proximos], ["ativa", 1]);
  });
});

describe("reagendar pela agenda", () => {
  it("16. cliente: dias e horários sem contar o próprio agendamento, no fuso da agenda; reagenda e fica na mesma agenda", async () => {
    const { horarios, fusoHorario } = await ler(ana, `/agendamentos/${agendamentoDaAna}/horarios?data=${TERCA()}`, disponibilidadeServicoSchema);
    assert.equal(fusoHorario, "America/Manaus");
    assert.deepEqual(horarios.map((horario) => horario.inicio), passos("08:00", "11:00", 30).map((hora) => emManaus(hora)), "o próprio não ocupa");
    const dias = await ler(ana, `/agendamentos/${agendamentoDaAna}/dias?mes=${BLOQUEADA().slice(0, 7)}`, diasParaReagendarSchema);
    assert.ok(!dias.datas.includes(BLOQUEADA()));
    assert.equal((await ctx.api(ana, "POST", `/agendamentos/${agendamentoDaAna}/reagendar`, { inicio: emManaus("11:00") })).statusCode, 200);
    const [linha] = await ctx.banco.select({ agenda: agendamentos.agendaId, inicio: agendamentos.inicio }).from(agendamentos).where(eq(agendamentos.id, agendamentoDaAna));
    assert.deepEqual([linha?.agenda, linha?.inicio.toISOString()], [agendaDoRui, emManaus("11:00")]);
  });

  it("17. profissional: os mesmos horários pelas regras dele (sem antecedência), e reagenda", async () => {
    const { horarios } = await ler(rui, `/profissional/agendamentos/${agendamentoDaAna}/horarios?data=${TERCA()}`, disponibilidadeServicoSchema);
    assert.deepEqual(horarios.map((horario) => horario.inicio), passos("08:00", "11:00", 30).map((hora) => emManaus(hora)));
    assert.equal((await ctx.api(rui, "POST", `/profissional/agendamentos/${agendamentoDaAna}/reagendar`, { inicio: emManaus("08:00") })).statusCode, 200);
    assert.deepEqual(await publicos(rui, perfis.rui.corte), ["09:30", "10:00", "10:30", "11:00"].map((hora) => emManaus(hora)));
  });
});
