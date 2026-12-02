import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { agendamentos, mensagens, notificacoes, perfisProfissionais } from "@jaa/banco/schema";
import {
  agendamentoSchema,
  dataLocalDoInstante,
  paginaNotificacoesSchema,
  respostaPerfilProfissionalSchema,
  somarDias,
  type Notificacao,
  type PerfilProfissionalDoDono,
} from "@jaa/contratos";
import { and, count, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { processarLembretes, proximoMomentoDeLembrete } from "../src/features/agendamentos/casos-de-uso/lembretes-agendamento.js";
import type { EventoDominioMensagens } from "../src/features/mensagens/lib/eventos-mensagens.js";
import { iniciarRotinaLembretes } from "../src/features/agendamentos/lib/rotina-lembretes.js";
import { criarRegistroAtividade } from "../src/lib/rotina-sob-demanda.js";
import { apagarAgendamentosDosPerfis, gravarAgendamentoDireto } from "./apoio/agendamentos.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * NOTIFICAÇÕES E LEMBRETES DO AGENDAMENTO: avisos do próprio Jaaa (persistidos, um por ocorrência e
 * destinatário), nunca mensagens na conversa. Lia: profissional em São Paulo; Rui: profissional em
 * Manaus (UTC−4). Ana e Beto marcam; Caio é o terceiro que não vê nada.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 5 }, (_, i) => `+553198712000${i}`), prefixoIp: "198.18.120." });
let lia: Pessoa;
let rui: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
let caio: Pessoa;
const ids = { corte: "", perfilLia: "", corteRui: "", perfilRui: "" };
let eventos: EventoDominioMensagens[] = [];
const MINUTO = 60_000;

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(semanas = 0): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return somarDias(data, semanas * 7);
  }
}
const instante = (hora: string, data = proximaTerca(), deslocamento = "-03:00") => new Date(`${data}T${hora}:00${deslocamento}`);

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

async function profissional(pessoa: Pessoa, fuso?: string) {
  await exigir(pessoa, "POST", "/profissional/perfil");
  if (fuso) await exigir(pessoa, "PATCH", "/profissional/perfil/preferencias", { fusoHorario: fuso });
  await exigir(pessoa, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigir(pessoa, "PUT", "/profissional/perfil/base/ponto", { latitude: -19.9191, longitude: -43.9386 });
  let perfil = await exigir(pessoa, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  const atividade = perfil.atividades.find((item) => item.atividadeId === CABELEIREIRO)?.id ?? "";
  await exigir(pessoa, "PUT", `/profissional/perfil/atividades/${atividade}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }] });
  perfil = await exigir(pessoa, "POST", `/profissional/perfil/atividades/${atividade}/servicos`, { nome: "Corte", duracaoMinutos: 60, precoCentavos: 4000 });
  await exigir(pessoa, "PATCH", `/profissional/perfil/atividades/${atividade}/configuracao`, { permiteAgendamento: true });
  await exigir(pessoa, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 0, intervaloMinutos: 0, janelaMaximaDias: 60 });
  await exigir(pessoa, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  perfil = await exigir(pessoa, "POST", "/profissional/perfil/ativar");
  return { perfilId: perfil.id, corte: perfil.atividades.flatMap((item) => item.servicosOferecidos).find((servico) => servico.nome === "Corte")?.id ?? "" };
}

async function agendar(cliente: Pessoa, inicio: Date, { profissional = lia, servicoId = ids.corte, idCliente = randomUUID() } = {}) {
  const resposta = await chamar(cliente, "POST", "/agendamentos", { idCliente, profissionalIdentidadeId: profissional.identidadeId, servicoId, inicio: inicio.toISOString() });
  assert.ok(resposta.status === 201 || resposta.status === 200, JSON.stringify(resposta.corpo));
  return agendamentoSchema.parse(resposta.corpo);
}

async function avisos(pessoa: Pessoa): Promise<{ itens: Notificacao[]; naoLidas: number }> {
  const resposta = await chamar(pessoa, "GET", "/notificacoes");
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  return paginaNotificacoesSchema.parse(resposta.corpo);
}
const doAgendamento = async (pessoa: Pessoa, agendamentoId: string, tipo?: Notificacao["tipo"]) =>
  (await avisos(pessoa)).itens.filter((aviso) => aviso.agendamento!.id === agendamentoId && (!tipo || aviso.tipo === tipo));
const lembretes = (agora: Date) => processarLembretes({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens }, agora);
const dataBr = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;
const avisosPublicados = () => eventos.filter((evento) => evento.tipo === "notificacao-jaa");

before(async () => {
  await ctx.iniciar();
  lia = await ctx.criarPessoa(0, "nt_lia", "Lia");
  rui = await ctx.criarPessoa(1, "nt_rui", "Rui");
  ana = await ctx.criarPessoa(2, "nt_ana", "Ana");
  beto = await ctx.criarPessoa(3, "nt_beto", "Beto");
  caio = await ctx.criarPessoa(4, "nt_caio", "Caio");
  const daLia = await profissional(lia);
  ids.corte = daLia.corte;
  ids.perfilLia = daLia.perfilId;
  const doRui = await profissional(rui, "America/Manaus");
  ids.corteRui = doRui.corte;
  ids.perfilRui = doRui.perfilId;
  ctx.eventosMensagens.inscrever((evento) => eventos.push(evento));
});

beforeEach(() => {
  eventos = [];
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, [ids.perfilLia, ids.perfilRui].filter(Boolean));
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [lia, rui, ana, beto, caio].filter(Boolean).map((p) => p.identidadeId)));
  await ctx.encerrar();
});

describe("avisos de eventos do agendamento", () => {
  it("novo agendamento avisa SÓ o profissional (persistido e em tempo real); retry não duplica", async () => {
    const tentativa = randomUUID();
    const agendamento = await agendar(ana, instante("09:00"), { idCliente: tentativa });
    await agendar(ana, instante("09:00"), { idCliente: tentativa });
    const daLia = await doAgendamento(lia, agendamento.id);
    assert.equal(daLia.length, 1);
    assert.equal(daLia[0]?.tipo, "agendamento_novo");
    assert.equal(daLia[0]?.titulo, "Novo agendamento");
    assert.equal(daLia[0]?.texto, `Ana marcou Corte para ${dataBr(proximaTerca())} às 09:00.`);
    assert.deepEqual(daLia[0]?.agendamento, { id: agendamento.id, papel: "profissional" });
    assert.equal(daLia[0]?.lida, false);
    assert.equal((await doAgendamento(ana, agendamento.id)).length, 0, "quem marcou não recebe aviso da própria ação");
    const publicados = avisosPublicados();
    assert.equal(publicados.length, 1);
    assert.deepEqual(publicados[0]?.destinatariosIdentidadeIds, [lia.identidadeId]);
  });

  it("cliente cancela → profissional avisado (uma vez, mesmo cancelando de novo)", async () => {
    const agendamento = await agendar(ana, instante("10:00"));
    assert.equal((await chamar(ana, "POST", `/agendamentos/${agendamento.id}/cancelar`)).status, 200);
    assert.equal((await chamar(ana, "POST", `/agendamentos/${agendamento.id}/cancelar`)).status, 200);
    const daLia = await doAgendamento(lia, agendamento.id, "agendamento_cancelado");
    assert.equal(daLia.length, 1);
    assert.equal(daLia[0]?.texto, `Corte com Ana de ${dataBr(proximaTerca())} às 10:00 foi cancelado.`);
    assert.equal((await doAgendamento(ana, agendamento.id, "agendamento_cancelado")).length, 0);
  });

  it("profissional cancela → cliente avisado", async () => {
    const agendamento = await agendar(beto, instante("11:00"));
    assert.equal((await chamar(lia, "POST", `/profissional/agendamentos/${agendamento.id}/cancelar`)).status, 200);
    const doBeto = await doAgendamento(beto, agendamento.id, "agendamento_cancelado");
    assert.equal(doBeto.length, 1);
    assert.equal(doBeto[0]?.texto, `Corte com Lia de ${dataBr(proximaTerca())} às 11:00 foi cancelado.`);
    assert.deepEqual(doBeto[0]?.agendamento?.papel, "cliente");
    assert.equal((await doAgendamento(lia, agendamento.id, "agendamento_cancelado")).length, 0);
  });

  it("cliente reagenda → profissional avisado; profissional reagenda → cliente avisado (com de/para)", async () => {
    const agendamento = await agendar(ana, instante("12:00"));
    const de = dataBr(proximaTerca());
    assert.equal((await chamar(ana, "POST", `/agendamentos/${agendamento.id}/reagendar`, { inicio: instante("13:00").toISOString() })).status, 200);
    const daLia = await doAgendamento(lia, agendamento.id, "agendamento_reagendado");
    assert.equal(daLia.length, 1);
    assert.equal(daLia[0]?.texto, `Corte com Ana mudou de ${de} às 12:00 para ${de} às 13:00.`);
    assert.equal((await doAgendamento(ana, agendamento.id, "agendamento_reagendado")).length, 0);

    assert.equal((await chamar(lia, "POST", `/profissional/agendamentos/${agendamento.id}/reagendar`, { inicio: instante("14:00").toISOString() })).status, 200);
    const daAna = await doAgendamento(ana, agendamento.id, "agendamento_reagendado");
    assert.equal(daAna.length, 1);
    assert.equal(daAna[0]?.texto, `Corte com Lia mudou de ${de} às 13:00 para ${de} às 14:00.`);
    // Repetir o mesmo reagendamento não muda nada nem avisa de novo.
    await chamar(lia, "POST", `/profissional/agendamentos/${agendamento.id}/reagendar`, { inicio: instante("14:00").toISOString() });
    assert.equal((await doAgendamento(ana, agendamento.id, "agendamento_reagendado")).length, 1);
  });

  it("concluído e não compareceu não avisam ninguém", async () => {
    const passado = (horasAtras: number) => {
      const inicio = new Date(Date.now() - horasAtras * 3_600_000);
      inicio.setUTCSeconds(0, 0);
      return gravarAgendamentoDireto(ctx.banco, { perfilId: ids.perfilLia, servicoOferecidoId: ids.corte, clienteIdentidadeId: beto.identidadeId, inicio, fim: new Date(inicio.getTime() + 3_600_000), servicoNome: "Corte", atividadeNome: "Cabeleireiro", precoCentavos: 4000, duracaoMinutos: 60, fusoHorario: "America/Sao_Paulo", idCliente: randomUUID() }, lia.identidadeId);
    };
    const concluido = await passado(30);
    const faltou = await passado(50);
    assert.equal((await chamar(lia, "POST", `/profissional/agendamentos/${concluido}/concluir`)).status, 200);
    assert.equal((await chamar(lia, "POST", `/profissional/agendamentos/${faltou}/nao-compareceu`)).status, 200);
    assert.equal((await doAgendamento(beto, concluido)).length + (await doAgendamento(beto, faltou)).length, 0);
    assert.equal(avisosPublicados().length, 0);
  });
});

describe("lembretes antes do atendimento", () => {
  it("24 h e 1 h antes, só para o cliente, no instante certo e uma vez só (retry e voltas simultâneas)", async () => {
    const inicio = instante("09:00", proximaTerca(1));
    const agendamento = await agendar(beto, inicio);
    const conversaAntes = await ctx.banco.select({ total: count() }).from(mensagens).where(eq(mensagens.agendamentoId, agendamento.id));

    assert.equal((await lembretes(new Date(inicio.getTime() - 1440 * MINUTO - MINUTO))).filter((n) => n.agendamentoId === agendamento.id).length, 0, "um minuto antes das 24 h: nada");
    const vinteQuatro = new Date(inicio.getTime() - 1440 * MINUTO + MINUTO);
    const primeira = (await lembretes(vinteQuatro)).filter((n) => n.agendamentoId === agendamento.id);
    assert.equal(primeira.length, 1);
    assert.equal(primeira[0]?.identidadeId, beto.identidadeId);
    const [repetida, simultanea] = await Promise.all([lembretes(vinteQuatro), lembretes(new Date(vinteQuatro.getTime() + MINUTO))]);
    assert.equal([...repetida, ...simultanea].filter((n) => n.agendamentoId === agendamento.id).length, 0, "retry não duplica");

    const umaHora = (await lembretes(new Date(inicio.getTime() - 60 * MINUTO + MINUTO))).filter((n) => n.agendamentoId === agendamento.id);
    assert.equal(umaHora.length, 1);
    assert.equal((await lembretes(new Date(inicio.getTime() + MINUTO))).filter((n) => n.agendamentoId === agendamento.id).length, 0, "depois do início: nada");

    const doBeto = await doAgendamento(beto, agendamento.id, "agendamento_lembrete");
    assert.deepEqual(doBeto.map((aviso) => aviso.texto).sort(), [`Corte com Lia — ${dataBr(proximaTerca(1))} às 09:00. Falta 1 hora.`, `Corte com Lia — ${dataBr(proximaTerca(1))} às 09:00. Faltam 24 horas.`].sort());
    assert.ok(doBeto.every((aviso) => aviso.titulo === "Lembrete de atendimento" && aviso.agendamento!.papel === "cliente"));
    assert.equal((await doAgendamento(lia, agendamento.id, "agendamento_lembrete")).length, 0, "profissional não recebe lembrete");
    // Lembrete não é mensagem: nada novo na conversa.
    const conversaDepois = await ctx.banco.select({ total: count() }).from(mensagens).where(eq(mensagens.agendamentoId, agendamento.id));
    assert.deepEqual(conversaDepois, conversaAntes);
  });

  it("a rotina sabe QUANDO perguntar de novo: o próximo lembrete nunca fica depois do real", async () => {
    const inicio = instante("10:00", proximaTerca(1));
    await agendar(beto, inicio);
    const vinteQuatro = inicio.getTime() - 1440 * MINUTO;
    const umaHora = inicio.getTime() - 60 * MINUTO;
    // Antes das 24 h: o próximo é, no máximo, o de 24 h deste agendamento (e nunca no passado).
    const antes = new Date(vinteQuatro - 10 * MINUTO);
    const proximoAntes = await proximoMomentoDeLembrete(ctx.banco, antes);
    assert.ok(proximoAntes && proximoAntes.getTime() > antes.getTime() && proximoAntes.getTime() <= vinteQuatro);
    // Depois das 24 h: o de 1 h ainda está à frente.
    const depois = new Date(vinteQuatro + MINUTO);
    const proximoDepois = await proximoMomentoDeLembrete(ctx.banco, depois);
    assert.ok(proximoDepois && proximoDepois.getTime() > depois.getTime() && proximoDepois.getTime() <= umaHora);
  });

  it("atrasado (API fora do ar): vale só o mais próximo, e só enquanto ainda faz sentido", async () => {
    const inicio = instante("11:00", proximaTerca(1));
    const agendamento = await agendar(ana, inicio);
    const doAgendamento = (criados: Awaited<ReturnType<typeof lembretes>>) => criados.filter((n) => n.agendamentoId === agendamento.id);
    // 10 h antes, sem ter rodado nas 24 h: o de 24 h passou da validade (até 6 h) e não sai.
    assert.equal(doAgendamento(await lembretes(new Date(inicio.getTime() - 600 * MINUTO))).length, 0);
    // 50 min antes (10 min de atraso do de 1 h): só o de 1 h.
    assert.deepEqual(doAgendamento(await lembretes(new Date(inicio.getTime() - 50 * MINUTO))).map((n) => n.chave.split(":")[1]), ["60"]);
    assert.equal(doAgendamento(await lembretes(new Date(inicio.getTime() - 40 * MINUTO))).length, 0);
  });

  it("1 h atrasado demais (a 30 min do início) não sai com 'Falta 1 hora'", async () => {
    const inicio = instante("12:00", proximaTerca(1));
    const agendamento = await agendar(beto, inicio);
    assert.equal((await lembretes(new Date(inicio.getTime() - 30 * MINUTO))).filter((n) => n.agendamentoId === agendamento.id).length, 0);
  });

  it("cancelado, concluído e não compareceu não recebem lembrete", async () => {
    const inicio = instante("13:00", proximaTerca(1));
    const cancelado = await agendar(ana, inicio);
    await chamar(ana, "POST", `/agendamentos/${cancelado.id}/cancelar`);
    const futuro = (hora: string) =>
      gravarAgendamentoDireto(ctx.banco, { perfilId: ids.perfilLia, servicoOferecidoId: ids.corte, clienteIdentidadeId: beto.identidadeId, inicio: instante(hora, proximaTerca(1)), fim: new Date(instante(hora, proximaTerca(1)).getTime() + 3_600_000), servicoNome: "Corte", atividadeNome: "Cabeleireiro", precoCentavos: 4000, duracaoMinutos: 60, fusoHorario: "America/Sao_Paulo", idCliente: randomUUID() }, lia.identidadeId);
    const concluido = await futuro("15:00");
    const faltou = await futuro("16:00");
    // O banco aceita a transição; a regra de "só depois do início" é da API — aqui interessa o estado.
    await ctx.banco.update(agendamentos).set({ status: "concluido" }).where(eq(agendamentos.id, concluido));
    await ctx.banco.update(agendamentos).set({ status: "nao_compareceu" }).where(eq(agendamentos.id, faltou));
    for (const momento of [inicio.getTime() - 1439 * MINUTO, inicio.getTime() - 59 * MINUTO, instante("15:00", proximaTerca(1)).getTime() - 59 * MINUTO, instante("16:00", proximaTerca(1)).getTime() - 59 * MINUTO]) {
      const criados = await lembretes(new Date(momento));
      assert.equal(criados.filter((n) => [cancelado.id, concluido, faltou].includes(n.agendamentoId ?? "")).length, 0);
    }
  });

  it("reagendado: nada do horário antigo; o novo horário ganha os seus lembretes", async () => {
    const antigo = instante("08:00", proximaTerca(2));
    const novo = instante("17:00", proximaTerca(2));
    const agendamento = await agendar(ana, antigo);
    // O de 24 h do horário antigo já saiu…
    assert.equal((await lembretes(new Date(antigo.getTime() - 1439 * MINUTO))).filter((n) => n.agendamentoId === agendamento.id).length, 1);
    assert.equal((await chamar(lia, "POST", `/profissional/agendamentos/${agendamento.id}/reagendar`, { inicio: novo.toISOString() })).status, 200);
    // …mas o de 1 h do horário antigo não sai mais.
    assert.equal((await lembretes(new Date(antigo.getTime() - 59 * MINUTO))).filter((n) => n.agendamentoId === agendamento.id).length, 0);
    const vinteQuatro = (await lembretes(new Date(novo.getTime() - 1439 * MINUTO))).filter((n) => n.agendamentoId === agendamento.id);
    const umaHora = (await lembretes(new Date(novo.getTime() - 59 * MINUTO))).filter((n) => n.agendamentoId === agendamento.id);
    assert.equal(vinteQuatro.length, 1);
    assert.equal(umaHora.length, 1);
    const textos = (await doAgendamento(ana, agendamento.id, "agendamento_lembrete")).map((aviso) => aviso.texto);
    assert.equal(textos.filter((texto) => texto.includes("às 17:00")).length, 2);
    assert.equal(textos.filter((texto) => texto.includes("às 08:00")).length, 1);
  });

  it("fuso: 24 h reais antes do INSTANTE, com dia e hora locais do atendimento (Manaus)", async () => {
    // 10:00 em Manaus = 14:00 UTC.
    const inicio = instante("10:00", proximaTerca(1), "-04:00");
    const agendamento = await agendar(beto, inicio, { profissional: rui, servicoId: ids.corteRui });
    assert.equal(agendamento.hora, "10:00");
    assert.equal((await lembretes(new Date(Date.parse(`${somarDias(proximaTerca(1), -1)}T13:59:00Z`)))).filter((n) => n.agendamentoId === agendamento.id).length, 0);
    const criados = (await lembretes(new Date(Date.parse(`${somarDias(proximaTerca(1), -1)}T14:00:00Z`)))).filter((n) => n.agendamentoId === agendamento.id);
    assert.equal(criados.length, 1);
    const [aviso] = await doAgendamento(beto, agendamento.id, "agendamento_lembrete");
    assert.equal(aviso?.texto, `Corte com Rui — ${dataBr(proximaTerca(1))} às 10:00. Faltam 24 horas.`);
  });

  it("o profissional escolhe os lembretes (padrão: os dois); só o de 1 h ligado → só ele sai", async () => {
    const perfil = await exigir(rui, "PATCH", "/profissional/perfil/agenda", { lembretesMinutos: [60, 60] });
    assert.deepEqual(perfil.agenda.lembretesMinutos, [60]);
    assert.equal((await chamar(rui, "PATCH", "/profissional/perfil/agenda", { lembretesMinutos: [30] })).status, 400);
    const inicio = instante("15:00", proximaTerca(2), "-04:00");
    const agendamento = await agendar(ana, inicio, { profissional: rui, servicoId: ids.corteRui });
    assert.equal((await lembretes(new Date(inicio.getTime() - 1439 * MINUTO))).filter((n) => n.agendamentoId === agendamento.id).length, 0);
    assert.equal((await lembretes(new Date(inicio.getTime() - 59 * MINUTO))).filter((n) => n.agendamentoId === agendamento.id).length, 1);
    await exigir(rui, "PATCH", "/profissional/perfil/agenda", { lembretesMinutos: [1440, 60] });
  });
});

describe("leitura e isolamento", () => {
  it("cada um só vê e marca as SUAS notificações", async () => {
    assert.equal((await avisos(caio)).itens.length, 0);
    const daLia = await avisos(lia);
    assert.ok(daLia.naoLidas > 0);
    const idsDaLia = daLia.itens.slice(0, 2).map((aviso) => aviso.id);
    // Caio tenta marcar as da Lia: nada muda.
    assert.equal((await chamar(caio, "POST", "/notificacoes/lidas", { ids: idsDaLia })).status, 200);
    assert.equal((await avisos(lia)).naoLidas, daLia.naoLidas);
    const [linha] = await ctx.banco.select({ total: count() }).from(notificacoes).where(and(inArray(notificacoes.id, idsDaLia), eq(notificacoes.identidadeId, lia.identidadeId)));
    assert.equal(linha?.total, idsDaLia.length);

    const marcadas = await chamar(lia, "POST", "/notificacoes/lidas", { ids: idsDaLia });
    assert.equal(marcadas.corpo.naoLidas, daLia.naoLidas - idsDaLia.length);
    await chamar(lia, "POST", "/notificacoes/lidas", {});
    const depois = await avisos(lia);
    assert.equal(depois.naoLidas, 0);
    assert.ok(depois.itens.every((aviso) => aviso.lida));
  });
});

describe("rotina de lembretes sem nenhuma requisição HTTP", () => {
  it("depois de reiniciar a API, o lembrete sai sozinho no momento dele — sem atividade e sem polling", async () => {
    // Agendamento já gravado quando a API "sobe" (estado que sobreviveu ao reinício): o de 1 h vence em ~2 s.
    const inicio = new Date(Date.now() + 60 * MINUTO + 2_000);
    const agendamentoId = await gravarAgendamentoDireto(ctx.banco, { perfilId: ids.perfilLia, servicoOferecidoId: ids.corte, clienteIdentidadeId: beto.identidadeId, inicio, fim: new Date(inicio.getTime() + 3_600_000), servicoNome: "Corte", atividadeNome: "Cabeleireiro", precoCentavos: 4000, duracaoMinutos: 60, fusoHorario: "America/Sao_Paulo", idCliente: randomUUID() }, lia.identidadeId);
    const doLembrete = () => ctx.banco.select({ chave: notificacoes.chave, criadoEm: notificacoes.criadoEm }).from(notificacoes).where(eq(notificacoes.agendamentoId, agendamentoId));
    // Registro de atividade próprio, que NENHUMA requisição toca: o banco "dorme" entre as voltas.
    const atividade = criarRegistroAtividade();
    const rotina = iniciarRotinaLembretes({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens }, 200, atividade);
    try {
      // Subida da API (servidor.ts): uma volta imediata, que aprende o próximo vencimento no banco.
      await rotina.executarAgora();
      assert.equal((await doLembrete()).filter((n) => n.chave.startsWith("lembrete:60:")).length, 0, "ainda não é a hora");
      const momento = inicio.getTime() - 60 * MINUTO;
      let criado: { chave: string; criadoEm: Date } | undefined;
      for (let espera = 0; espera < 8_000 && !criado; espera += 100) {
        await new Promise((resolver) => setTimeout(resolver, 100));
        criado = (await doLembrete()).find((n) => n.chave.startsWith("lembrete:60:"));
      }
      assert.ok(criado, "o lembrete de 1 h saiu sem nenhuma requisição");
      assert.ok(criado.criadoEm.getTime() >= momento - 1_000, "não saiu antes da hora");
      assert.ok(criado.criadoEm.getTime() <= momento + 2_000, "saiu no máximo um intervalo depois da hora");
    } finally {
      rotina.encerrar();
    }
  });
});
