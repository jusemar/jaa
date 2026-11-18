import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { agendamentos, agendas, historicoAgendamento, mensagens, perfisProfissionais } from "@jaa/banco/schema";
import {
  agendaPublicaSchema,
  agendamentoSchema,
  dataLocalDoInstante,
  respostaAgendaDaIdentidadeSchema,
  respostaPerfilProfissionalSchema,
  somarDias,
  type AgendaDaIdentidade,
} from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { apagarAgendamentosDosPerfis } from "./apoio/agendamentos.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * DESATIVAR / REATIVAR a agenda — o único liga/desliga da agenda (`agendas.ativa`), a mesma regra para a
 * agenda pessoal pura (Bia), a do profissional (Lia, com Perfil Profissional) e a da empresa (Padaria,
 * operada pelo Junior). Desativada: clientes não descobrem nem marcam; atividades, serviços, horários,
 * compromissos e histórico ficam; o dono continua com a agenda (consultar, encerrar, configurar) e reativa
 * a MESMA. "Permitir agendamento" de cada atividade é outra coisa e continua valendo.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 4 }, (_, i) => `+553198719400${i}`), prefixoIp: "198.18.194." });
let ana: Pessoa;
let bia: Pessoa;
let lia: Pessoa;
let junior: Pessoa;
let padaria: Pessoa;
let padariaId = "";
const ids = { encomendas: "", festas: "", bolo: "", torta: "", aula: "", corte: "", perfilLia: "", marcado: "", paraCancelar: "" };

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(semanas = 0): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return somarDias(data, semanas * 7);
  }
}
const emSaoPaulo = (hora: string, data = proximaTerca()) => new Date(`${data}T${hora}:00-03:00`).toISOString();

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
const lerAgenda = async (pessoa: Pessoa) => {
  const { agenda } = respostaAgendaDaIdentidadeSchema.parse((await chamar(pessoa, "GET", "/agenda")).corpo);
  assert.ok(agenda);
  return agenda;
};
const publica = (identidadeId: string) => chamar(ana, "GET", `/identidades/${identidadeId}/agenda`);
const marcar = (dona: string, servicoId: string, inicio: string) => chamar(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: dona, servicoId, inicio });
const desativar = (pessoa: Pessoa) => naAgenda(pessoa, "POST", "/agenda/desativar");
const reativar = (pessoa: Pessoa) => naAgenda(pessoa, "POST", "/agenda/ativar");

async function exigirPerfil(pessoa: Pessoa, metodo: "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown) {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.ok(resposta.status < 300, `${caminho}: ${JSON.stringify(resposta.corpo)}`);
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.corpo).perfil;
  assert.ok(perfil);
  return perfil;
}

before(async () => {
  await ctx.iniciar();
  [ana, bia, lia, junior] = await Promise.all([ctx.criarPessoa(0, "ap_ana", "Ana"), ctx.criarPessoa(1, "ap_bia", "Bia"), ctx.criarPessoa(2, "ap_lia", "Lia"), ctx.criarPessoa(3, "ap_junior", "Junior")]);
  const criada = await chamar(junior, "POST", "/empresas", { nome: "Padaria Pausa", nomeUsuario: "ap_padaria", slug: "ap-padaria" });
  assert.equal(criada.status, 201);
  padariaId = String(criada.corpo.identidadeId);
  padaria = como(junior, padariaId);

  // Padaria: Encomendas (aceita) → Bolo e Torta; Festas (NÃO aceita) → serviço próprio.
  await naAgenda(padaria, "POST", "/agenda/ativar");
  let agenda = await naAgenda(padaria, "POST", "/agenda/atividades", { nome: "Encomendas" });
  ids.encomendas = agenda.atividades[0]?.id ?? "";
  agenda = await naAgenda(padaria, "POST", `/agenda/atividades/${ids.encomendas}/servicos`, { nome: "Bolo personalizado", duracaoMinutos: 60, precoCentavos: 15000 });
  ids.bolo = agenda.atividades[0]?.servicosOferecidos[0]?.id ?? "";
  await naAgenda(padaria, "PUT", `/agenda/atividades/${ids.encomendas}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "12:00" }] });
  await naAgenda(padaria, "PATCH", `/agenda/atividades/${ids.encomendas}`, { permiteAgendamento: true });
  agenda = await naAgenda(padaria, "POST", "/agenda/atividades", { nome: "Festas" });
  ids.festas = agenda.atividades.find((atividade) => atividade.nome === "Festas")?.id ?? "";
  agenda = await naAgenda(padaria, "POST", `/agenda/atividades/${ids.festas}/servicos`, { nome: "Festa infantil", duracaoMinutos: 120, precoCentavos: 90000 });
  await naAgenda(padaria, "PUT", `/agenda/atividades/${ids.festas}/horarios`, { periodos: [{ diaSemana: 2, inicio: "13:00", fim: "18:00" }] });
  await naAgenda(padaria, "PATCH", "/agenda/configuracao", { passoHorariosMinutos: 30 });

  // Bia: agenda pessoal pura.
  await naAgenda(bia, "POST", "/agenda/ativar");
  agenda = await naAgenda(bia, "POST", "/agenda/atividades", { nome: "Aulas particulares" });
  const aulas = agenda.atividades[0]?.id ?? "";
  agenda = await naAgenda(bia, "POST", `/agenda/atividades/${aulas}/servicos`, { nome: "Aula", duracaoMinutos: 60, precoCentavos: 8000 });
  ids.aula = agenda.atividades[0]?.servicosOferecidos[0]?.id ?? "";
  await naAgenda(bia, "PUT", `/agenda/atividades/${aulas}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "12:00" }] });
  await naAgenda(bia, "PATCH", `/agenda/atividades/${aulas}`, { permiteAgendamento: true });

  // Lia: profissional (Perfil Profissional ativo, atividade do catálogo).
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
  ids.corte = perfil.atividades[0]?.servicosOferecidos[0]?.id ?? "";
});

after(async () => {
  const todas = [ana, bia, lia, junior].filter(Boolean).map((pessoa) => pessoa.identidadeId).concat(padariaId ? [padariaId] : []);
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

describe("empresa: desativar e reativar", () => {
  it("6. toda agenda ativada começa ativa e pública (com atividade aceitando)", async () => {
    for (const pessoa of [padaria, bia, lia]) assert.equal((await naAgenda(pessoa, "POST", "/agenda/ativar")).ativa, true);
    assert.equal((await publica(padariaId)).status, 200);
  });

  it("Ana marca com a Padaria antes de desativar", async () => {
    await ctx.abrirConversa(ana, "ap_padaria");
    const marcado = await marcar(padariaId, ids.bolo, emSaoPaulo("09:00"));
    assert.equal(marcado.status, 201, JSON.stringify(marcado.corpo));
    ids.marcado = agendamentoSchema.parse(marcado.corpo).id;
  });

  it("7 + 9 + 10 + 11. desativar: atividades, serviços, horários, compromissos e histórico ficam", async () => {
    const antes = await lerAgenda(padaria);
    const historicoAntes = await ctx.banco.select().from(historicoAgendamento).where(eq(historicoAgendamento.agendamentoId, ids.marcado));
    const depois = await desativar(padaria);
    assert.equal(depois.ativa, false);
    assert.deepEqual({ ...depois, ativa: true }, antes);
    const [status] = await ctx.banco.select({ status: agendamentos.status }).from(agendamentos).where(eq(agendamentos.id, ids.marcado));
    assert.equal(status?.status, "confirmado", "nada é cancelado");
    assert.deepEqual(await ctx.banco.select().from(historicoAgendamento).where(eq(historicoAgendamento.agendamentoId, ids.marcado)), historicoAntes);
  });

  it("12. desativada: some da descoberta (o Mensageiro não mostra Agendar) e não aceita marcar", async () => {
    assert.equal((await publica(padariaId)).status, 404);
    assert.equal((await chamar(ana, "GET", `/identidades/${padariaId}/agenda/servicos/${ids.bolo}/disponibilidade?data=${proximaTerca()}`)).status, 404);
    assert.equal((await marcar(padariaId, ids.bolo, emSaoPaulo("10:00"))).status, 404);
  });

  it("13 (dono). desativada, o dono continua com a agenda: consulta, configura e encerra", async () => {
    assert.equal((await chamar(padaria, "GET", `/agenda/agendamentos/${ids.marcado}`)).status, 200);
    assert.equal((await chamar(padaria, "GET", "/agenda/agendamentos?situacao=proximos")).status, 200);
    assert.equal((await chamar(padaria, "GET", `/agenda/dia?data=${proximaTerca()}`)).status, 200);
    assert.equal((await naAgenda(padaria, "PATCH", "/agenda/configuracao", { janelaMaximaDias: 60 })).janelaMaximaDias, 60);
    assert.equal((await chamar(padaria, "POST", `/agenda/agendamentos/${ids.marcado}/cancelar`)).status, 200);
  });

  it("8 + 13 + 14. reativar: a MESMA agenda volta a ser pública e a marcar; a atividade desligada continua desligada", async () => {
    const id = (await lerAgenda(padaria)).id;
    const agenda = await reativar(padaria);
    assert.deepEqual([agenda.id, agenda.ativa], [id, true]);
    assert.deepEqual(agenda.atividades.map((atividade) => [atividade.nome, atividade.permiteAgendamento]), [["Encomendas", true], ["Festas", false]]);
    const servicos = agendaPublicaSchema.parse((await publica(padariaId)).corpo).servicos;
    assert.deepEqual(servicos.map((servico) => servico.atividade.nome), ["Encomendas"], "só a atividade que permite");
    assert.equal((await marcar(padariaId, ids.bolo, emSaoPaulo("09:00", proximaTerca(1)))).status, 201);
  });

  it("a capacidade acompanha (inativa ↔ ativa) e a área Agenda não some do dono", async () => {
    const estadoDaPadaria = async () =>
      ((await chamar(junior, "GET", "/conta/contexto")).corpo as { capacidades: Array<{ tipo: string; identidadeId?: string; estado: string }> }).capacidades.find(
        (capacidade) => capacidade.tipo === "agenda" && capacidade.identidadeId === padariaId,
      )?.estado;
    await desativar(padaria);
    assert.equal(await estadoDaPadaria(), "inativa");
    await reativar(padaria);
    assert.equal(await estadoDaPadaria(), "ativa");
  });
});

describe("profissional e agenda pessoal pura: a MESMA regra", () => {
  it("4 + 5 + 17. Lia (profissional) desativa e reativa; nas duas portas públicas; o Perfil Profissional não muda", async () => {
    assert.equal((await chamar(ana, "GET", `/profissionais/${lia.identidadeId}/agenda`)).status, 200);
    await desativar(lia);
    assert.equal((await publica(lia.identidadeId)).status, 404);
    // A porta do perfil (contrato de sempre: perfil ativo = 200) também respeita: nenhum serviço.
    assert.deepEqual(agendaPublicaSchema.parse((await chamar(ana, "GET", `/profissionais/${lia.identidadeId}/agenda`)).corpo).servicos, []);
    assert.equal((await marcar(lia.identidadeId, ids.corte, emSaoPaulo("14:00"))).status, 404);
    const perfil = respostaPerfilProfissionalSchema.parse((await chamar(lia, "GET", "/profissional/perfil")).corpo).perfil;
    assert.deepEqual([perfil?.situacao, perfil?.atividades[0]?.permiteAgendamento], ["ativo", true]);
    await reativar(lia);
    assert.equal((await marcar(lia.identidadeId, ids.corte, emSaoPaulo("14:00"))).status, 201);
  });

  it("1 + 2 + 3. Bia (pessoal pura) desativa e reativa", async () => {
    await desativar(bia);
    assert.equal((await publica(bia.identidadeId)).status, 404);
    await reativar(bia);
    assert.equal((await marcar(bia.identidadeId, ids.aula, emSaoPaulo("09:00"))).status, 201);
  });

  it("15. desativar uma agenda não afeta outra (nem a pessoal do mesmo dono); ninguém desativa a de quem não opera", async () => {
    await naAgenda(junior, "POST", "/agenda/ativar");
    await desativar(padaria);
    assert.deepEqual([(await lerAgenda(junior)).ativa, (await lerAgenda(bia)).ativa, (await lerAgenda(lia)).ativa], [true, true, true]);
    assert.equal((await publica(bia.identidadeId)).status, 200);
    assert.equal((await chamar(como(bia, padariaId), "POST", "/agenda/ativar")).status, 403);
    assert.equal((await lerAgenda(padaria)).ativa, false);
    await reativar(padaria);
    const [linha] = await ctx.banco.select({ ativa: agendas.ativa }).from(agendas).where(eq(agendas.identidadeId, padariaId));
    assert.equal(linha?.ativa, true);
  });
});
