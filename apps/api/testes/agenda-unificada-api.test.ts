import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { agendamentos, agendas, mensagens, notificacoes } from "@jaa/banco/schema";
import { agendaEquipeSchema, agendamentoSchema, dataLocalDoInstante, detalheVinculoSchema, listaAgendamentosPaginadaSchema, listaVinculosSchema, respostaAgendaDaIdentidadeSchema, somarDias, type Agendamento } from "@jaa/contratos";
import { inArray } from "drizzle-orm";
import type { EventoDominioMensagens } from "../src/features/mensagens/lib/eventos-mensagens.js";
import { apagarVinculosDasEmpresas } from "./apoio/equipe.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * AGENDA UNIFICADA DA EMPRESA (2026-11-29): a Barbearia (de Dora) tem João na equipe e também um atendimento DIRETO
 * na agenda dela. Prova, no servidor: a agenda e as listas da empresa trazem os dois — os da equipe por profissional e
 * os diretos à parte (papel de quem administra) —, nunca o atendimento PRÓPRIO do João (só "Indisponível"); o mês
 * inteiro numa consulta; o evento efêmero `agenda-atualizada` vai só para quem administra; a regra nova de recebimento
 * vale também no convite; e a foto da outra parte vem no vínculo (campo novo, decidido no servidor).
 */
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 4 }, (_, i) => `+553198760600${i}`), prefixoIp: "198.18.222." });
let joao: Pessoa;
let dora: Pessoa;
let lia: Pessoa;
let beto: Pessoa;
let barbearia: Pessoa;
const empresa = { id: "", identidadeId: "" };
const ids = { vinculo: "", ofertaCorte: "", barbaPropria: "", direto: "" };
const marcados = { daEquipe: "", direto: "", proprio: "" };

const FUSO = "America/Sao_Paulo";
const hoje = () => dataLocalDoInstante(new Date(), FUSO);
function proximaTerca(): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return data;
  }
}
const as = (hora: string) => new Date(`${proximaTerca()}T${hora}:00-03:00`).toISOString();

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as Record<string, unknown> };
}
async function ok<T>(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown): Promise<T> {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.ok([200, 201].includes(resposta.status), `${metodo} ${caminho}: ${resposta.status} ${JSON.stringify(resposta.corpo)}`);
  return resposta.corpo as T;
}

async function servicoNaAgenda(pessoa: Pessoa, atividade: string, nome: string, agendavel: boolean) {
  await chamar(pessoa, "POST", "/agenda/ativar");
  let agenda = respostaAgendaDaIdentidadeSchema.parse((await chamar(pessoa, "POST", "/agenda/atividades", { nome: atividade })).corpo).agenda;
  const atividadeId = agenda?.atividades.find((item) => item.nome === atividade)?.id ?? "";
  agenda = respostaAgendaDaIdentidadeSchema.parse((await chamar(pessoa, "POST", `/agenda/atividades/${atividadeId}/servicos`, { nome, duracaoMinutos: 30, precoCentavos: 4000 })).corpo).agenda;
  if (agendavel) {
    await chamar(pessoa, "PUT", `/agenda/atividades/${atividadeId}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "12:00" }] });
    await chamar(pessoa, "PATCH", `/agenda/atividades/${atividadeId}`, { permiteAgendamento: true });
  }
  return agenda?.atividades.find((item) => item.id === atividadeId)?.servicosOferecidos.find((servico) => servico.nome === nome)?.id ?? "";
}

before(async () => {
  await ctx.iniciar();
  [joao, dora, lia, beto] = await Promise.all([ctx.criarPessoa(0, "au_joao", "João"), ctx.criarPessoa(1, "au_dora", "Dora"), ctx.criarPessoa(2, "au_lia", "Lia"), ctx.criarPessoa(3, "au_beto", "Beto")]);
  const criada = await chamar(dora, "POST", "/empresas", { nome: "Barbearia Unificada", nomeUsuario: "au_barbearia", slug: "au-barbearia" });
  assert.equal(criada.status, 201, JSON.stringify(criada.corpo));
  empresa.id = String(criada.corpo.id);
  empresa.identidadeId = String(criada.corpo.identidadeId);
  assert.equal((await chamar(dora, "PUT", `/empresas/${empresa.id}/capacidades/equipe`, { ativa: true })).status, 200);
  barbearia = como(dora, empresa.identidadeId);
  const corte = await servicoNaAgenda(barbearia, "Cabelo", "Corte masculino", false);
  ids.direto = await servicoNaAgenda(barbearia, "Atendimento da casa", "Sobrancelha", true);
  ids.barbaPropria = await servicoNaAgenda(joao, "Atendimento próprio", "Barba", true);
  const convite = detalheVinculoSchema.parse(
    await ok(dora, "POST", `/empresas/${empresa.id}/equipe/vinculos`, {
      nomeUsuario: "au_joao",
      modelo: "empresa",
      servicos: [{ servicoId: corte, precoCentavos: 4000, duracaoMinutos: 30 }],
      periodos: [{ diaSemana: 2, inicio: "13:00", fim: "18:00" }],
      financeiro: { comissao: { tipo: "percentual", percentualBp: 4000 }, desconto: { quem: "ambos", limitePercentualBp: 0 }, periodicidade: "mensal" },
    }),
  );
  ids.vinculo = convite.vinculo.id;
  const aceito = detalheVinculoSchema.parse(await ok(joao, "POST", `/vinculos/${ids.vinculo}/aceitar`, { propostaId: convite.vinculo.pendente?.id }));
  assert.equal(aceito.vinculo.vigente?.financeiro?.recebedor, "empresa", "convite sem recebedor: a empresa recebe");
  ids.ofertaCorte = aceito.vinculo.vigente?.servicos[0]?.id ?? "";

  // Um atendimento DA EQUIPE (João pela barbearia), um DIRETO da barbearia e um PRÓPRIO do João (fora da empresa).
  marcados.daEquipe = agendamentoSchema.parse(await ok(dora, "POST", `/empresas/${empresa.id}/equipe/agendamentos`, { idCliente: randomUUID(), ofertaId: ids.ofertaCorte, inicio: as("14:00"), clienteIdentidadeId: lia.identidadeId })).id;
  marcados.direto = agendamentoSchema.parse(await ok(barbearia, "POST", "/agenda/agendamentos", { idCliente: randomUUID(), servicoId: ids.direto, inicio: as("09:00"), clienteExterno: { nome: "Cliente da casa" } })).id;
  marcados.proprio = agendamentoSchema.parse(await ok(joao, "POST", "/agenda/agendamentos", { idCliente: randomUUID(), servicoId: ids.barbaPropria, inicio: as("10:00"), clienteExterno: { nome: "Cliente particular do João" } })).id;
});

after(async () => {
  await apagarVinculosDasEmpresas(ctx.banco, [empresa.id].filter(Boolean));
  const todas = [joao, dora, lia, beto].filter(Boolean).map((pessoa) => pessoa.identidadeId).concat(empresa.identidadeId ? [empresa.identidadeId] : []);
  const agendasDeTodos = (await ctx.banco.select({ id: agendas.id }).from(agendas).where(inArray(agendas.identidadeId, todas))).map((linha) => linha.id);
  if (agendasDeTodos.length > 0) {
    const daAgenda = ctx.banco.select({ id: agendamentos.id }).from(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
    await ctx.banco.delete(mensagens).where(inArray(mensagens.agendamentoId, daAgenda));
    await ctx.banco.delete(notificacoes).where(inArray(notificacoes.agendamentoId, daAgenda));
    await ctx.banco.delete(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
  }
  await ctx.encerrar();
});

describe("agenda unificada da empresa", () => {
  it("o DIA: atendimentos da equipe por profissional + os diretos à parte; o próprio do João só como Indisponível", async () => {
    const agenda = agendaEquipeSchema.parse(await ok(dora, "GET", `/empresas/${empresa.id}/equipe/agenda?de=${proximaTerca()}&dias=1`));
    const [pessoa] = agenda.profissionais;
    assert.equal(agenda.profissionais.length, 1, "a empresa nunca vira 'mais um profissional'");
    const daEquipe = pessoa?.itens.filter((item) => item.tipo === "agendamento").map((item) => (item.tipo === "agendamento" ? item.agendamento : null));
    assert.deepEqual(daEquipe?.map((item) => [item?.id, item?.papel]), [[marcados.daEquipe, "empresa"]]);
    assert.ok(pessoa?.itens.some((item) => item.tipo === "indisponivel"), "o atendimento próprio do João ocupa o tempo, sem detalhes");
    assert.deepEqual(agenda.diretos?.map((item) => [item.id, item.papel, item.cliente.nomeExibicao]), [[marcados.direto, "profissional", "Cliente da casa"]]);
    const texto = JSON.stringify(agenda);
    assert.ok(!texto.includes("Cliente particular do João") && !texto.includes(marcados.proprio), "nada do atendimento particular vaza");
  });

  it("filtrando um profissional, os diretos não vêm (não são de nenhum profissional)", async () => {
    const agenda = agendaEquipeSchema.parse(await ok(dora, "GET", `/empresas/${empresa.id}/equipe/agenda?de=${proximaTerca()}&dias=1&vinculoId=${ids.vinculo}`));
    assert.equal(agenda.diretos, undefined);
    assert.equal(agenda.profissionais.length, 1);
  });

  it("o MÊS numa consulta só (28 a 42 dias); outros tamanhos são recusados", async () => {
    const inicio = `${proximaTerca().slice(0, 8)}01`;
    const mes = agendaEquipeSchema.parse(await ok(dora, "GET", `/empresas/${empresa.id}/equipe/agenda?de=${inicio}&dias=31`));
    const ids_ = [...mes.profissionais.flatMap((pessoa) => pessoa.itens.flatMap((item) => (item.tipo === "agendamento" ? [item.agendamento.id] : []))), ...(mes.diretos ?? []).map((item) => item.id)];
    if (proximaTerca().slice(0, 7) === inicio.slice(0, 7)) assert.ok(ids_.includes(marcados.daEquipe) && ids_.includes(marcados.direto));
    assert.equal((await chamar(dora, "GET", `/empresas/${empresa.id}/equipe/agenda?de=${inicio}&dias=10`)).status, 400);
  });

  it("PRÓXIMOS: a lista unificada traz os dois, cada um com o papel de quem administra; nunca o próprio do João", async () => {
    const lista = listaAgendamentosPaginadaSchema.parse(await ok(dora, "GET", `/empresas/${empresa.id}/equipe/agendamentos?situacao=proximos&pagina=0&porPagina=10&ordem=asc`));
    const vistos = new Map(lista.itens.map((item: Agendamento) => [item.id, item.papel]));
    assert.equal(vistos.get(marcados.daEquipe), "empresa");
    assert.equal(vistos.get(marcados.direto), "profissional");
    assert.equal(vistos.has(marcados.proprio), false);
    assert.equal(lista.total, 2);
    // Cada um abre pela porta de sempre do seu papel.
    assert.equal((await chamar(barbearia, "GET", `/equipe/agendamentos/${marcados.daEquipe}`)).status, 200);
    assert.equal((await chamar(barbearia, "GET", `/agenda/agendamentos/${marcados.direto}`)).status, 200);
  });

  it("isolamento: quem não opera a empresa não vê a lista nem a agenda (404)", async () => {
    assert.equal((await chamar(beto, "GET", `/empresas/${empresa.id}/equipe/agendamentos?situacao=proximos`)).status, 404);
    assert.equal((await chamar(joao, "GET", `/empresas/${empresa.id}/equipe/agenda?de=${proximaTerca()}&dias=1`)).status, 404);
  });
});

describe("sincronização entre empresa e profissional", () => {
  it("mudar o estado (cliente chegou) avisa SÓ quem administra: o profissional e a empresa, nunca o cliente", async () => {
    const eventos: EventoDominioMensagens[] = [];
    const parar = ctx.eventosMensagens.inscrever((evento) => eventos.push(evento));
    try {
      await ok(barbearia, "POST", `/equipe/agendamentos/${marcados.daEquipe}/chegou`);
    } finally {
      parar();
    }
    const doAtendimento = eventos.filter((evento) => evento.tipo === "agenda-atualizada" && evento.agendamentoId === marcados.daEquipe);
    assert.equal(doAtendimento.length, 1);
    assert.deepEqual([...(doAtendimento[0]?.destinatariosIdentidadeIds ?? [])].sort(), [joao.identidadeId, empresa.identidadeId].sort());
    assert.ok(!doAtendimento[0]?.destinatariosIdentidadeIds.includes(lia.identidadeId));
  });

  it("repetir a mesma ação (nada muda) não gera evento", async () => {
    const eventos: EventoDominioMensagens[] = [];
    const parar = ctx.eventosMensagens.inscrever((evento) => eventos.push(evento));
    try {
      await chamar(barbearia, "POST", `/equipe/agendamentos/${marcados.daEquipe}/chegou`);
    } finally {
      parar();
    }
    assert.equal(eventos.filter((evento) => evento.tipo === "agenda-atualizada").length, 0);
  });
});

describe("vínculos: regra de recebimento no convite e foto da outra parte", () => {
  it("convite com o profissional recebendo do cliente é recusado no servidor", async () => {
    const resposta = await chamar(dora, "POST", `/empresas/${empresa.id}/equipe/vinculos`, {
      nomeUsuario: "au_beto",
      modelo: "empresa",
      servicos: [],
      periodos: [{ diaSemana: 2, inicio: "13:00", fim: "18:00" }],
      financeiro: { comissao: { tipo: "percentual", percentualBp: 4000 }, recebedor: "profissional", desconto: { quem: "ambos", limitePercentualBp: 0 }, periodicidade: "mensal" },
    });
    assert.equal(resposta.status, 400);
  });

  it("a lista e o detalhe trazem a foto da OUTRA parte (campo novo; sem foto = null)", async () => {
    const daEmpresa = listaVinculosSchema.parse(await ok(dora, "GET", `/empresas/${empresa.id}/equipe/vinculos`));
    const vinculo = daEmpresa.itens.find((item) => item.id === ids.vinculo);
    assert.ok(vinculo && "fotoUrl" in vinculo.profissional, "o profissional vem com a foto que a empresa pode ver");
    assert.equal(vinculo?.profissional.fotoUrl, null);
    const doJoao = listaVinculosSchema.parse(await ok(joao, "GET", "/vinculos"));
    assert.ok(doJoao.itens.every((item) => "fotoUrl" in item.empresa));
  });
});
