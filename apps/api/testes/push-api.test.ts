import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { dispositivosPush, empresas, identidades, identidadesOficiais, membrosEmpresa, perfisProfissionais, preferenciasPush, sessions } from "@jaa/banco/schema";
import {
  CANAIS_PUSH,
  dadosPushSchema,
  dataLocalDoInstante,
  respostaPerfilProfissionalSchema,
  somarDias,
  TEXTO_PUSH_NOVA_MENSAGEM,
  TEXTO_PUSH_SUPORTE,
  TITULO_PUSH_SUPORTE,
  type PerfilProfissionalDoDono,
} from "@jaa/contratos";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { processarLembretes } from "../src/features/agendamentos/casos-de-uso/lembretes-agendamento.js";
import type { EventoDominioMensagens } from "../src/features/mensagens/lib/eventos-mensagens.js";
import { provisionarSuporte } from "../src/features/oficiais/casos-de-uso/provisionar-suporte.js";
import { ERRO_DISPOSITIVO_NAO_REGISTRADO, type MensagemPush, type ProvedorPush, type ReciboPush, type TicketPush } from "../src/features/push/lib/provedor-push.js";
import { criarServicoPush } from "../src/features/push/lib/servico-push.js";
import { apagarAgendamentosDosPerfis } from "./apoio/agendamentos.js";
import { aguardarAte, como, criarAmbienteIntegracao, esperar, type Pessoa } from "./apoio/integracao.js";

/*
 * PUSH: assinante dos avisos que o Jaaa já dá. Provedor FALSO: nenhum push real sai da suíte.
 * Ana, Beto e Caio: pessoas comuns. Junior: dono do Restaurante e operador do Suporte, com DOIS
 * aparelhos. Lia: profissional com agenda. Caio é quem NÃO deveria receber nada alheio.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 5 }, (_, i) => `+553198712500${i}`), prefixoIp: "198.18.125." });
let ana: Pessoa;
let beto: Pessoa;
let caio: Pessoa;
let junior: Pessoa;
let juniorCelular2: Pessoa;
let lia: Pessoa;
let suporteId = "";
let restaurante = { id: "", identidadeId: "" };
const ids = { corte: "", perfil: "" };

// ---- Provedor falso ----
const enviados: MensagemPush[] = [];
const respostaPorToken = new Map<string, TicketPush>();
const recibos = new Map<string, ReciboPush>();
let provedorFalha = false;
let contadorTicket = 0;
const provedor: ProvedorPush = {
  async enviar(mensagens) {
    if (provedorFalha) throw new Error("provedor fora do ar");
    enviados.push(...mensagens);
    return mensagens.map((mensagem) => respostaPorToken.get(mensagem.token) ?? { status: "ok", id: `ticket-${(contadorTicket += 1)}` });
  },
  async consultarRecibos(idsTicket) {
    return new Map(idsTicket.flatMap((id) => (recibos.has(id) ? [[id, recibos.get(id) as ReciboPush] as const] : [])));
  },
};
let relogio = Date.now();
const falhas: unknown[] = [];
const servico = criarServicoPush({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens, provedor, aoFalhar: (erro) => falhas.push(erro), agora: () => relogio });
const eventos: EventoDominioMensagens[] = [];

const token = (nome: string) => `ExponentPushToken[${nome}]`;
const TOKENS = { ana: token("ana"), beto: token("beto"), caio: token("caio"), junior1: token("junior1"), junior2: token("junior2"), lia: token("lia") };
const instalacoes = { ana: randomUUID(), beto: randomUUID(), caio: randomUUID(), junior1: randomUUID(), junior2: randomUUID(), lia: randomUUID() };
const para = (tokenAlvo: string) => enviados.filter((mensagem) => mensagem.token === tokenAlvo);

async function chamar(pessoa: Pessoa | null, metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  let json: Record<string, unknown> = {};
  try {
    json = resposta.json() as Record<string, unknown>;
  } catch {
    // 204 sem corpo
  }
  return { status: resposta.statusCode, corpo: json };
}
const registrar = (pessoa: Pessoa, instalacaoId: string, tokenPush: string) => chamar(pessoa, "PUT", "/dispositivos-push", { instalacaoId, token: tokenPush, plataforma: "android" });
const dispositivo = async (instalacaoId: string) => (await ctx.banco.select().from(dispositivosPush).where(eq(dispositivosPush.instalacaoId, instalacaoId)))[0];
const usuarioDe = async (pessoa: Pessoa) => (await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, pessoa.identidadeId)))[0]?.usuarioId ?? "";

// Segundo login da mesma conta (outro aparelho): outra sessão.
async function outraSessao(indice: number, pessoa: Pessoa): Promise<Pessoa> {
  const telefone = `+553198712500${indice}`;
  const semSessao: Pessoa = { cookie: "", identidadeId: "", nomeExibicao: "", ip: `198.18.125.${indice + 50}` };
  assert.equal((await ctx.api(semSessao, "POST", "/api/auth/phone-number/send-otp", { phoneNumber: telefone })).statusCode, 200);
  const verificacao = await ctx.api(semSessao, "POST", "/api/auth/phone-number/verify", { phoneNumber: telefone, code: await ctx.obterCodigo(telefone) });
  const cookie = verificacao.cookies.find((c) => c.name === "better-auth.session_token");
  assert.ok(cookie);
  return { ...pessoa, cookie: `${cookie.name}=${cookie.value}` };
}

async function conversaCom(pessoa: Pessoa, nomeUsuario: string): Promise<string> {
  const aberta = await chamar(pessoa, "POST", "/conversas/diretas", { nomeUsuario });
  assert.ok(aberta.status < 300, JSON.stringify(aberta.corpo));
  return String(aberta.corpo.id);
}
// Envia e espera o aviso de nova mensagem ser publicado E o push terminar.
async function enviarTexto(pessoa: Pessoa, conversaId: string, conteudo: string) {
  const antes = eventos.filter((evento) => evento.tipo === "notificacao-nova-mensagem").length;
  const enviada = await chamar(pessoa, "POST", `/conversas/${conversaId}/mensagens`, { idCliente: randomUUID(), conteudo });
  assert.equal(enviada.status, 201, JSON.stringify(enviada.corpo));
  await aguardarAte(() => eventos.filter((evento) => evento.tipo === "notificacao-nova-mensagem").length > antes);
  await servico.ocioso();
  return enviada.corpo;
}

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return data;
  }
}
const instante = (hora: string) => new Date(`${proximaTerca()}T${hora}:00-03:00`).toISOString();
async function exigirPerfil(pessoa: Pessoa, metodo: "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown): Promise<PerfilProfissionalDoDono> {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.ok(resposta.status < 300, `${caminho}: ${JSON.stringify(resposta.corpo)}`);
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.corpo).perfil;
  assert.ok(perfil);
  return perfil;
}

before(async () => {
  await ctx.iniciar();
  ctx.eventosMensagens.inscrever((evento) => eventos.push(evento));
  ana = await ctx.criarPessoa(0, "pu_ana", "Ana Souza");
  beto = await ctx.criarPessoa(1, "pu_beto", "Beto");
  caio = await ctx.criarPessoa(2, "pu_caio", "Caio");
  junior = await ctx.criarPessoa(3, "pu_junior", "Junior Rocha");
  lia = await ctx.criarPessoa(4, "pu_lia", "Lia");
  juniorCelular2 = await outraSessao(3, junior);
  suporteId = (await provisionarSuporte(ctx.banco, await usuarioDe(junior))).identidadeId;
  const criada = await chamar(junior, "POST", "/empresas", { nome: "Restaurante Bom", nomeUsuario: "pu_restaurante", slug: "pu-restaurante" });
  assert.equal(criada.status, 201, JSON.stringify(criada.corpo));
  restaurante = { id: String(criada.corpo.id), identidadeId: String(criada.corpo.identidadeId) };

  // Lia: cabeleireira com agenda aberta às terças.
  await exigirPerfil(lia, "POST", "/profissional/perfil");
  await exigirPerfil(lia, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigirPerfil(lia, "PUT", "/profissional/perfil/base/ponto", { latitude: -19.9191, longitude: -43.9386 });
  let perfil = await exigirPerfil(lia, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  const atividade = perfil.atividades[0]?.id ?? "";
  await exigirPerfil(lia, "PUT", `/profissional/perfil/atividades/${atividade}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }] });
  perfil = await exigirPerfil(lia, "POST", `/profissional/perfil/atividades/${atividade}/servicos`, { nome: "Corte", duracaoMinutos: 60, precoCentavos: 4000 });
  await exigirPerfil(lia, "PATCH", `/profissional/perfil/atividades/${atividade}/configuracao`, { permiteAgendamento: true });
  await exigirPerfil(lia, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 0 });
  await exigirPerfil(lia, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  perfil = await exigirPerfil(lia, "POST", "/profissional/perfil/ativar");
  ids.corte = perfil.atividades[0]?.servicosOferecidos[0]?.id ?? "";
  ids.perfil = perfil.id;

  for (const [pessoa, nome] of [[ana, "ana"], [beto, "beto"], [caio, "caio"], [junior, "junior1"], [juniorCelular2, "junior2"], [lia, "lia"]] as const) {
    assert.equal((await registrar(pessoa, instalacoes[nome], TOKENS[nome])).status, 204);
  }
});

beforeEach(() => {
  enviados.length = 0;
  respostaPorToken.clear();
  provedorFalha = false;
});

after(async () => {
  await servico.encerrar();
  await apagarAgendamentosDosPerfis(ctx.banco, [ids.perfil].filter(Boolean));
  await ctx.banco.delete(perfisProfissionais).where(eq(perfisProfissionais.identidadeId, lia.identidadeId));
  // A empresa técnica do Suporte e a marca são deste teste: saem antes da limpeza comum.
  const empresaId = (await ctx.banco.select({ empresaId: identidades.empresaId }).from(identidades).where(eq(identidades.id, suporteId)))[0]?.empresaId ?? "";
  await ctx.banco.delete(identidadesOficiais).where(eq(identidadesOficiais.identidadeId, suporteId));
  await ctx.banco.transaction(async (transacao) => {
    await transacao.execute(sql`delete from mensagens where conversa_id in (select conversa_id from participantes_conversa where identidade_id = ${suporteId})`);
    await transacao.execute(sql`delete from conversas where id in (select conversa_id from participantes_conversa where identidade_id = ${suporteId})`);
  });
  await ctx.banco.delete(membrosEmpresa).where(eq(membrosEmpresa.empresaId, empresaId));
  await ctx.banco.delete(identidades).where(eq(identidades.id, suporteId));
  await ctx.banco.delete(empresas).where(eq(empresas.id, empresaId));
  // Dispositivos e sessões saem com as contas (FK em cascata) na limpeza comum.
  await ctx.encerrar();
});

describe("registro do dispositivo (conta da sessão)", () => {
  it("registra a instalação na conta e na sessão de quem chamou; sem sessão 401; corpo inválido ou com usuarioId 400", async () => {
    const linha = await dispositivo(instalacoes.ana);
    assert.equal(linha?.usuarioId, await usuarioDe(ana));
    assert.equal(linha?.token, TOKENS.ana);
    assert.equal((await registrar({ ...ana, cookie: "" }, randomUUID(), token("sem-sessao"))).status, 401);
    assert.equal((await registrar(ana, randomUUID(), "token-qualquer")).status, 400);
    const comConta = await chamar(ana, "PUT", "/dispositivos-push", { instalacaoId: randomUUID(), token: token("x"), plataforma: "android", usuarioId: await usuarioDe(caio) });
    assert.equal(comConta.status, 400, "a conta nunca vem do corpo");
  });

  it("token renovado: a mesma instalação continua UMA linha, com o token novo", async () => {
    const instalacao = randomUUID();
    await registrar(beto, instalacao, token("beto-velho"));
    await registrar(beto, instalacao, token("beto-novo"));
    const linhas = await ctx.banco.select().from(dispositivosPush).where(eq(dispositivosPush.instalacaoId, instalacao));
    assert.deepEqual(linhas.map((linha) => linha.token), [token("beto-novo")]);
    await ctx.banco.delete(dispositivosPush).where(eq(dispositivosPush.instalacaoId, instalacao));
  });

  it("vários aparelhos: a mesma conta tem as duas instalações, cada uma na sua sessão", async () => {
    const [um, dois] = [await dispositivo(instalacoes.junior1), await dispositivo(instalacoes.junior2)];
    assert.equal(um?.usuarioId, dois?.usuarioId);
    assert.notEqual(um?.sessaoId, dois?.sessaoId);
  });

  it("troca de conta no aparelho: a instalação passa para a conta nova; reinstalação com o mesmo token tira a antiga", async () => {
    const instalacao = randomUUID();
    await registrar(caio, instalacao, token("aparelho-compartilhado"));
    await registrar(beto, instalacao, token("aparelho-compartilhado"));
    assert.equal((await dispositivo(instalacao))?.usuarioId, await usuarioDe(beto));
    const reinstalada = randomUUID();
    await registrar(beto, reinstalada, token("aparelho-compartilhado"));
    assert.equal(await dispositivo(instalacao), undefined);
    assert.ok(await dispositivo(reinstalada));
    await ctx.banco.delete(dispositivosPush).where(eq(dispositivosPush.instalacaoId, reinstalada));
  });

  it("logout: só a própria conta remove a instalação; encerrar a sessão também leva a linha junto", async () => {
    const instalacao = randomUUID();
    await registrar(caio, instalacao, token("caio-logout"));
    assert.equal((await chamar(ana, "DELETE", `/dispositivos-push/${instalacao}`)).status, 204);
    assert.ok(await dispositivo(instalacao), "outra conta não desliga o aparelho alheio");
    assert.equal((await chamar(caio, "DELETE", `/dispositivos-push/${instalacao}`)).status, 204);
    assert.equal(await dispositivo(instalacao), undefined);

    const caioOutroAparelho = await outraSessao(2, caio);
    const instalacaoDois = randomUUID();
    await registrar(caioOutroAparelho, instalacaoDois, token("caio-sign-out"));
    assert.equal((await chamar(caioOutroAparelho, "POST", "/api/auth/sign-out", {})).status, 200);
    assert.equal(await dispositivo(instalacaoDois), undefined, "sessão apagada no sign-out leva o dispositivo");
  });
});

describe("mensagens: identidade destinatária → contas que a operam → aparelhos", () => {
  it("pessoa → pessoa: um push no aparelho da destinatária, sem conteúdo; ninguém mais recebe", async () => {
    const conversaId = await conversaCom(beto, "pu_ana");
    await enviarTexto(beto, conversaId, "Segredo: a senha do portão é 1234");
    assert.equal(enviados.length, 1);
    const [aviso] = para(TOKENS.ana);
    assert.ok(aviso);
    assert.deepEqual([aviso.titulo, aviso.texto, aviso.canal], ["Beto", TEXTO_PUSH_NOVA_MENSAGEM, CANAIS_PUSH.mensagens.id]);
    assert.ok(!JSON.stringify(aviso).includes("1234"), "o conteúdo nunca vai no push");
    const dados = dadosPushSchema.parse(aviso.dados);
    assert.deepEqual(dados, { v: 1, destino: "conversa", identidadeId: ana.identidadeId, conversaId, outra: { identidadeId: beto.identidadeId, tipo: "pessoal", nomeExibicao: "Beto", nomeUsuario: "pu_beto" } });
  });

  it("pessoa → empresa: TODOS os aparelhos de quem opera a empresa (Junior, nos dois); o título diz a empresa", async () => {
    const conversaId = await conversaCom(ana, "pu_restaurante");
    await enviarTexto(ana, conversaId, "Vocês abrem hoje?");
    assert.deepEqual(enviados.map((mensagem) => mensagem.token).sort(), [TOKENS.junior1, TOKENS.junior2].sort());
    assert.equal(para(TOKENS.junior1)[0]?.titulo, "Ana Souza · Restaurante Bom");
    assert.equal(dadosPushSchema.parse(para(TOKENS.junior1)[0]?.dados).identidadeId, restaurante.identidadeId);
  });

  it("pessoa → SUPORTE: chega ao Junior (qualquer identidade que ele use) como atendimento do Suporte; nada do Junior no aviso", async () => {
    const conversaId = await conversaCom(ana, "suporte");
    await enviarTexto(ana, conversaId, "Preciso de ajuda");
    assert.deepEqual(enviados.map((mensagem) => mensagem.token).sort(), [TOKENS.junior1, TOKENS.junior2].sort());
    const aviso = para(TOKENS.junior1)[0];
    assert.deepEqual([aviso?.titulo, aviso?.texto], [TITULO_PUSH_SUPORTE, TEXTO_PUSH_SUPORTE]);
    const dados = dadosPushSchema.parse(aviso?.dados);
    assert.equal(dados.identidadeId, suporteId, "o toque abre COMO Suporte");
    assert.ok(!JSON.stringify(aviso).includes("Junior") && !JSON.stringify(aviso).includes("pu_junior"));
  });

  it("Suporte responde: a cliente recebe 'Suporte'; quem operou (Junior) não recebe push do próprio envio", async () => {
    const conversaId = await conversaCom(ana, "suporte");
    await enviarTexto(como(junior, suporteId), conversaId, "Olá, Ana!");
    assert.deepEqual(enviados.map((mensagem) => mensagem.token), [TOKENS.ana]);
    assert.equal(para(TOKENS.ana)[0]?.titulo, "Suporte");
  });

  it("autor nunca recebe: Junior escreve, como pessoa, ao Suporte que ele mesmo opera → nenhum push", async () => {
    const conversaId = await conversaCom(junior, "suporte");
    await enviarTexto(junior, conversaId, "teste interno");
    assert.equal(enviados.length, 0);
  });

  it("um fato = no máximo um push por aparelho, mesmo alcançado por duas identidades ou publicado duas vezes", async () => {
    const evento: EventoDominioMensagens = {
      tipo: "notificacao-nova-mensagem",
      conversaId: randomUUID(),
      mensagemId: randomUUID(),
      remetente: { identidadeId: ana.identidadeId, tipo: "pessoal", nomeExibicao: "Ana Souza", nomeUsuario: "pu_ana" },
      previaConteudo: "x",
      conteudoTruncado: false,
      criadoEm: new Date(),
      tipoMensagem: "texto",
      operadorUsuarioId: await usuarioDe(ana),
      destinatariosIdentidadeIds: [junior.identidadeId, restaurante.identidadeId, suporteId],
    };
    ctx.eventosMensagens.publicar(evento);
    ctx.eventosMensagens.publicar(evento);
    await servico.ocioso();
    assert.deepEqual(enviados.map((mensagem) => mensagem.token).sort(), [TOKENS.junior1, TOKENS.junior2].sort());
  });

  it("sessão vencida: o aparelho dela deixa de receber", async () => {
    const { sessaoId } = (await dispositivo(instalacoes.caio)) ?? { sessaoId: "" };
    const [original] = await ctx.banco.select({ expiraEm: sessions.expiresAt }).from(sessions).where(eq(sessions.id, sessaoId));
    await ctx.banco.update(sessions).set({ expiresAt: new Date(Date.now() - 60_000) }).where(eq(sessions.id, sessaoId));
    const conversaId = await conversaCom(beto, "pu_caio");
    await enviarTexto(beto, conversaId, "oi");
    assert.equal(para(TOKENS.caio).length, 0);
    await ctx.banco.update(sessions).set({ expiresAt: original?.expiraEm ?? new Date() }).where(eq(sessions.id, sessaoId));
  });

  it("quem não opera a identidade não recebe: Caio nunca recebe o que é do Restaurante, do Suporte ou da Ana", async () => {
    for (const nomeUsuario of ["pu_restaurante", "suporte", "pu_ana"]) {
      await enviarTexto(beto, await conversaCom(beto, nomeUsuario), "oi");
    }
    assert.equal(para(TOKENS.caio).length, 0);
    assert.ok(enviados.length >= 3);
  });
});

describe("provedor: token inválido, recibos e falha", () => {
  it("ticket DeviceNotRegistered invalida o token na hora; o próximo aviso já não vai a ele", async () => {
    const instalacao = randomUUID();
    const morto = token("beto-desinstalado");
    await registrar(beto, instalacao, morto);
    respostaPorToken.set(morto, { status: "erro", erro: ERRO_DISPOSITIVO_NAO_REGISTRADO });
    const conversaId = await conversaCom(ana, "pu_beto");
    await enviarTexto(ana, conversaId, "um");
    assert.ok((await dispositivo(instalacao))?.invalidadoEm);
    enviados.length = 0;
    await enviarTexto(ana, conversaId, "dois");
    assert.equal(para(morto).length, 0);
    assert.equal(para(TOKENS.beto).length, 1, "o outro aparelho do Beto continua");
    await ctx.banco.delete(dispositivosPush).where(eq(dispositivosPush.instalacaoId, instalacao));
  });

  it("recibo DeviceNotRegistered (consultado ~15 min depois) também invalida; recibo ok não mexe", async () => {
    const instalacao = randomUUID();
    const tokenAlvo = token("beto-recibo");
    await registrar(beto, instalacao, tokenAlvo);
    respostaPorToken.set(tokenAlvo, { status: "ok", id: "ticket-recibo-ruim" });
    respostaPorToken.set(TOKENS.beto, { status: "ok", id: "ticket-recibo-bom" });
    recibos.set("ticket-recibo-ruim", { status: "erro", erro: ERRO_DISPOSITIVO_NAO_REGISTRADO });
    recibos.set("ticket-recibo-bom", { status: "ok" });
    await enviarTexto(ana, await conversaCom(ana, "pu_beto"), "recibo");
    await servico.verificarRecibos();
    assert.equal((await dispositivo(instalacao))?.invalidadoEm, null, "antes de 15 min, nada é consultado");
    relogio += 16 * 60_000;
    await servico.verificarRecibos();
    assert.ok((await dispositivo(instalacao))?.invalidadoEm);
    assert.equal((await dispositivo(instalacoes.beto))?.invalidadoEm, null);
    await ctx.banco.delete(dispositivosPush).where(eq(dispositivosPush.instalacaoId, instalacao));
  });

  it("provedor fora do ar: a mensagem existe e chega pelo realtime; a falha só é registrada", async () => {
    provedorFalha = true;
    const falhasAntes = falhas.length;
    const conversaId = await conversaCom(ana, "pu_beto");
    const enviada = await enviarTexto(ana, conversaId, "mesmo sem push");
    const historico = await chamar(beto, "GET", `/conversas/${conversaId}/mensagens`);
    assert.ok(JSON.stringify(historico.corpo).includes(String(enviada.id)));
    assert.equal(falhas.length, falhasAntes + 1);
  });
});

describe("agendamentos: só o aviso específico do Jaaa", () => {
  const avisosDeMensagem = () => enviados.filter((mensagem) => mensagem.canal === CANAIS_PUSH.mensagens.id);
  const avisosDeAgenda = () => enviados.filter((mensagem) => mensagem.canal === CANAIS_PUSH.agendamentos.id);
  let agendamentoId = "";

  it("cliente agenda: a profissional recebe UM push 'Novo agendamento' (o card na conversa não gera o genérico)", async () => {
    const criado = await chamar(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.corte, inicio: instante("09:00") });
    assert.equal(criado.status, 201, JSON.stringify(criado.corpo));
    agendamentoId = String(criado.corpo.id);
    await aguardarAte(() => enviados.length > 0);
    await esperar(200);
    await servico.ocioso();
    assert.equal(avisosDeMensagem().length, 0, "sem push genérico do card");
    assert.deepEqual(avisosDeAgenda().map((mensagem) => [mensagem.token, mensagem.titulo]), [[TOKENS.lia, "Novo agendamento"]]);
    assert.deepEqual(dadosPushSchema.parse(avisosDeAgenda()[0]?.dados), { v: 1, destino: "agendamento", identidadeId: lia.identidadeId, agendamentoId, papel: "profissional" });
  });

  it("reagendar e cancelar: um push para a OUTRA parte, nunca para quem agiu", async () => {
    assert.equal((await chamar(ana, "POST", `/agendamentos/${agendamentoId}/reagendar`, { inicio: instante("13:00") })).status, 200);
    await aguardarAte(() => enviados.length > 0);
    await servico.ocioso();
    assert.deepEqual(avisosDeAgenda().map((mensagem) => [mensagem.token, mensagem.titulo]), [[TOKENS.lia, "Agendamento reagendado"]]);
    enviados.length = 0;
    assert.equal((await chamar(lia, "POST", `/profissional/agendamentos/${agendamentoId}/cancelar`)).status, 200);
    await aguardarAte(() => enviados.length > 0);
    await servico.ocioso();
    assert.deepEqual(avisosDeAgenda().map((mensagem) => [mensagem.token, mensagem.titulo]), [[TOKENS.ana, "Agendamento cancelado"]]);
    assert.equal(dadosPushSchema.parse(avisosDeAgenda()[0]?.dados).identidadeId, ana.identidadeId);
    assert.equal(avisosDeMensagem().length, 0);
  });

  it("lembretes de 24 h e de 1 h: push para a cliente, um por ocorrência (a rotina repetida não reenvia)", async () => {
    const criado = await chamar(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.corte, inicio: instante("15:00") });
    assert.equal(criado.status, 201);
    await aguardarAte(() => enviados.length > 0);
    await servico.ocioso();
    enviados.length = 0;
    const inicio = new Date(instante("15:00")).getTime();
    for (const antes of [24 * 60, 60]) {
      const momento = new Date(inicio - antes * 60_000 + 60_000);
      await processarLembretes({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens }, momento);
      await processarLembretes({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens }, momento);
      await servico.ocioso();
    }
    assert.deepEqual(avisosDeAgenda().map((mensagem) => [mensagem.token, mensagem.titulo]), [
      [TOKENS.ana, "Lembrete de atendimento"],
      [TOKENS.ana, "Lembrete de atendimento"],
    ]);
  });
});

describe("som dos avisos: escolha da CONTA, por categoria (padrão: ligado)", () => {
  const preferencias = (pessoa: Pessoa) => chamar(pessoa, "GET", "/preferencias-push");
  const mudar = (pessoa: Pessoa, corpo: unknown) => chamar(pessoa, "PATCH", "/preferencias-push", corpo);
  const linha = async (pessoa: Pessoa) => (await ctx.banco.select().from(preferenciasPush).where(eq(preferenciasPush.usuarioId, await usuarioDe(pessoa))))[0];

  it("padrão sem nada gravado: som ligado para mensagens e para agendamentos; sem sessão 401", async () => {
    assert.deepEqual(await preferencias(beto), { status: 200, corpo: { somMensagens: true, somAgendamentos: true } });
    assert.equal(await linha(beto), undefined, "ler não grava nada");
    assert.equal((await preferencias({ ...beto, cookie: "" })).status, 401);
    assert.equal((await mudar({ ...beto, cookie: "" }, { somMensagens: false })).status, 401);
  });

  it("corpo vazio, tipo errado ou com usuarioId: 400 e nada muda", async () => {
    for (const corpo of [{}, { somMensagens: "nao" }, { somMensagens: false, usuarioId: await usuarioDe(caio) }]) {
      assert.equal((await mudar(beto, corpo)).status, 400, JSON.stringify(corpo));
    }
    assert.equal(await linha(beto), undefined);
    assert.equal(await linha(caio), undefined, "a conta nunca vem do corpo");
  });

  it("desligar SÓ mensagens: grava no banco, a outra categoria fica ligada e a mensagem vai ao canal sem som", async () => {
    assert.deepEqual(await mudar(beto, { somMensagens: false }), { status: 200, corpo: { somMensagens: false, somAgendamentos: true } });
    assert.deepEqual(await preferencias(beto), { status: 200, corpo: { somMensagens: false, somAgendamentos: true } }, "persistida");
    assert.equal((await linha(beto))?.somMensagens, false);
    await enviarTexto(ana, await conversaCom(ana, "pu_beto"), "sem som");
    assert.deepEqual(para(TOKENS.beto).map((aviso) => [aviso.canal, aviso.comSom]), [[CANAIS_PUSH.mensagensSemSom.id, false]]);
    // A escolha é do Beto: a Ana, respondendo-lhe, continua com som.
    enviados.length = 0;
    await enviarTexto(beto, await conversaCom(beto, "pu_ana"), "resposta");
    assert.deepEqual(para(TOKENS.ana).map((aviso) => aviso.canal), [CANAIS_PUSH.mensagens.id]);
  });

  it("religar: volta ao canal com som (o mesmo id de sempre)", async () => {
    assert.deepEqual(await mudar(beto, { somMensagens: true }), { status: 200, corpo: { somMensagens: true, somAgendamentos: true } });
    await enviarTexto(ana, await conversaCom(ana, "pu_beto"), "com som de novo");
    assert.deepEqual(para(TOKENS.beto).map((aviso) => [aviso.canal, aviso.comSom]), [[CANAIS_PUSH.mensagens.id, true]]);
  });

  it("desligar SÓ agendamentos: o aviso de agendamento vai sem som; as mensagens da mesma conta seguem com som", async () => {
    assert.deepEqual(await mudar(lia, { somAgendamentos: false }), { status: 200, corpo: { somMensagens: true, somAgendamentos: false } });
    const criado = await chamar(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.corte, inicio: instante("17:00") });
    assert.equal(criado.status, 201, JSON.stringify(criado.corpo));
    await aguardarAte(() => para(TOKENS.lia).length > 0);
    await esperar(200);
    await servico.ocioso();
    assert.deepEqual(para(TOKENS.lia).map((aviso) => [aviso.titulo, aviso.canal, aviso.comSom]), [["Novo agendamento", CANAIS_PUSH.agendamentosSemSom.id, false]]);
    enviados.length = 0;
    await enviarTexto(ana, await conversaCom(ana, "pu_lia"), "oi, Lia");
    assert.deepEqual(para(TOKENS.lia).map((aviso) => aviso.canal), [CANAIS_PUSH.mensagens.id]);
    await mudar(lia, { somAgendamentos: true });
  });

  it("vale para todos os aparelhos da conta e para toda identidade que ela opera (empresa e Suporte)", async () => {
    await mudar(junior, { somMensagens: false });
    await enviarTexto(ana, await conversaCom(ana, "pu_restaurante"), "empresa");
    await enviarTexto(ana, await conversaCom(ana, "suporte"), "suporte");
    assert.equal(enviados.length, 4);
    assert.ok(enviados.every((aviso) => aviso.canal === CANAIS_PUSH.mensagensSemSom.id && [TOKENS.junior1, TOKENS.junior2].includes(aviso.token)));
    await mudar(junior, { somMensagens: true });
  });
});
