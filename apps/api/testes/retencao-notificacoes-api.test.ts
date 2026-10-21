import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { agendamentos, historicoAgendamento, mensagens, notificacoes, perfisProfissionais } from "@jaa/banco/schema";
import { MAXIMO_NOTIFICACOES, paginaNotificacoesSchema, respostaPerfilProfissionalSchema, type PerfilProfissionalDoDono } from "@jaa/contratos";
import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { processarLembretes } from "../src/features/agendamentos/casos-de-uso/lembretes-agendamento.js";
import type { EventoDominioMensagens } from "../src/features/mensagens/lib/eventos-mensagens.js";
import { aplicarRetencaoGeral, inserirNotificacao } from "../src/features/notificacoes/repositorios/repositorio-notificacoes.js";
import { apagarAgendamentosDosPerfis, gravarAgendamentoDireto } from "./apoio/agendamentos.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * RETENÇÃO DA CENTRAL DE NOTIFICAÇÕES: por identidade destinatária, só as 20 mais recentes e nenhuma
 * com mais de 30 dias — o que sai é APAGADO (lida ou não), sem tocar no agendamento, no histórico dele
 * nem nas mensagens. Lia: profissional; Ana e Beto: destinatários.
 *
 * "Antigas" são semeadas direto no banco com `criado_em` escolhido (como registros de antes da regra);
 * as novas passam pelo caminho real (`inserirNotificacao` numa transação, a API ou a rotina).
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const FUSO = "America/Sao_Paulo";
const MINUTO = 60_000;
const DIA = 24 * 60 * MINUTO;
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 3 }, (_, i) => `+553198714200${i}`), prefixoIp: "198.18.142." });
let lia: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
const perfil = { id: "", corte: "" };
let agendamentoId = "";
let eventos: EventoDominioMensagens[] = [];

async function exigir(pessoa: Pessoa, metodo: "POST", caminho: string, corpo?: unknown): Promise<PerfilProfissionalDoDono> {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  assert.ok(resposta.statusCode < 300, `${caminho}: ${resposta.body}`);
  const lido = respostaPerfilProfissionalSchema.parse(resposta.json()).perfil;
  assert.ok(lido);
  return lido;
}

function gravarAgendamento(cliente: Pessoa, inicio: Date) {
  return gravarAgendamentoDireto(
    ctx.banco,
    { perfilId: perfil.id, servicoOferecidoId: perfil.corte, clienteIdentidadeId: cliente.identidadeId, inicio, fim: new Date(inicio.getTime() + 60 * MINUTO), servicoNome: "Corte", atividadeNome: "Cabeleireiro", precoCentavos: 4000, duracaoMinutos: 60, fusoHorario: FUSO, idCliente: randomUUID() },
    lia.identidadeId,
  );
}

const dados = { papel: "cliente" as const, servicoNome: "Corte", outraParteNome: "Lia", data: "2026-10-27", hora: "10:00" };

/** `quantas` notificações "antigas" para a pessoa: a 1ª é a mais nova (agora − minutosAtras), cada seguinte 1 min mais velha. */
async function semear(pessoa: Pessoa, quantas: number, { diasAtras = 0, lidas = true, naoLidaAMaisAntiga = false } = {}): Promise<string[]> {
  const base = Date.now() - diasAtras * DIA - MINUTO;
  const linhas = await ctx.banco
    .insert(notificacoes)
    .values(
      Array.from({ length: quantas }, (_, i) => ({
        identidadeId: pessoa.identidadeId,
        tipo: "agendamento_novo" as const,
        agendamentoId,
        chave: `semente:${randomUUID()}`,
        dados,
        lidaEm: lidas && !(naoLidaAMaisAntiga && i === quantas - 1) ? new Date() : null,
        criadoEm: new Date(base - i * MINUTO),
      })),
    )
    .returning({ id: notificacoes.id });
  return linhas.map((linha) => linha.id);
}

/** Uma notificação NOVA pelo caminho real (transação + retenção), não lida. */
const nova = (pessoa: Pessoa) => ctx.banco.transaction((transacao) => inserirNotificacao(transacao, { identidadeId: pessoa.identidadeId, tipo: "agendamento_reagendado", agendamentoId, chave: `nova:${randomUUID()}`, dados }));

const idsNoBanco = async (pessoa: Pessoa) => (await ctx.banco.select({ id: notificacoes.id }).from(notificacoes).where(eq(notificacoes.identidadeId, pessoa.identidadeId))).map((linha) => linha.id);
const existe = async (id: string) => (await ctx.banco.select({ id: notificacoes.id }).from(notificacoes).where(eq(notificacoes.id, id))).length === 1;

async function central(pessoa: Pessoa) {
  const resposta = await ctx.api(pessoa, "GET", "/notificacoes");
  assert.equal(resposta.statusCode, 200, resposta.body);
  return paginaNotificacoesSchema.parse(resposta.json());
}

before(async () => {
  await ctx.iniciar();
  [lia, ana, beto] = await Promise.all([ctx.criarPessoa(0, "rn_lia", "Lia"), ctx.criarPessoa(1, "rn_ana", "Ana"), ctx.criarPessoa(2, "rn_beto", "Beto")]);
  await exigir(lia, "POST", "/profissional/perfil");
  let dono = await exigir(lia, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  dono = await exigir(lia, "POST", `/profissional/perfil/atividades/${dono.atividades[0]?.id ?? ""}/servicos`, { nome: "Corte", duracaoMinutos: 60, precoCentavos: 4000 });
  perfil.id = dono.id;
  perfil.corte = dono.atividades[0]?.servicosOferecidos[0]?.id ?? "";
  agendamentoId = await gravarAgendamento(ana, new Date(Date.now() + 10 * DIA));
  ctx.eventosMensagens.inscrever((evento) => eventos.push(evento));
});

beforeEach(async () => {
  eventos = [];
  await ctx.banco.delete(notificacoes).where(inArray(notificacoes.identidadeId, [lia, ana, beto].map((pessoa) => pessoa.identidadeId)));
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, [perfil.id].filter(Boolean));
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [lia, ana, beto].filter(Boolean).map((pessoa) => pessoa.identidadeId)));
  await ctx.encerrar();
});

describe("limite de 20 por destinatário", () => {
  it("A. 20 ficam 20; a 21ª entra e a mais antiga é APAGADA do banco", async () => {
    const semeadas = await semear(ana, 20);
    assert.equal((await central(ana)).itens.length, 20);
    const criada = await nova(ana);
    assert.ok(criada);
    const restantes = await idsNoBanco(ana);
    assert.equal(restantes.length, MAXIMO_NOTIFICACOES);
    assert.ok(restantes.includes(criada.id), "a nova fica");
    assert.equal(await existe(semeadas.at(-1) ?? ""), false, "a mais antiga saiu do banco (não só da tela)");
    assert.ok(semeadas.slice(0, 19).every((id) => restantes.includes(id)), "as outras 19 ficam");
  });

  it("B + G. a mais antiga NÃO lida também sai, e o contador não a conta mais", async () => {
    const semeadas = await semear(ana, 20, { naoLidaAMaisAntiga: true });
    assert.equal((await central(ana)).naoLidas, 1);
    const criada = await nova(ana);
    assert.equal(await existe(semeadas.at(-1) ?? ""), false);
    const lida = await central(ana);
    assert.equal(lida.itens.length, 20);
    assert.equal(lida.naoLidas, 1, "só a nova: nenhuma contagem fantasma");
    const [naoLidasNoBanco] = await ctx.banco.select({ total: count() }).from(notificacoes).where(and(eq(notificacoes.identidadeId, ana.identidadeId), isNull(notificacoes.lidaEm)));
    assert.equal(naoLidasNoBanco?.total, 1);
    assert.equal(lida.itens[0]?.id, criada?.id);
    // Marcar como lidas continua igual.
    assert.equal((await ctx.api(ana, "POST", "/notificacoes/lidas", {})).json().naoLidas, 0);
  });

  it("C. a central vem da mais recente para a mais antiga, sem paginação (empate no horário: id desempata)", async () => {
    const semeadas = await semear(ana, 5);
    const empate = new Date(Date.now() - 30 * MINUTO);
    const empatadas = await ctx.banco
      .insert(notificacoes)
      .values([0, 1].map(() => ({ identidadeId: ana.identidadeId, tipo: "agendamento_novo" as const, agendamentoId, chave: `empate:${randomUUID()}`, dados, criadoEm: empate })))
      .returning({ id: notificacoes.id });
    const lida = await central(ana);
    const esperado = [...semeadas, ...empatadas.map((linha) => linha.id).sort().reverse()];
    assert.deepEqual(lida.itens.map((item) => item.id), esperado);
    assert.equal(lida.proximoCursor, null, "nada para buscar além desta resposta");
  });

  it("F. Ana chegar a 21 não remove nada do Beto", async () => {
    const doBeto = await semear(beto, 5);
    await semear(ana, 20);
    await nova(ana);
    assert.deepEqual((await idsNoBanco(beto)).sort(), [...doBeto].sort());
    assert.equal((await idsNoBanco(ana)).length, 20);
  });

  it("concorrência: 6 notificações simultâneas para quem já tem 20 → ficam 20, com as 6 novas", async () => {
    await semear(ana, 20);
    const criadas = await Promise.all(Array.from({ length: 6 }, () => nova(ana)));
    const restantes = await idsNoBanco(ana);
    assert.equal(restantes.length, 20);
    assert.ok(criadas.every((criada) => criada && restantes.includes(criada.id)));
  });
});

describe("prazo de 30 dias", () => {
  it("D. com mais de 30 dias: fora da central e do contador já; a rotina apaga do banco. Com 29 dias, fica", async () => {
    const [velha] = await semear(ana, 1, { diasAtras: 31, lidas: false });
    const [quase] = await semear(ana, 1, { diasAtras: 29, lidas: false });
    const recentes = await semear(ana, 2, { lidas: false });
    const antes = await central(ana);
    assert.deepEqual(antes.itens.map((item) => item.id), [...recentes, quase]);
    assert.equal(antes.naoLidas, 3, "a vencida não conta");
    assert.ok(await existe(velha ?? ""), "ainda no banco até a rotina passar");
    assert.ok((await aplicarRetencaoGeral(ctx.banco)) >= 1);
    assert.equal(await existe(velha ?? ""), false);
    assert.ok(await existe(quase ?? ""));
    assert.equal((await idsNoBanco(ana)).length, 3);
  });

  it("E. mais de 20 E vencidas: a rotina deixa só as 20 mais novas dentro do prazo (também enquadra dados de antes da regra)", async () => {
    const recentes = await semear(ana, 25);
    await semear(ana, 3, { diasAtras: 35 });
    const doBeto = await semear(beto, 3);
    await aplicarRetencaoGeral(ctx.banco);
    assert.deepEqual((await idsNoBanco(ana)).sort(), recentes.slice(0, 20).sort());
    assert.equal((await idsNoBanco(beto)).length, doBeto.length);
  });

  it("E. na gravação as duas regras também valem: a nova leva junto a vencida e o excesso", async () => {
    const recentes = await semear(ana, 20);
    const [velha] = await semear(ana, 1, { diasAtras: 40 });
    const criada = await nova(ana);
    const restantes = await idsNoBanco(ana);
    assert.equal(restantes.length, 20);
    assert.equal(await existe(velha ?? ""), false);
    assert.ok(restantes.includes(criada?.id ?? ""));
    assert.equal(await existe(recentes.at(-1) ?? ""), false);
  });
});

describe("o fluxo do aviso continua inteiro", () => {
  it("H + I. profissional cancela: aviso novo publicado (realtime/push assinam este evento), Ana fica com 20; agendamento, histórico e mensagens intactos", async () => {
    await semear(ana, 20);
    const cancelado = await gravarAgendamento(ana, new Date(Date.now() + 12 * DIA));
    const [mensagensAntes] = await ctx.banco.select({ total: count() }).from(mensagens).where(inArray(mensagens.agendamentoId, [agendamentoId, cancelado]));
    const resposta = await ctx.api(lia, "POST", `/profissional/agendamentos/${cancelado}/cancelar`);
    assert.equal(resposta.statusCode, 200, resposta.body);
    const publicados = eventos.filter((evento) => evento.tipo === "notificacao-jaa");
    assert.equal(publicados.length, 1);
    const publicado = publicados[0];
    assert.ok(publicado?.tipo === "notificacao-jaa");
    assert.deepEqual(publicado.destinatariosIdentidadeIds, [ana.identidadeId]);
    const lida = await central(ana);
    assert.equal(lida.itens.length, 20);
    assert.equal(lida.itens[0]?.id, publicado.notificacao.id);
    assert.equal(lida.itens[0]?.tipo, "agendamento_cancelado");
    // A notificação é só aviso: o domínio de origem não perde nada.
    await ctx.banco.update(notificacoes).set({ criadoEm: new Date(Date.now() - 31 * DIA) }).where(eq(notificacoes.id, publicado.notificacao.id));
    await aplicarRetencaoGeral(ctx.banco);
    assert.equal(await existe(publicado.notificacao.id), false, "o aviso venceu e saiu");
    assert.equal((await ctx.banco.select({ id: agendamentos.id }).from(agendamentos).where(inArray(agendamentos.id, [agendamentoId, cancelado]))).length, 2);
    const eventosDoCancelado = await ctx.banco.select({ evento: historicoAgendamento.evento }).from(historicoAgendamento).where(eq(historicoAgendamento.agendamentoId, cancelado));
    assert.deepEqual(eventosDoCancelado.map((linha) => linha.evento).sort(), ["cancelado", "confirmado"]);
    const [mensagensDepois] = await ctx.banco.select({ total: count() }).from(mensagens).where(inArray(mensagens.agendamentoId, [agendamentoId, cancelado]));
    assert.equal(mensagensDepois?.total, mensagensAntes?.total, "cards na conversa intactos");
  });

  it("lembrete (rotina): também é publicado e respeita as 20", async () => {
    await semear(ana, 20);
    const inicio = new Date(Date.now() + 120 * MINUTO);
    const lembrado = await gravarAgendamento(ana, inicio);
    const criados = await processarLembretes({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens }, new Date(inicio.getTime() - 55 * MINUTO));
    const doAgendamento = criados.filter((criado) => criado.agendamentoId === lembrado);
    assert.equal(doAgendamento.length, 1);
    assert.ok(eventos.some((evento) => evento.tipo === "notificacao-jaa" && evento.notificacao.id === doAgendamento[0]?.id));
    const restantes = await idsNoBanco(ana);
    assert.equal(restantes.length, 20);
    assert.ok(restantes.includes(doAgendamento[0]?.id ?? ""));
  });
});
