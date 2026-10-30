import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { agendamentos, conversas, mensagens, perfisProfissionais } from "@jaa/banco/schema";
import {
  agendamentoSchema,
  dataLocalDoInstante,
  detalheAgendamentoSchema,
  paginaMensagensSchema,
  resumoNaoLidasSchema,
  respostaPerfilProfissionalSchema,
  somarDias,
  type Mensagem,
  type PerfilProfissionalDoDono,
} from "@jaa/contratos";
import { and, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { chaveConversaDireta } from "../src/features/conversas/repositorios/repositorio-conversas.js";
import type { EventoDominioMensagens } from "../src/features/mensagens/lib/eventos-mensagens.js";
import { agendaDoPerfil, apagarAgendamentosDosPerfis, gravarAgendamentoDireto } from "./apoio/agendamentos.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * AGENDAMENTO NA CONVERSA: confirmar um agendamento põe o card na conversa direta canônica entre
 * cliente e profissional (existente ou criada ali), na mesma transação; o card é UM por agendamento,
 * visto pelos dois, e mostra sempre o estado e o horário atuais — mudanças republicam o MESMO card.
 * Lia: profissional (Corte 60 min R$ 40, Barba 30 min R$ 20; terça 08–12 e 14–18). Ana, Beto e Caio
 * são clientes; Caio também é o terceiro que não vê nada.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 4 }, (_, i) => `+553198711900${i}`), prefixoIp: "198.18.119." });
let lia: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
let caio: Pessoa;
const ids = { corte: "", barba: "", perfilLia: "" };
let eventos: EventoDominioMensagens[] = [];

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(semanas = 0): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return somarDias(data, semanas * 7);
  }
}
const instante = (hora: string, data = proximaTerca()) => new Date(`${data}T${hora}:00-03:00`).toISOString();

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown) {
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

async function agendar(cliente: Pessoa, servicoId: string, hora: string, idCliente = randomUUID(), data = proximaTerca()) {
  return chamar(cliente, "POST", "/agendamentos", { idCliente, profissionalIdentidadeId: lia.identidadeId, servicoId, inicio: instante(hora, data) });
}

async function agendado(cliente: Pessoa, servicoId: string, hora: string, data = proximaTerca()) {
  const resposta = await agendar(cliente, servicoId, hora, randomUUID(), data);
  assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
  return agendamentoSchema.parse(resposta.corpo);
}

// Conversas diretas (do par) e cards de um agendamento, direto do banco.
async function conversasDoPar(a: Pessoa, b: Pessoa) {
  return ctx.banco.select({ id: conversas.id }).from(conversas).where(eq(conversas.chaveDireta, chaveConversaDireta(a.identidadeId, b.identidadeId)));
}
async function cardsDe(agendamentoId: string) {
  return ctx.banco.select({ id: mensagens.id, conversaId: mensagens.conversaId, remetente: mensagens.remetenteIdentidadeId }).from(mensagens).where(eq(mensagens.agendamentoId, agendamentoId));
}
async function historico(pessoa: Pessoa, conversaId: string): Promise<{ status: number; mensagens: Mensagem[] }> {
  const resposta = await chamar(pessoa, "GET", `/conversas/${conversaId}/mensagens`);
  return { status: resposta.status, mensagens: resposta.status === 200 ? paginaMensagensSchema.parse(resposta.corpo).mensagens : [] };
}
async function cardVistoPor(pessoa: Pessoa, agendamentoId: string): Promise<Mensagem> {
  const [card] = await cardsDe(agendamentoId);
  assert.ok(card);
  const visto = (await historico(pessoa, card.conversaId)).mensagens.find((mensagem) => mensagem.agendamento?.id === agendamentoId);
  assert.ok(visto, "card não visto");
  return visto;
}
type EventoDeMensagem = Extract<EventoDominioMensagens, { tipo: "mensagem-criada" | "mensagem-atualizada" }>;
const eventosDoCard = (agendamentoId: string) =>
  eventos.filter((evento): evento is EventoDeMensagem => (evento.tipo === "mensagem-criada" || evento.tipo === "mensagem-atualizada") && evento.mensagem.agendamentoId === agendamentoId);

async function profissional(pessoa: Pessoa) {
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
  for (const servico of [
    { nome: "Corte", duracaoMinutos: 60, precoCentavos: 4000 },
    { nome: "Barba", duracaoMinutos: 30, precoCentavos: 2000 },
  ])
    perfil = await exigir(pessoa, "POST", `/profissional/perfil/atividades/${atividade}/servicos`, servico);
  await exigir(pessoa, "PATCH", `/profissional/perfil/atividades/${atividade}/configuracao`, { permiteAgendamento: true });
  await exigir(pessoa, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 0, intervaloMinutos: 0, janelaMaximaDias: 60 });
  await exigir(pessoa, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  perfil = await exigir(pessoa, "POST", "/profissional/perfil/ativar");
  const porNome = (nome: string) => perfil.atividades.flatMap((item) => item.servicosOferecidos).find((servico) => servico.nome === nome)?.id ?? "";
  return { perfilId: perfil.id, corte: porNome("Corte"), barba: porNome("Barba") };
}

before(async () => {
  await ctx.iniciar();
  lia = await ctx.criarPessoa(0, "cv_lia", "Lia");
  ana = await ctx.criarPessoa(1, "cv_ana", "Ana");
  beto = await ctx.criarPessoa(2, "cv_beto", "Beto");
  caio = await ctx.criarPessoa(3, "cv_caio", "Caio");
  const daLia = await profissional(lia);
  ids.corte = daLia.corte;
  ids.barba = daLia.barba;
  ids.perfilLia = daLia.perfilId;
  ctx.eventosMensagens.inscrever((evento) => eventos.push(evento));
});

beforeEach(() => {
  eventos = [];
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, [ids.perfilLia].filter(Boolean));
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [lia, ana, beto, caio].filter(Boolean).map((p) => p.identidadeId)));
  await ctx.encerrar();
});

describe("conversa do agendamento", () => {
  it("sem conversa prévia: cria UMA conversa, com o card enviado pelo cliente e publicado aos dois", async () => {
    assert.equal((await conversasDoPar(ana, lia)).length, 0);
    const agendamento = await agendado(ana, ids.corte, "09:00");
    const [conversa] = await conversasDoPar(ana, lia);
    assert.ok(conversa);
    assert.equal((await conversasDoPar(ana, lia)).length, 1);
    const cards = await cardsDe(agendamento.id);
    assert.equal(cards.length, 1);
    assert.equal(cards[0]?.conversaId, conversa.id);
    assert.equal(cards[0]?.remetente, ana.identidadeId);

    const publicados = eventosDoCard(agendamento.id);
    assert.equal(publicados.length, 1);
    assert.equal(publicados[0]?.tipo, "mensagem-criada");
    assert.deepEqual([...(publicados[0]?.destinatariosIdentidadeIds ?? [])].sort(), [ana.identidadeId, lia.identidadeId].sort());
  });

  it("conversa já existente é reutilizada (o card entra depois das mensagens que já havia)", async () => {
    const aberta = await chamar(beto, "POST", "/conversas/diretas", { nomeUsuario: "cv_lia" });
    assert.ok(aberta.status < 300, JSON.stringify(aberta.corpo));
    const conversaId = String(aberta.corpo.id ?? aberta.corpo.conversaId);
    const texto = await chamar(beto, "POST", `/conversas/${conversaId}/mensagens`, { idCliente: randomUUID(), conteudo: "Oi, Lia! Vou marcar." });
    assert.ok(texto.status < 300, JSON.stringify(texto.corpo));

    const agendamento = await agendado(beto, ids.barba, "10:00");
    assert.equal((await conversasDoPar(beto, lia)).length, 1);
    const [card] = await cardsDe(agendamento.id);
    assert.equal(card?.conversaId, conversaId);
    const vistas = (await historico(beto, conversaId)).mensagens;
    assert.deepEqual(vistas.map((mensagem) => mensagem.tipo), ["texto", "agendamento"]);
  });

  it("dois clientes diferentes: cada um na SUA conversa com a profissional", async () => {
    const daAna = await agendado(ana, ids.barba, "11:00");
    const doBeto = await agendado(beto, ids.barba, "11:30");
    const [cardAna] = await cardsDe(daAna.id);
    const [cardBeto] = await cardsDe(doBeto.id);
    assert.ok(cardAna && cardBeto);
    assert.notEqual(cardAna.conversaId, cardBeto.conversaId);
    assert.equal((await conversasDoPar(ana, lia)).length, 1);
    assert.equal((await conversasDoPar(beto, lia)).length, 1);
  });

  it("retry e clique duplo: um agendamento, uma conversa, um card, um aviso", async () => {
    const tentativa = randomUUID();
    const [um, dois] = await Promise.all([agendar(caio, ids.corte, "14:00", tentativa), agendar(caio, ids.corte, "14:00", tentativa)]);
    assert.deepEqual([um.status, dois.status].sort(), [200, 201]);
    const repetido = await agendar(caio, ids.corte, "14:00", tentativa);
    assert.equal(repetido.status, 200);
    assert.equal(um.corpo.id, dois.corpo.id);
    const [quantos] = await ctx.banco.select({ total: sql<number>`count(*)::int` }).from(agendamentos).where(eq(agendamentos.clienteIdentidadeId, caio.identidadeId));
    assert.equal(quantos?.total, 1);
    assert.equal((await conversasDoPar(caio, lia)).length, 1);
    assert.equal((await cardsDe(String(um.corpo.id))).length, 1);
    assert.equal(eventosDoCard(String(um.corpo.id)).length, 1);
  });
});

describe("quem vê o card", () => {
  it("cliente e profissional veem o MESMO card, com os dados do agendamento; outro usuário não vê a conversa", async () => {
    const agendamento = await agendado(ana, ids.corte, "15:00");
    const daAna = await cardVistoPor(ana, agendamento.id);
    const daLia = await cardVistoPor(lia, agendamento.id);
    assert.equal(daAna.id, daLia.id);
    assert.equal(daAna.tipo, "agendamento");
    assert.equal(daAna.conteudo, "");
    assert.equal(daAna.pedido, null);
    assert.deepEqual(daAna.agendamento, { id: agendamento.id, status: "confirmado", clienteIdentidadeId: ana.identidadeId, servicoNome: "Corte", data: proximaTerca(), hora: "15:00", duracaoMinutos: 60, precoCentavos: 4000, viaEmpresa: false, etapa: "agendado" });
    assert.deepEqual(daLia.agendamento, daAna.agendamento);

    const [card] = await cardsDe(agendamento.id);
    assert.equal((await historico(caio, card?.conversaId ?? "")).status, 404);
  });

  it("para a profissional, o card é mensagem nova: conta como não lida", async () => {
    const agendamento = await agendado(beto, ids.corte, "16:00");
    const [card] = await cardsDe(agendamento.id);
    const resumo = resumoNaoLidasSchema.parse((await chamar(lia, "GET", "/conversas/nao-lidas")).corpo);
    assert.ok((resumo.conversas.find((item) => item.conversaId === card?.conversaId)?.naoLidas ?? 0) >= 1);
  });

  it("'Ver agendamento': o id do card abre o detalhe certo de cada lado (e só dele)", async () => {
    const agendamento = await agendado(ana, ids.barba, "17:00");
    const card = await cardVistoPor(lia, agendamento.id);
    const id = card.agendamento?.id ?? "";
    const comoCliente = await chamar(ana, "GET", `/agendamentos/${id}`);
    const comoProfissional = await chamar(lia, "GET", `/profissional/agendamentos/${id}`);
    assert.equal(detalheAgendamentoSchema.parse(comoCliente.corpo).agendamento.papel, "cliente");
    assert.equal(detalheAgendamentoSchema.parse(comoProfissional.corpo).agendamento.papel, "profissional");
    assert.equal((await chamar(caio, "GET", `/agendamentos/${id}`)).status, 404);
  });
});

describe("o card acompanha o agendamento", () => {
  it("reagendar atualiza a data/hora do MESMO card (sem card novo; preço e serviço continuam)", async () => {
    const agendamento = await agendado(ana, ids.corte, "08:00", proximaTerca(1));
    const antes = await cardVistoPor(ana, agendamento.id);
    eventos = [];
    const reagendado = await chamar(lia, "POST", `/profissional/agendamentos/${agendamento.id}/reagendar`, { inicio: instante("10:00", proximaTerca(1)) });
    assert.equal(reagendado.status, 200, JSON.stringify(reagendado.corpo));

    assert.equal((await cardsDe(agendamento.id)).length, 1);
    const depois = await cardVistoPor(ana, agendamento.id);
    assert.equal(depois.id, antes.id);
    assert.equal(depois.agendamento?.hora, "10:00");
    assert.equal(depois.agendamento?.data, proximaTerca(1));
    assert.equal(depois.agendamento?.precoCentavos, 4000);
    assert.equal(depois.agendamento?.servicoNome, "Corte");
    const publicados = eventosDoCard(agendamento.id);
    assert.deepEqual(publicados.map((evento) => evento.tipo), ["mensagem-atualizada"]);
    assert.equal(publicados[0]?.mensagem.agendamento?.hora, "10:00");

    // Repetir o mesmo reagendamento não muda nada nem republica.
    eventos = [];
    await chamar(lia, "POST", `/profissional/agendamentos/${agendamento.id}/reagendar`, { inicio: instante("10:00", proximaTerca(1)) });
    assert.equal(eventosDoCard(agendamento.id).length, 0);
  });

  it("cancelar atualiza o status do card para os dois", async () => {
    const agendamento = await agendado(beto, ids.barba, "09:00", proximaTerca(1));
    eventos = [];
    assert.equal((await chamar(beto, "POST", `/agendamentos/${agendamento.id}/cancelar`)).status, 200);
    assert.equal((await cardVistoPor(lia, agendamento.id)).agendamento?.status, "cancelado");
    assert.equal((await cardVistoPor(beto, agendamento.id)).agendamento?.status, "cancelado");
    const publicados = eventosDoCard(agendamento.id);
    assert.equal(publicados.length, 1);
    assert.equal(publicados[0]?.tipo, "mensagem-atualizada");
    assert.deepEqual([...(publicados[0]?.destinatariosIdentidadeIds ?? [])].sort(), [beto.identidadeId, lia.identidadeId].sort());
  });

  it("concluído e não compareceu atualizam o status do card", async () => {
    const passado = (horasAtras: number, cliente: Pessoa) => {
      const inicio = new Date(Date.now() - horasAtras * 3_600_000);
      inicio.setUTCSeconds(0, 0);
      return gravarAgendamentoDireto(
        ctx.banco,
        { perfilId: ids.perfilLia, servicoOferecidoId: ids.corte, clienteIdentidadeId: cliente.identidadeId, inicio, fim: new Date(inicio.getTime() + 3_600_000), servicoNome: "Corte", atividadeNome: "Cabeleireiro", precoCentavos: 4000, duracaoMinutos: 60, fusoHorario: "America/Sao_Paulo", idCliente: randomUUID() },
        lia.identidadeId,
      );
    };
    const concluido = await passado(30, ana);
    const faltou = await passado(50, ana);
    assert.equal((await chamar(lia, "POST", `/profissional/agendamentos/${concluido}/concluir`)).status, 200);
    assert.equal((await chamar(lia, "POST", `/profissional/agendamentos/${faltou}/nao-compareceu`)).status, 200);
    assert.equal((await cardVistoPor(ana, concluido)).agendamento?.status, "concluido");
    assert.equal((await cardVistoPor(ana, faltou)).agendamento?.status, "nao_compareceu");
    // Os dois cards estão na MESMA conversa Ana↔Lia de sempre.
    assert.equal((await conversasDoPar(ana, lia)).length, 1);
  });
});

describe("integridade", () => {
  it("o card não é apagado para todos (só para mim)", async () => {
    const agendamento = await agendado(ana, ids.barba, "15:30", proximaTerca(1));
    const card = await cardVistoPor(ana, agendamento.id);
    const todos = await chamar(ana, "DELETE", `/conversas/${card.conversaId}/mensagens/${card.id}?escopo=todos`);
    assert.equal(todos.status, 409);
    assert.equal(todos.corpo.codigo, "MENSAGEM_NAO_EXCLUIVEL_PARA_TODOS");
    await assert.rejects(ctx.banco.update(mensagens).set({ conteudo: "", excluidaParaTodosEm: new Date() }).where(eq(mensagens.id, card.id)));
    assert.equal((await chamar(lia, "DELETE", `/conversas/${card.conversaId}/mensagens/${card.id}?escopo=mim`)).status, 200);
    assert.equal((await historico(lia, card.conversaId)).mensagens.some((mensagem) => mensagem.id === card.id), false);
    assert.ok((await historico(ana, card.conversaId)).mensagens.some((mensagem) => mensagem.id === card.id));
  });

  it("o BANCO recusa card duplicado, card fora da conversa do par e agendamento sem card", async () => {
    const agendamento = await agendado(beto, ids.corte, "14:00", proximaTerca(1));
    const [card] = await cardsDe(agendamento.id);
    assert.ok(card);
    const novoCard = (conversaId: string, remetente: string) =>
      ctx.banco.insert(mensagens).values({ conversaId, remetenteIdentidadeId: remetente, idCliente: randomUUID(), tipo: "agendamento", conteudo: "", agendamentoId: agendamento.id });
    await assert.rejects(novoCard(card.conversaId, beto.identidadeId), (erro: { cause?: { constraint?: string } }) => erro.cause?.constraint === "mensagens_agendamento_unico");
    // Conversa Ana↔Beto: não é a do par do agendamento.
    const aberta = await chamar(ana, "POST", "/conversas/diretas", { nomeUsuario: "cv_beto" });
    const outraConversa = String(aberta.corpo.id ?? aberta.corpo.conversaId);
    await assert.rejects(novoCard(outraConversa, beto.identidadeId), (erro: { cause?: { constraint?: string } }) => erro.cause?.constraint === "mensagens_agendamento_coerente");
    // Agendamento gravado sem card: recusado no commit.
    await assert.rejects(
      ctx.banco.insert(agendamentos).values({ perfilId: ids.perfilLia, agendaId: agendaDoPerfil(ids.perfilLia), servicoOferecidoId: ids.corte, clienteIdentidadeId: caio.identidadeId, inicio: new Date(instante("16:00", proximaTerca(2))), fim: new Date(new Date(instante("16:00", proximaTerca(2))).getTime() + 3_600_000), servicoNome: "Corte", atividadeNome: "Cabeleireiro", precoCentavos: 4000, duracaoMinutos: 60, fusoHorario: "America/Sao_Paulo", idCliente: randomUUID() }),
      (erro: { cause?: { constraint?: string } }) => erro.cause?.constraint === "agendamentos_com_card",
    );
  });

  it("bloqueio entre as pessoas impede o agendamento: nada de agendamento, conversa ou card", async () => {
    assert.ok((await chamar(lia, "POST", "/bloqueios", { identidadeId: caio.identidadeId })).status < 300);
    const conversasAntes = (await conversasDoPar(caio, lia)).length;
    const resposta = await agendar(caio, ids.barba, "17:30", randomUUID(), proximaTerca(2));
    assert.equal(resposta.status, 403);
    assert.equal(resposta.corpo.codigo, "COMUNICACAO_BLOQUEADA");
    const [quantos] = await ctx.banco
      .select({ total: sql<number>`count(*)::int` })
      .from(agendamentos)
      .where(and(eq(agendamentos.clienteIdentidadeId, caio.identidadeId), eq(agendamentos.inicio, new Date(instante("17:30", proximaTerca(2))))));
    assert.equal(quantos?.total, 0);
    assert.equal((await conversasDoPar(caio, lia)).length, conversasAntes);
    assert.ok((await chamar(lia, "DELETE", `/bloqueios/${caio.identidadeId}`)).status < 300);
  });
});
