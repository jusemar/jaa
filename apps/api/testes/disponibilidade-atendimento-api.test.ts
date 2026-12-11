import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { anexosMensagem, conversas, identidades, mensagens, participantesConversa, users } from "@jaa/banco/schema";
import { EVENTO_CONVERSA_OBSERVAR, EVENTO_PRESENCA_ATUALIZADA, type EventoPresencaAtualizada, type RespostaObservarConversa, type VisitanteAtual } from "@jaa/contratos";
import { and, eq, inArray } from "drizzle-orm";
import type { Socket } from "socket.io-client";
import { aguardarAte, coletar, como, criarAmbienteIntegracao, esperar, type Pessoa } from "./apoio/integracao.js";

/*
 * DISPONIBILIDADE PARA ATENDIMENTO × presença da conexão.
 * Junior: dono de TRÊS empresas (como o administrador com vários perfis), com push registrado e
 * NENHUMA conexão realtime (app em segundo plano / tela bloqueada). Ana: pessoa comum. V: visitante do
 * Link do Jaa. Cada empresa com um horário: sem horário, horário que cobre agora, horário fora de agora.
 */

const TELEFONES = ["+5531987333001", "+5531987333002", "+5531987333003"];
const PREFIXO = "da";
const ctx = criarAmbienteIntegracao({ telefones: TELEFONES, prefixoIp: "198.18.233." });
let junior: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
const usuariosVisitantes = new Set<string>();
const empresas = { semHorario: { id: "", identidadeId: "" }, noHorario: { id: "", identidadeId: "" }, foraDoHorario: { id: "", identidadeId: "" } };

const TODOS_OS_DIAS = [1, 2, 3, 4, 5, 6, 7] as const;
// Dia da semana ISO em São Paulo (fuso padrão das empresas).
function diaDeHojeEmSaoPaulo(): number {
  const nome = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short" }).format(new Date());
  return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(nome) + 1;
}

async function criarEmpresa(nome: string, nomeUsuario: string) {
  const criada = await ctx.api(junior, "POST", "/empresas", { nome, nomeUsuario, slug: nomeUsuario.replace(/_/g, "-") });
  assert.equal(criada.statusCode, 201, criada.body);
  const corpo = criada.json<{ id: string; identidadeId: string }>();
  return { id: corpo.id, identidadeId: corpo.identidadeId };
}

async function definirHorario(empresaId: string, periodos: { diaSemana: number; inicio: string; fim: string }[]) {
  const resposta = await ctx.api(junior, "PUT", `/empresas/${empresaId}/funcionamento`, { ativo: true, periodos });
  assert.equal(resposta.statusCode, 200, resposta.body);
}

async function registrarPush(pessoa: Pessoa, nome: string) {
  const resposta = await ctx.api(pessoa, "PUT", "/dispositivos-push", { instalacaoId: randomUUID(), token: `ExponentPushToken[${nome}]`, plataforma: "android" });
  assert.equal(resposta.statusCode, 204, resposta.body);
}

async function conversaCom(pessoa: Pessoa, nomeUsuario: string): Promise<string> {
  const aberta = await ctx.api(pessoa, "POST", "/conversas/diretas", { nomeUsuario });
  assert.ok(aberta.statusCode < 300, aberta.body);
  return aberta.json<{ id: string }>().id;
}

const observar = (socket: Socket, conversaId: string): Promise<RespostaObservarConversa> => socket.timeout(3000).emitWithAck(EVENTO_CONVERSA_OBSERVAR, { conversaId });

function onlineNaResposta(resposta: RespostaObservarConversa, identidadeId: string): boolean | undefined {
  assert.equal(resposta.ok, true, JSON.stringify(resposta));
  return resposta.ok ? resposta.presencas.find((presenca) => presenca.identidadeId === identidadeId)?.online : undefined;
}

async function criarVisitante(): Promise<Pessoa> {
  const ip = "198.18.233.60";
  const resposta = await ctx.api({ cookie: "", identidadeId: "", nomeExibicao: "Visitante", ip }, "POST", "/visitantes", {});
  assert.equal(resposta.statusCode, 201, resposta.body);
  const cookie = resposta.cookies.find((c) => c.name === "better-auth.session_token");
  assert.ok(cookie);
  const visitante: VisitanteAtual = resposta.json();
  const [dona] = await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, visitante.identidadeId));
  if (dona?.usuarioId) usuariosVisitantes.add(dona.usuarioId);
  return { cookie: `${cookie.name}=${cookie.value}`, identidadeId: visitante.identidadeId, nomeExibicao: visitante.nomeExibicao, ip };
}

before(async () => {
  await ctx.iniciar();
  junior = await ctx.criarPessoa(0, `${PREFIXO}_junior`, "Junior Admin");
  ana = await ctx.criarPessoa(1, `${PREFIXO}_ana`, "Ana Cliente");
  beto = await ctx.criarPessoa(2, `${PREFIXO}_beto`, "Beto Pessoa");
  empresas.semHorario = await criarEmpresa("Suporte Sem Horário", `${PREFIXO}_suporte`);
  empresas.noHorario = await criarEmpresa("Restaurante No Horário", `${PREFIXO}_restaurante`);
  empresas.foraDoHorario = await criarEmpresa("Açaí Fora do Horário", `${PREFIXO}_acai`);
  // Dia inteiro, todos os dias: "agora" está sempre dentro.
  await definirHorario(empresas.noHorario.id, TODOS_OS_DIAS.map((diaSemana) => ({ diaSemana, inicio: "00:00", fim: "24:00" })));
  // Uma hora num dia que não é hoje nem ontem: "agora" está sempre fora.
  const longe = ((diaDeHojeEmSaoPaulo() + 2) % 7) + 1;
  await definirHorario(empresas.foraDoHorario.id, [{ diaSemana: longe, inicio: "10:00", fim: "11:00" }]);
});

after(async () => {
  const idsVisitantes = [...usuariosVisitantes];
  if (idsVisitantes.length > 0) {
    const ident = ctx.banco.select({ id: identidades.id }).from(identidades).where(inArray(identidades.usuarioId, idsVisitantes));
    const conversasIds = (await ctx.banco.select({ id: participantesConversa.conversaId }).from(participantesConversa).where(inArray(participantesConversa.identidadeId, ident))).map((linha) => linha.id);
    if (conversasIds.length > 0) {
      await ctx.banco.delete(anexosMensagem).where(inArray(anexosMensagem.conversaId, conversasIds));
      await ctx.banco.delete(mensagens).where(inArray(mensagens.conversaId, conversasIds));
      await ctx.banco.delete(conversas).where(inArray(conversas.id, conversasIds));
    }
    await ctx.banco.delete(identidades).where(inArray(identidades.usuarioId, idsVisitantes));
    await ctx.banco.delete(users).where(and(inArray(users.id, idsVisitantes), eq(users.isAnonymous, true)));
  }
  await ctx.encerrar();
});

describe("disponibilidade para atendimento (separada da conexão)", () => {
  it("sem aparelho com push de quem opera: vale só a conexão, como antes (empresa offline)", async () => {
    const socketAna = await ctx.conectar(ana);
    const conversa = await conversaCom(ana, `${PREFIXO}_suporte`);
    assert.equal(onlineNaResposta(await observar(socketAna, conversa), empresas.semHorario.identidadeId), false);
    socketAna.disconnect();
  });

  it("dono com push e SEM conexão: todas as empresas dele no horário aparecem online ao mesmo tempo; fora do horário, offline", async () => {
    await registrarPush(junior, "junior");
    const socketAna = await ctx.conectar(ana);
    const [suporte, restaurante, acai] = await Promise.all([conversaCom(ana, `${PREFIXO}_suporte`), conversaCom(ana, `${PREFIXO}_restaurante`), conversaCom(ana, `${PREFIXO}_acai`)]);
    // Sem horário configurado = 24 h; horário que cobre agora = online; horário fora de agora = offline.
    assert.equal(onlineNaResposta(await observar(socketAna, suporte), empresas.semHorario.identidadeId), true);
    assert.equal(onlineNaResposta(await observar(socketAna, restaurante), empresas.noHorario.identidadeId), true);
    assert.equal(onlineNaResposta(await observar(socketAna, acai), empresas.foraDoHorario.identidadeId), false);
    socketAna.disconnect();
  });

  it("visitante do Link do Jaa vê a mesma disponibilidade", async () => {
    const visitante = await criarVisitante();
    const socketV = await ctx.conectar(visitante);
    const conversa = await conversaCom(visitante, `${PREFIXO}_suporte`);
    assert.equal(onlineNaResposta(await observar(socketV, conversa), empresas.semHorario.identidadeId), true);
    socketV.disconnect();
  });

  it("fora do horário a conexão real ainda vale; ao cair, volta a offline. No horário, a queda da conexão não gera offline", async () => {
    const socketAna = await ctx.conectar(ana);
    const eventos = coletar<EventoPresencaAtualizada>(socketAna, EVENTO_PRESENCA_ATUALIZADA);
    const acai = await conversaCom(ana, `${PREFIXO}_acai`);
    const suporte = await conversaCom(ana, `${PREFIXO}_suporte`);
    assert.equal(onlineNaResposta(await observar(socketAna, acai), empresas.foraDoHorario.identidadeId), false);
    assert.equal(onlineNaResposta(await observar(socketAna, suporte), empresas.semHorario.identidadeId), true);

    // Junior abre o app agindo como o Açaí (fora do horário) e como o Suporte.
    const comoAcai = await ctx.conectar(como(junior, empresas.foraDoHorario.identidadeId));
    const comoSuporte = await ctx.conectar(como(junior, empresas.semHorario.identidadeId));
    await aguardarAte(() => eventos.some((evento) => evento.identidadeId === empresas.foraDoHorario.identidadeId && evento.online));
    comoAcai.disconnect();
    comoSuporte.disconnect();
    // Tolerância de 5 s da conexão: depois dela, só o Açaí fica offline.
    await aguardarAte(() => eventos.some((evento) => evento.identidadeId === empresas.foraDoHorario.identidadeId && !evento.online), 8000);
    await esperar(200);
    assert.deepEqual(
      eventos.filter((evento) => evento.identidadeId === empresas.semHorario.identidadeId),
      [],
      "o Suporte segue disponível: nem online repetido, nem offline",
    );
    socketAna.disconnect();
  });

  it("pessoa comum: presença continua sendo só a conexão (push registrado não a deixa online)", async () => {
    await registrarPush(beto, "beto");
    const socketAna = await ctx.conectar(ana);
    const conversa = await conversaCom(ana, `${PREFIXO}_beto`);
    assert.equal(onlineNaResposta(await observar(socketAna, conversa), beto.identidadeId), false);
    const socketBeto = await ctx.conectar(beto);
    assert.equal(onlineNaResposta(await observar(socketAna, conversa), beto.identidadeId), true);
    socketBeto.disconnect();
    socketAna.disconnect();
  });
});
