import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { perfisProfissionais } from "@jaa/banco/schema";
import { dataLocalDoInstante, paginaMensagensSchema, resumoNaoLidasSchema, respostaPerfilProfissionalSchema, somarDias, type PerfilProfissionalDoDono } from "@jaa/contratos";
import { inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { EventoDominioMensagens } from "../src/features/mensagens/lib/eventos-mensagens.js";
import { apagarAgendamentosDosPerfis } from "./apoio/agendamentos.js";
import { aguardarAte, criarAmbienteIntegracao, esperar, type Pessoa } from "./apoio/integracao.js";

/*
 * UM AVISO POR FATO: o card de agendamento entra na conversa (realtime, não lidas), mas o aviso ao
 * destinatário é só o do Jaaa ("Novo agendamento", reagendado, cancelado) — nunca também o genérico de
 * "nova mensagem". Texto (e os outros tipos) continuam notificando como sempre.
 * Lia: profissional. Ana e Beto: clientes.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 3 }, (_, i) => `+553198712300${i}`), prefixoIp: "198.18.123." });
let lia: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
const ids = { corte: "", perfil: "" };
let eventos: EventoDominioMensagens[] = [];

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return data;
  }
}
const instante = (hora: string) => new Date(`${proximaTerca()}T${hora}:00-03:00`).toISOString();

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

// Avisos que cada identidade recebeu, por tipo (o genérico é publicado de forma assíncrona: espera-se um pouco).
const avisosPara = (pessoa: Pessoa) => ({
  genericos: eventos.filter((evento) => evento.tipo === "notificacao-nova-mensagem" && evento.destinatariosIdentidadeIds.includes(pessoa.identidadeId)),
  doJaaa: eventos.filter((evento) => evento.tipo === "notificacao-jaa" && evento.destinatariosIdentidadeIds.includes(pessoa.identidadeId)),
});
const cardsPublicados = (tipo: "mensagem-criada" | "mensagem-atualizada") =>
  eventos.filter((evento): evento is Extract<EventoDominioMensagens, { tipo: typeof tipo }> => evento.tipo === tipo && evento.mensagem.tipo === "agendamento");

before(async () => {
  await ctx.iniciar();
  lia = await ctx.criarPessoa(0, "ad_lia", "Lia");
  ana = await ctx.criarPessoa(1, "ad_ana", "Ana");
  beto = await ctx.criarPessoa(2, "ad_beto", "Beto");
  await exigir(lia, "POST", "/profissional/perfil");
  await exigir(lia, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigir(lia, "PUT", "/profissional/perfil/base/ponto", { latitude: -19.9191, longitude: -43.9386 });
  let perfil = await exigir(lia, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  const atividade = perfil.atividades[0]?.id ?? "";
  await exigir(lia, "PUT", `/profissional/perfil/atividades/${atividade}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }] });
  perfil = await exigir(lia, "POST", `/profissional/perfil/atividades/${atividade}/servicos`, { nome: "Corte", duracaoMinutos: 60, precoCentavos: 4000 });
  await exigir(lia, "PATCH", `/profissional/perfil/atividades/${atividade}/configuracao`, { permiteAgendamento: true });
  await exigir(lia, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 0 });
  await exigir(lia, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  perfil = await exigir(lia, "POST", "/profissional/perfil/ativar");
  ids.corte = perfil.atividades[0]?.servicosOferecidos[0]?.id ?? "";
  ids.perfil = perfil.id;
  ctx.eventosMensagens.inscrever((evento) => eventos.push(evento));
});

beforeEach(() => {
  eventos = [];
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, [ids.perfil].filter(Boolean));
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [lia.identidadeId]));
  await ctx.encerrar();
});

describe("um aviso por fato no agendamento", () => {
  it("cliente agenda → profissional recebe SÓ 'Novo agendamento'; o card chega aos dois e conta como não lida", async () => {
    const resposta = await chamar(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.corte, inicio: instante("09:00") });
    assert.equal(resposta.status, 201);
    await aguardarAte(() => avisosPara(lia).doJaaa.length === 1);
    await esperar(200);
    assert.equal(avisosPara(lia).genericos.length, 0, "sem o aviso genérico de mensagem");
    const [card] = cardsPublicados("mensagem-criada");
    assert.ok(card);
    assert.deepEqual([...card.destinatariosIdentidadeIds].sort(), [ana.identidadeId, lia.identidadeId].sort(), "realtime do card continua para os dois");

    const resumo = resumoNaoLidasSchema.parse((await chamar(lia, "GET", "/conversas/nao-lidas")).corpo);
    assert.equal(resumo.conversas.find((item) => item.conversaId === card.mensagem.conversaId)?.naoLidas, 1, "a conversa continua mostrando a novidade");
    for (const pessoa of [ana, lia]) {
      const pagina = paginaMensagensSchema.parse((await chamar(pessoa, "GET", `/conversas/${card.mensagem.conversaId}/mensagens`)).corpo);
      assert.ok(pagina.mensagens.some((mensagem) => mensagem.agendamento?.id === resposta.corpo.id), "card presente na conversa");
    }
  });

  it("profissional agenda → cliente recebe SÓ 'Novo agendamento'", async () => {
    const resposta = await chamar(lia, "POST", "/profissional/agendamentos", { idCliente: randomUUID(), clienteIdentidadeId: beto.identidadeId, servicoId: ids.corte, inicio: instante("10:00") });
    assert.equal(resposta.status, 201);
    await aguardarAte(() => avisosPara(beto).doJaaa.length === 1);
    await esperar(200);
    assert.equal(avisosPara(beto).genericos.length, 0);
    assert.equal(avisosPara(lia).doJaaa.length + avisosPara(lia).genericos.length, 0, "quem marcou não é avisado");
  });

  it("reagendar e cancelar atualizam o MESMO card e avisam uma vez só (o aviso do Jaaa)", async () => {
    const criado = await chamar(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.corte, inicio: instante("11:00") });
    const id = String(criado.corpo.id);
    await esperar(200);
    eventos = [];

    assert.equal((await chamar(ana, "POST", `/agendamentos/${id}/reagendar`, { inicio: instante("13:00") })).status, 200);
    await esperar(200);
    assert.deepEqual([avisosPara(lia).doJaaa.length, avisosPara(lia).genericos.length, cardsPublicados("mensagem-criada").length, cardsPublicados("mensagem-atualizada").length], [1, 0, 0, 1]);

    eventos = [];
    assert.equal((await chamar(lia, "POST", `/profissional/agendamentos/${id}/cancelar`)).status, 200);
    await esperar(200);
    assert.deepEqual([avisosPara(ana).doJaaa.length, avisosPara(ana).genericos.length, cardsPublicados("mensagem-criada").length, cardsPublicados("mensagem-atualizada").length], [1, 0, 0, 1]);
  });

  it("mensagem de TEXTO continua com o aviso genérico de sempre", async () => {
    const conversa = await chamar(ana, "POST", "/conversas/diretas", { nomeUsuario: "ad_lia" });
    assert.ok(conversa.status < 300);
    assert.equal((await chamar(ana, "POST", `/conversas/${String(conversa.corpo.id)}/mensagens`, { idCliente: randomUUID(), conteudo: "Oi, Lia!" })).status, 201);
    await aguardarAte(() => avisosPara(lia).genericos.length === 1);
    const [aviso] = avisosPara(lia).genericos;
    assert.equal(aviso?.tipo === "notificacao-nova-mensagem" ? aviso.previaConteudo : null, "Oi, Lia!");
  });
});
