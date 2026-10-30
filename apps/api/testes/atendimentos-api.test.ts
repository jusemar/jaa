import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { agendamentos, agendas, entradasFilaEspera, eventosFilaEspera, historicoAgendamento, identidades, mensagens, notificacoes, observacoesAtendimento } from "@jaa/banco/schema";
import {
  agendaEquipeSchema,
  agendamentoSchema,
  analiseEncaixeSchema,
  dataLocalDoInstante,
  detalheAgendamentoSchema,
  detalheVinculoSchema,
  historicoClienteSchema,
  listaObservacoesSchema,
  minhasFilasSchema,
  painelFilaSchema,
  respostaAgendaDaIdentidadeSchema,
  resultadoBloqueioExtraordinarioSchema,
  somarDias,
  type Agendamento,
  type DetalheAgendamento,
} from "@jaa/contratos";
import { and, eq, inArray } from "drizzle-orm";
import { cancelarAgendamento, encerrarAgendamento, obterAgendamento, type Lado, type ResultadoGestao } from "../src/features/agendamentos/casos-de-uso/gerir-agendamento.js";
import { adicionarServicoExtra, anteciparAtendimento, iniciarAtendimento, registrarChegada, responderOfertaDoAtendimento, responderServicoExtra, trocarProfissional } from "../src/features/atendimentos/casos-de-uso/operar-atendimento.js";
import { atenderDaFila, registrarEncaixe } from "../src/features/atendimentos/casos-de-uso/encaixes-e-fila.js";
import { apagarVinculosDasEmpresas } from "./apoio/equipe.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * GESTÃO OPERACIONAL DOS ATENDIMENTOS, pela API e pelos casos de uso (estes recebem o relógio, para o teste
 * "estar" numa terça futura sem depender da hora em que roda).
 *
 * A BARBEARIA A (de Dora) tem João e Bia na equipe; o SALÃO B (de Edu) também tem João. Lia e Caio são clientes;
 * Beto é estranho. João também atende por conta própria (agenda dele).
 */

const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 7 }, (_, i) => `+553198730400${i}`), prefixoIp: "198.18.214." });
let joao: Pessoa;
let bia: Pessoa;
let dora: Pessoa;
let edu: Pessoa;
let lia: Pessoa;
let caio: Pessoa;
let beto: Pessoa;
let barbeariaA: Pessoa;
let salaoB: Pessoa;
const empresa = { a: { id: "", identidadeId: "" }, b: { id: "", identidadeId: "" } };
const ids = { corte: "", hidratacao: "", barbaDoJoao: "", escova: "", vinculoJoao: "", vinculoBia: "", vinculoJoaoB: "", corteJoao: "", hidratacaoJoao: "", corteBia: "", escovaJoao: "", usuarioDora: "" };

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(semanas = 0): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return somarDias(data, semanas * 7);
  }
}
const as = (hora: string, semanas = 0) => new Date(`${proximaTerca(semanas)}T${hora}:00-03:00`);
const iso = (hora: string, semanas = 0) => as(hora, semanas).toISOString();
const dep = () => ({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens });
const ladoEmpresa = (): Lado => ({ papel: "empresa", identidadeId: empresa.a.identidadeId });
const ladoJoao = (): Lado => ({ papel: "profissional", identidadeId: joao.identidadeId });
const ladoCliente = (pessoa: Pessoa = lia): Lado => ({ papel: "cliente", identidadeId: pessoa.identidadeId });

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as Record<string, unknown> };
}

async function ok<T>(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown): Promise<T> {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.ok([200, 201].includes(resposta.status), `${metodo} ${caminho}: ${resposta.status} ${JSON.stringify(resposta.corpo)}`);
  return resposta.corpo as T;
}

function detalhe(resultado: ResultadoGestao): DetalheAgendamento {
  assert.equal(resultado.tipo, "ok", JSON.stringify(resultado));
  return (resultado as { detalhe: DetalheAgendamento }).detalhe;
}
const etapa = (resultado: ResultadoGestao) => detalhe(resultado).agendamento.operacao?.etapa;

async function criarEmpresaComEquipe(dono: Pessoa, nome: string, nomeUsuario: string) {
  const criada = await chamar(dono, "POST", "/empresas", { nome, nomeUsuario, slug: nomeUsuario.replaceAll("_", "-") });
  assert.equal(criada.status, 201, JSON.stringify(criada.corpo));
  const id = String(criada.corpo.id);
  assert.equal((await chamar(dono, "PUT", `/empresas/${id}/capacidades/equipe`, { ativa: true })).status, 200);
  return { id, identidadeId: String(criada.corpo.identidadeId) };
}

async function servicoNaAgenda(pessoa: Pessoa, atividade: string, nome: string, duracaoMinutos: number, precoCentavos: number, agendavel = false) {
  await chamar(pessoa, "POST", "/agenda/ativar");
  let agenda = respostaAgendaDaIdentidadeSchema.parse((await chamar(pessoa, "POST", "/agenda/atividades", { nome: atividade })).corpo).agenda;
  const atividadeId = agenda?.atividades.find((item) => item.nome === atividade)?.id ?? "";
  agenda = respostaAgendaDaIdentidadeSchema.parse((await chamar(pessoa, "POST", `/agenda/atividades/${atividadeId}/servicos`, { nome, duracaoMinutos, precoCentavos })).corpo).agenda;
  if (agendavel) {
    await chamar(pessoa, "PUT", `/agenda/atividades/${atividadeId}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }] });
    await chamar(pessoa, "PATCH", `/agenda/atividades/${atividadeId}`, { permiteAgendamento: true });
  }
  return agenda?.atividades.find((item) => item.id === atividadeId)?.servicosOferecidos.find((servico) => servico.nome === nome)?.id ?? "";
}

const TERCA = [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }];

async function ativarVinculo(dono: Pessoa, empresaId: string, nomeUsuario: string, pessoa: Pessoa, servicos: Array<{ servicoId: string; precoCentavos: number; duracaoMinutos: number }>) {
  const convite = detalheVinculoSchema.parse(await ok(dono, "POST", `/empresas/${empresaId}/equipe/vinculos`, { nomeUsuario, modelo: "empresa", servicos, periodos: TERCA }));
  const aceito = detalheVinculoSchema.parse(await ok(pessoa, "POST", `/vinculos/${convite.vinculo.id}/aceitar`, { propostaId: convite.vinculo.pendente?.id }));
  return aceito.vinculo;
}

/** Marca pela empresa, com a Lia (ou outro cliente), num horário da terça. */
const marcar = async (cliente: Pessoa, ofertaId: string, hora: string, semanas = 0, extra: Record<string, unknown> = {}) =>
  agendamentoSchema.parse(await ok(cliente, "POST", "/agendamentos/equipe", { idCliente: randomUUID(), empresaIdentidadeId: empresa.a.identidadeId, ofertaId, inicio: iso(hora, semanas), ...extra }));

before(async () => {
  await ctx.iniciar();
  [joao, bia, dora, edu, lia, caio, beto] = await Promise.all([
    ctx.criarPessoa(0, "at_joao", "João"),
    ctx.criarPessoa(1, "at_bia", "Bia"),
    ctx.criarPessoa(2, "at_dora", "Dora"),
    ctx.criarPessoa(3, "at_edu", "Edu"),
    ctx.criarPessoa(4, "at_lia", "Lia"),
    ctx.criarPessoa(5, "at_caio", "Caio"),
    ctx.criarPessoa(6, "at_beto", "Beto"),
  ]);
  empresa.a = await criarEmpresaComEquipe(dora, "Barbearia A", "at_barbearia_a");
  empresa.b = await criarEmpresaComEquipe(edu, "Salão B", "at_salao_b");
  barbeariaA = como(dora, empresa.a.identidadeId);
  salaoB = como(edu, empresa.b.identidadeId);
  ids.barbaDoJoao = await servicoNaAgenda(joao, "Barbearia", "Barba", 30, 3000, true);
  ids.corte = await servicoNaAgenda(barbeariaA, "Cortes", "Corte", 30, 4000);
  ids.hidratacao = await servicoNaAgenda(barbeariaA, "Tratamentos", "Hidratação", 20, 2500);
  ids.escova = await servicoNaAgenda(salaoB, "Cabelo", "Escova", 45, 6000);
  // Cada grupo usa uma terça própria, algumas semanas à frente.
  for (const dono of [barbeariaA, salaoB, joao]) assert.equal((await chamar(dono, "PATCH", "/agenda/configuracao", { janelaMaximaDias: 180 })).status, 200);
  const comJoao = await ativarVinculo(dora, empresa.a.id, "at_joao", joao, [
    { servicoId: ids.corte, precoCentavos: 4000, duracaoMinutos: 30 },
    { servicoId: ids.hidratacao, precoCentavos: 2500, duracaoMinutos: 20 },
  ]);
  ids.vinculoJoao = comJoao.id;
  ids.corteJoao = comJoao.vigente?.servicos.find((servico) => servico.nome === "Corte")?.id ?? "";
  ids.hidratacaoJoao = comJoao.vigente?.servicos.find((servico) => servico.nome === "Hidratação")?.id ?? "";
  const comBia = await ativarVinculo(dora, empresa.a.id, "at_bia", bia, [{ servicoId: ids.corte, precoCentavos: 4000, duracaoMinutos: 30 }]);
  ids.vinculoBia = comBia.id;
  ids.corteBia = comBia.vigente?.servicos[0]?.id ?? "";
  const noSalao = await ativarVinculo(edu, empresa.b.id, "at_joao", joao, [{ servicoId: ids.escova, precoCentavos: 6000, duracaoMinutos: 45 }]);
  ids.vinculoJoaoB = noSalao.id;
  ids.escovaJoao = noSalao.vigente?.servicos[0]?.id ?? "";
  const [conta] = await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, dora.identidadeId));
  ids.usuarioDora = conta?.usuarioId ?? "";
});

after(async () => {
  const todas = [joao, bia, dora, edu, lia, caio, beto].filter(Boolean).map((pessoa) => pessoa.identidadeId).concat([empresa.a.identidadeId, empresa.b.identidadeId].filter(Boolean));
  const agendasDeTodos = (await ctx.banco.select({ id: agendas.id }).from(agendas).where(inArray(agendas.identidadeId, todas))).map((linha) => linha.id);
  if (agendasDeTodos.length > 0) {
    const daFila = ctx.banco.select({ id: entradasFilaEspera.id }).from(entradasFilaEspera).where(inArray(entradasFilaEspera.agendaId, agendasDeTodos));
    await ctx.banco.delete(notificacoes).where(inArray(notificacoes.filaId, daFila));
    await ctx.banco.delete(entradasFilaEspera).where(inArray(entradasFilaEspera.agendaId, agendasDeTodos));
    const daAgenda = ctx.banco.select({ id: agendamentos.id }).from(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
    await ctx.banco.delete(mensagens).where(inArray(mensagens.agendamentoId, daAgenda));
    await ctx.banco.delete(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
  }
  await apagarVinculosDasEmpresas(ctx.banco, [empresa.a.id, empresa.b.id].filter(Boolean));
  await ctx.banco.delete(agendas).where(inArray(agendas.identidadeId, todas));
  await ctx.encerrar();
});

describe("estados e autoria", () => {
  let id = "";
  it("1. agendado → chegou; 8. o cliente avisa dentro da janela", async () => {
    const marcado = await marcar(lia, ids.corteJoao, "10:00");
    id = marcado.id;
    assert.equal(marcado.operacao?.etapa, "agendado");
    const depois = detalhe(await registrarChegada(dep(), ladoCliente(), id, as("09:30")));
    assert.equal(depois.agendamento.operacao?.etapa, "chegou");
    assert.equal(depois.agendamento.operacao?.chegadaPor, "cliente");
    assert.equal(depois.agendamento.operacao?.chegadaEm, as("09:30").toISOString());
    assert.equal(depois.agendamento.status, "confirmado", "o status antigo não muda: o APK 0.7.0 continua igual");
  });
  it("2. chegou → em atendimento; registra sozinho quem e quando", async () => {
    const depois = detalhe(await iniciarAtendimento(dep(), ladoEmpresa(), id, as("10:02")));
    assert.deepEqual([depois.agendamento.operacao?.etapa, depois.agendamento.operacao?.inicioRealEm, depois.agendamento.operacao?.inicioRealPor], ["em_atendimento", as("10:02").toISOString(), "empresa"]);
    assert.equal(depois.agendamento.inicio, iso("10:00"), "a reserva não muda quando começa perto do previsto");
  });
  it("3 + 7. em atendimento → concluído, com o horário real e o histórico completo", async () => {
    const depois = detalhe(await encerrarAgendamento(dep(), ladoJoao(), id, "concluido", as("10:25")));
    assert.deepEqual([depois.agendamento.status, depois.agendamento.operacao?.etapa, depois.agendamento.operacao?.conclusaoRealEm], ["concluido", "concluido", as("10:25").toISOString()]);
    assert.deepEqual(depois.historicoOperacional?.map((evento) => [evento.evento, evento.por]), [
      ["confirmado", "cliente"],
      ["chegou", "cliente"],
      ["iniciado", "empresa"],
      ["concluido", "profissional"],
    ]);
    assert.deepEqual(depois.historico.map((evento) => evento.evento), ["confirmado", "concluido"], "o histórico antigo só vê os eventos que o app antigo conhece");
  });
  it("concluir cedo libera o resto do horário", async () => {
    const encaixe = await registrarEncaixe(dep(), ladoEmpresa(), { idCliente: randomUUID(), clienteIdentidadeId: caio.identidadeId, servicoId: ids.hidratacaoJoao, inicio: iso("10:26") }, ids.usuarioDora, as("10:26"));
    assert.equal(encaixe.tipo, "criado", JSON.stringify(encaixe));
  });
  it("6. transições inválidas: nada volta atrás nem pula", async () => {
    assert.deepEqual(await iniciarAtendimento(dep(), ladoEmpresa(), id, as("10:30")), { tipo: "transicao-invalida" });
    assert.deepEqual(await registrarChegada(dep(), ladoJoao(), id, as("10:30")), { tipo: "transicao-invalida" });
    assert.equal((await cancelarAgendamento(dep(), ladoEmpresa(), id, as("10:30"))).tipo, "transicao-invalida");
    assert.equal((await encerrarAgendamento(dep(), ladoEmpresa(), id, "nao_compareceu", as("11:00"))).tipo, "transicao-invalida");
  });
  it("4. cancelar: motivo opcional, avisa a outra parte; quem cancela fica registrado", async () => {
    const marcado = await marcar(lia, ids.corteJoao, "14:00");
    const depois = detalhe(await cancelarAgendamento(dep(), ladoEmpresa(), marcado.id, as("13:00"), { motivo: "Imprevisto na loja" }));
    assert.deepEqual([depois.agendamento.status, depois.agendamento.operacao?.motivoCancelamento], ["cancelado", "Imprevisto na loja"]);
    assert.equal(depois.historicoOperacional?.at(-1)?.por, "empresa");
    const avisos = await ctx.banco.select({ identidadeId: notificacoes.identidadeId, tipo: notificacoes.tipo }).from(notificacoes).where(and(eq(notificacoes.agendamentoId, marcado.id), eq(notificacoes.tipo, "agendamento_cancelado")));
    assert.deepEqual(avisos.map((aviso) => aviso.identidadeId).sort(), [joao.identidadeId, lia.identidadeId].sort());
  });
  it("5. não compareceu: só depois da tolerância; CANCELADO ≠ NÃO COMPARECEU; quem chegou não falta", async () => {
    const marcado = await marcar(lia, ids.corteJoao, "15:00");
    assert.equal((await encerrarAgendamento(dep(), ladoEmpresa(), marcado.id, "nao_compareceu", as("15:05"))).tipo, "ainda-nao-comecou");
    const depois = detalhe(await encerrarAgendamento(dep(), ladoEmpresa(), marcado.id, "nao_compareceu", as("15:16")));
    assert.equal(depois.agendamento.status, "nao_compareceu");
    const chegou = await marcar(lia, ids.corteJoao, "16:00");
    await registrarChegada(dep(), ladoEmpresa(), chegou.id, as("15:55"));
    assert.equal((await encerrarAgendamento(dep(), ladoEmpresa(), chegou.id, "nao_compareceu", as("16:30"))).tipo, "transicao-invalida");
  });
  it("cliente não inicia nem conclui; estranho e outra empresa não alcançam", async () => {
    const marcado = await marcar(lia, ids.corteJoao, "11:00", 1);
    assert.deepEqual(await iniciarAtendimento(dep(), { papel: "empresa", identidadeId: empresa.b.identidadeId }, marcado.id, as("11:00", 1)), { tipo: "nao-encontrado" });
    assert.equal((await chamar(lia, "POST", `/equipe/agendamentos/${marcado.id}/iniciar`)).status, 404);
    assert.equal((await chamar(salaoB, "POST", `/equipe/agendamentos/${marcado.id}/iniciar`)).status, 404, "a outra empresa não enxerga o atendimento");
    assert.equal((await chamar(beto, "POST", `/agendamentos/${marcado.id}/cheguei`)).status, 404);
    assert.equal((await chamar(lia, "POST", `/agenda/agendamentos/${marcado.id}/concluir`)).status >= 400, true);
  });
});

describe("cheguei", () => {
  it("11. pelo app, fora da janela: recusado (a terça ainda está longe)", async () => {
    const marcado = await marcar(lia, ids.corteJoao, "09:00", 1);
    const resposta = await chamar(lia, "POST", `/agendamentos/${marcado.id}/cheguei`);
    assert.deepEqual([resposta.status, resposta.corpo.codigo], [409, "FORA_DA_JANELA_DE_CHEGADA"]);
  });
  it("9 + 10. profissional e empresa registram a qualquer momento antes do início; duplo toque não duplica", async () => {
    const paraJoao = await marcar(lia, ids.corteJoao, "09:30", 1);
    assert.equal(etapa(await registrarChegada(dep(), ladoJoao(), paraJoao.id, as("07:00", 1))), "chegou");
    const pelaEmpresa = await ok<unknown>(barbeariaA, "POST", `/equipe/agendamentos/${(await marcar(caio, ids.corteJoao, "10:00", 1)).id}/chegou`);
    const lido = detalheAgendamentoSchema.parse(pelaEmpresa);
    assert.deepEqual([lido.agendamento.operacao?.etapa, lido.agendamento.operacao?.chegadaPor], ["chegou", "empresa"]);
    await registrarChegada(dep(), ladoJoao(), paraJoao.id, as("07:05", 1));
    const eventos = await ctx.banco.select({ id: historicoAgendamento.id }).from(historicoAgendamento).where(and(eq(historicoAgendamento.agendamentoId, paraJoao.id), eq(historicoAgendamento.evento, "chegou")));
    assert.equal(eventos.length, 1);
  });
});

describe("encaixe", () => {
  const semana = 2;
  it("12. seguro: o intervalo cabe; o cliente já consta como presente", async () => {
    await marcar(lia, ids.corteJoao, "11:00", semana);
    const analise = analiseEncaixeSchema.parse(await ok(barbeariaA, "GET", `/equipe/encaixes/analise?servicoId=${ids.hidratacaoJoao}&inicio=${encodeURIComponent(iso("10:30", semana))}`));
    assert.deepEqual([analise.situacao, analise.proximoCompromisso, analise.minutosLivres], ["seguro", "11:00", 30]);
    const feito = await registrarEncaixe(dep(), ladoEmpresa(), { idCliente: randomUUID(), clienteIdentidadeId: caio.identidadeId, servicoId: ids.hidratacaoJoao, inicio: iso("10:30", semana) }, ids.usuarioDora, as("10:30", semana));
    assert.equal(feito.tipo, "criado", JSON.stringify(feito));
    if (feito.tipo === "criado") {
      assert.deepEqual([feito.agendamento.operacao?.encaixe, feito.agendamento.operacao?.etapa, feito.agendamento.operacao?.riscoAceito], [true, "chegou", false]);
      assert.equal(feito.agendamento.servico.precoCentavos, 2500, "mesmo snapshot de qualquer agendamento");
    }
  });
  it("13. com risco: avisa; só grava com a decisão de quem administra, e a decisão fica no histórico", async () => {
    await marcar(lia, ids.corteJoao, "14:00", semana);
    const entrada = { clienteIdentidadeId: caio.identidadeId, servicoId: ids.corteJoao, inicio: iso("13:50", semana) };
    const semAceite = await registrarEncaixe(dep(), ladoEmpresa(), { idCliente: randomUUID(), ...entrada }, ids.usuarioDora, as("13:50", semana));
    assert.equal(semAceite.tipo, "risco");
    const comAceite = await registrarEncaixe(dep(), ladoEmpresa(), { idCliente: randomUUID(), ...entrada, aceitarRisco: true }, ids.usuarioDora, as("13:50", semana));
    assert.equal(comAceite.tipo, "criado", JSON.stringify(comAceite));
    if (comAceite.tipo !== "criado") return;
    assert.equal(comAceite.agendamento.operacao?.riscoAceito, true);
    const lido = detalhe(await obterAgendamento(ctx.banco, ladoEmpresa(), comAceite.agendamento.id, as("13:50", semana)));
    assert.ok(lido.historicoOperacional?.some((evento) => evento.evento === "risco_aceito" && evento.por === "empresa"));
  });
  it("14. conflito: dois encaixes no mesmo minuto, um só entra; dentro de outro atendimento, nenhum", async () => {
    const tentativas = await Promise.all(
      [lia, caio].map((pessoa) => registrarEncaixe(dep(), ladoEmpresa(), { idCliente: randomUUID(), clienteIdentidadeId: pessoa.identidadeId, servicoId: ids.corteJoao, inicio: iso("16:00", semana) }, ids.usuarioDora, as("16:00", semana))),
    );
    assert.deepEqual(tentativas.map((tentativa) => tentativa.tipo).sort(), ["conflito", "criado"]);
    const dentro = await registrarEncaixe(dep(), ladoEmpresa(), { idCliente: randomUUID(), clienteIdentidadeId: caio.identidadeId, servicoId: ids.corteJoao, inicio: iso("16:10", semana), aceitarRisco: true }, ids.usuarioDora, as("16:10", semana));
    assert.equal(dentro.tipo, "conflito", "aceitar risco nunca permite atender duas pessoas ao mesmo tempo");
  });
  it("disponibilidade física: encaixe da empresa A ocupa João também no Salão B e na agenda própria", async () => {
    const noSalao = await registrarEncaixe(dep(), { papel: "empresa", identidadeId: empresa.b.identidadeId }, { idCliente: randomUUID(), clienteIdentidadeId: caio.identidadeId, servicoId: ids.escovaJoao, inicio: iso("16:05", semana), aceitarRisco: true }, ids.usuarioDora, as("16:05", semana));
    assert.equal(noSalao.tipo, "conflito");
    const proprio = await registrarEncaixe(dep(), ladoJoao(), { idCliente: randomUUID(), clienteIdentidadeId: caio.identidadeId, servicoId: ids.barbaDoJoao, inicio: iso("16:05", semana), aceitarRisco: true }, ids.usuarioDora, as("16:05", semana));
    assert.equal(proprio.tipo, "conflito");
  });
  it("quem começou antes do previsto já está ocupado: encaixar nesse intervalo é conflito", async () => {
    const marcado = await marcar(lia, ids.corteJoao, "17:00", semana);
    await iniciarAtendimento(dep(), ladoEmpresa(), marcado.id, as("16:50", semana));
    const encaixe = await registrarEncaixe(dep(), ladoEmpresa(), { idCliente: randomUUID(), clienteIdentidadeId: caio.identidadeId, servicoId: ids.hidratacaoJoao, inicio: iso("16:55", semana), aceitarRisco: true }, ids.usuarioDora, as("16:55", semana));
    assert.equal(encaixe.tipo, "conflito");
  });
  it("sem conta não se inventa cliente; serviço de outra empresa não entra", async () => {
    assert.equal((await registrarEncaixe(dep(), ladoEmpresa(), { idCliente: randomUUID(), clienteIdentidadeId: randomUUID(), servicoId: ids.corteJoao }, ids.usuarioDora)).tipo, "cliente-nao-encontrado");
    assert.equal((await registrarEncaixe(dep(), ladoEmpresa(), { idCliente: randomUUID(), clienteIdentidadeId: caio.identidadeId, servicoId: ids.escovaJoao }, ids.usuarioDora)).tipo, "servico-nao-encontrado");
  });
});

describe("fila de espera", () => {
  let daLia = "";
  let doCaio = "";
  const painel = async () => painelFilaSchema.parse(await ok(barbeariaA, "GET", "/equipe/fila")).itens;

  it("15. por profissional específico; repetir = já está na fila", async () => {
    const minhas = minhasFilasSchema.parse(await ok(lia, "POST", "/fila", { prestadorIdentidadeId: empresa.a.identidadeId, servicoId: ids.corte, vinculoId: ids.vinculoJoao }));
    daLia = minhas.itens[0]?.id ?? "";
    assert.deepEqual([minhas.itens[0]?.posicao, minhas.itens[0]?.profissionalDesejado?.nomeExibicao, minhas.itens[0]?.situacao], [1, "João", "aguardando"]);
    const repetiu = await chamar(lia, "POST", "/fila", { prestadorIdentidadeId: empresa.a.identidadeId, servicoId: ids.corte, vinculoId: ids.vinculoBia });
    assert.deepEqual([repetiu.status, repetiu.corpo.codigo], [409, "JA_ESTA_NA_FILA"]);
  });
  it("16. flexível: qualquer profissional que faça o serviço; a posição não revela quem está na frente", async () => {
    const minhas = minhasFilasSchema.parse(await ok(caio, "POST", "/fila", { prestadorIdentidadeId: empresa.a.identidadeId, servicoId: ids.corte, vinculoId: null }));
    doCaio = minhas.itens[0]?.id ?? "";
    assert.deepEqual([minhas.itens[0]?.posicao, minhas.itens[0]?.profissionalDesejado], [2, null]);
    assert.ok(!JSON.stringify(minhas).includes("Lia"));
    assert.deepEqual((await painel()).map((item) => [item.posicao, item.cliente.nomeExibicao]), [[1, "Lia"], [2, "Caio"]]);
  });
  it("só quem administra vê o painel; estranho não mexe na entrada alheia; empresa sem o serviço recusa", async () => {
    assert.equal((await chamar(salaoB, "POST", `/equipe/fila/${daLia}/pular`)).status, 404, "outra empresa");
    assert.equal((await chamar(beto, "POST", `/fila/${daLia}/sair`)).status, 404);
    assert.equal((await chamar(beto, "POST", "/fila", { prestadorIdentidadeId: empresa.a.identidadeId, servicoId: ids.escova, vinculoId: null })).status, 404);
    assert.deepEqual((await painelFilaSchema.parse(await ok(salaoB, "GET", "/equipe/fila"))).itens, []);
  });
  it("17. trocar o profissional preserva a posição e o histórico", async () => {
    minhasFilasSchema.parse(await ok(lia, "POST", `/fila/${daLia}/trocar`, { vinculoId: ids.vinculoBia }));
    const [primeira] = await painel();
    assert.deepEqual([primeira?.id, primeira?.profissionalDesejado?.nomeExibicao], [daLia, "Bia"]);
    const eventos = await ctx.banco.select({ evento: eventosFilaEspera.evento, anterior: eventosFilaEspera.vinculoAnteriorId }).from(eventosFilaEspera).where(eq(eventosFilaEspera.entradaId, daLia));
    assert.deepEqual(eventos.at(-1), { evento: "trocou_profissional", anterior: ids.vinculoJoao });
    assert.equal((await chamar(lia, "POST", `/fila/${daLia}/trocar`, { vinculoId: ids.vinculoJoaoB })).status, 404, "profissional só de outra empresa");
  });
  it("18. chamar próximo respeita o profissional; avisa só o chamado; a fila vazia diz isso", async () => {
    const paraJoao = painelFilaSchema.parse(await ok(barbeariaA, "POST", "/equipe/fila/chamar", { vinculoId: ids.vinculoJoao })).itens;
    assert.deepEqual(paraJoao.map((item) => [item.cliente.nomeExibicao, item.situacao]), [["Lia", "aguardando"], ["Caio", "chamado"]], "Lia espera a Bia; o flexível Caio pode ir com o João");
    const aviso = await ctx.banco.select({ identidadeId: notificacoes.identidadeId, tipo: notificacoes.tipo }).from(notificacoes).where(eq(notificacoes.filaId, doCaio));
    assert.deepEqual(aviso, [{ identidadeId: caio.identidadeId, tipo: "fila_chamada" }]);
    const vazia = await chamar(barbeariaA, "POST", "/equipe/fila/chamar", { vinculoId: ids.vinculoJoao });
    assert.deepEqual([vazia.status, vazia.corpo.codigo], [409, "FILA_VAZIA"]);
  });
  it("20. atender da fila vira atendimento com o cliente presente; e sai da fila", async () => {
    const atendido = await atenderDaFila(dep(), ladoEmpresa(), doCaio, { idCliente: randomUUID(), vinculoId: ids.vinculoJoao }, ids.usuarioDora, as("12:00", 3));
    assert.equal(atendido.tipo, "criado", JSON.stringify(atendido));
    if (atendido.tipo === "criado") assert.deepEqual([atendido.agendamento.operacao?.etapa, atendido.agendamento.operacao?.encaixe, atendido.agendamento.profissional.identidadeId], ["chegou", true, joao.identidadeId]);
    const [entrada] = await ctx.banco.select({ situacao: entradasFilaEspera.situacao, agendamentoId: entradasFilaEspera.agendamentoId }).from(entradasFilaEspera).where(eq(entradasFilaEspera.id, doCaio));
    assert.equal(entrada?.situacao, "atendido");
    assert.ok(entrada?.agendamentoId);
    assert.deepEqual((await painel()).map((item) => item.id), [daLia]);
  });
  it("19. pular tira da fila e o histórico fica; ela pode voltar ao fim", async () => {
    assert.deepEqual(painelFilaSchema.parse(await ok(barbeariaA, "POST", `/equipe/fila/${daLia}/pular`)).itens, []);
    const eventos = await ctx.banco.select({ evento: eventosFilaEspera.evento }).from(eventosFilaEspera).where(eq(eventosFilaEspera.entradaId, daLia));
    assert.deepEqual(eventos.map((evento) => evento.evento), ["entrou", "trocou_profissional", "pulado"]);
    assert.deepEqual(minhasFilasSchema.parse(await ok(lia, "GET", "/fila/minhas")).itens, []);
    const denovo = minhasFilasSchema.parse(await ok(lia, "POST", "/fila", { prestadorIdentidadeId: empresa.a.identidadeId, servicoId: ids.corte, vinculoId: null }));
    assert.equal(denovo.itens.length, 1);
    assert.equal(minhasFilasSchema.parse(await ok(lia, "POST", `/fila/${denovo.itens[0]?.id}/sair`)).itens.length, 0);
  });
  it("concorrência: duas recepções chamam pessoas diferentes", async () => {
    await ok(lia, "POST", "/fila", { prestadorIdentidadeId: empresa.a.identidadeId, servicoId: ids.corte, vinculoId: null });
    await ok(caio, "POST", "/fila", { prestadorIdentidadeId: empresa.a.identidadeId, servicoId: ids.corte, vinculoId: null });
    const [primeira, segunda] = await Promise.all([chamar(barbeariaA, "POST", "/equipe/fila/chamar"), chamar(barbeariaA, "POST", "/equipe/fila/chamar")]);
    assert.deepEqual([primeira?.status, segunda?.status], [200, 200]);
    assert.deepEqual((await painel()).map((item) => item.situacao), ["chamado", "chamado"]);
    for (const item of await painel()) await ok(barbeariaA, "POST", `/equipe/fila/${item.id}/pular`);
  });
  it("profissional independente tem a própria fila", async () => {
    const minhas = minhasFilasSchema.parse(await ok(lia, "POST", "/fila", { prestadorIdentidadeId: joao.identidadeId, servicoId: ids.barbaDoJoao, vinculoId: null }));
    assert.equal(minhas.itens[0]?.prestador.nomeExibicao, "João");
    const dele = painelFilaSchema.parse(await ok(joao, "GET", "/agenda/fila")).itens;
    assert.deepEqual(dele.map((item) => item.cliente.nomeExibicao), ["Lia"]);
    await ok(joao, "POST", `/agenda/fila/${dele[0]?.id}/pular`);
  });
});

describe("atraso, antecipação e bloqueio", () => {
  const semana = 4;
  it("21. atraso é detectado sem remanejar nada; o seguinte só sabe quanto", async () => {
    const atual = await marcar(lia, ids.corteJoao, "10:00", semana);
    const seguinte = await marcar(caio, ids.corteJoao, "10:30", semana);
    await iniciarAtendimento(dep(), ladoJoao(), atual.id, as("10:00", semana));
    const momento = as("10:40", semana);
    const dele = detalhe(await obterAgendamento(ctx.banco, ladoCliente(caio), seguinte.id, momento));
    assert.equal(dele.agendamento.operacao?.atrasoMinutos, 10);
    assert.equal(dele.agendamento.inicio, iso("10:30", semana), "nada se move sozinho");
    assert.ok(!JSON.stringify(dele).includes("Lia"), "nunca revela quem está na frente");
    assert.equal(detalhe(await obterAgendamento(ctx.banco, ladoEmpresa(), atual.id, momento)).agendamento.operacao?.atrasoMinutos, 10);
    const agenda = agendaEquipeSchema.parse(await ok(dora, "GET", `/empresas/${empresa.a.id}/equipe/agenda?de=${proximaTerca(semana)}&dias=1`));
    assert.ok(agenda.profissionais.length > 0);
  });
  it("16. antecipar com o cliente longe é oferta: nada muda até ele aceitar; recusar mantém", async () => {
    const marcado = await marcar(lia, ids.corteJoao, "15:00", semana);
    const oferecido = detalhe(await anteciparAtendimento(dep(), ladoEmpresa(), marcado.id, { inicio: iso("14:00", semana) }, ids.usuarioDora, as("13:50", semana)));
    assert.equal(oferecido.agendamento.inicio, iso("15:00", semana));
    const oferta = oferecido.agendamento.operacao?.ofertaPendente;
    assert.deepEqual([oferta?.tipo, oferta?.novaHora], ["antecipar", "14:00"]);
    const recusado = detalhe(await responderOfertaDoAtendimento(dep(), ladoCliente(), marcado.id, oferta?.id ?? "", false, as("13:55", semana)));
    assert.deepEqual([recusado.agendamento.inicio, recusado.agendamento.operacao?.ofertaPendente], [iso("15:00", semana), null]);
    const denovo = detalhe(await anteciparAtendimento(dep(), ladoEmpresa(), marcado.id, { inicio: iso("14:00", semana) }, ids.usuarioDora, as("13:56", semana)));
    assert.equal((await responderOfertaDoAtendimento(dep(), ladoCliente(caio), marcado.id, denovo.agendamento.operacao?.ofertaPendente?.id ?? "", true, as("13:57", semana))).tipo, "nao-encontrado", "só o cliente responde");
    const aceito = detalhe(await responderOfertaDoAtendimento(dep(), ladoCliente(), marcado.id, denovo.agendamento.operacao?.ofertaPendente?.id ?? "", true, as("13:57", semana)));
    assert.equal(aceito.agendamento.inicio, iso("14:00", semana));
    assert.ok(aceito.historicoOperacional?.some((evento) => evento.evento === "reagendado" && evento.detalhe?.includes("aceite")));
  });
  it("antecipar com o cliente presente resolve na hora; horário ocupado é recusado", async () => {
    const marcado = await marcar(caio, ids.corteJoao, "17:00", semana);
    assert.equal((await anteciparAtendimento(dep(), ladoJoao(), marcado.id, { inicio: iso("14:10", semana), presencial: true }, ids.usuarioDora, as("13:58", semana))).tipo, "horario-indisponivel");
    await registrarChegada(dep(), ladoJoao(), marcado.id, as("16:00", semana));
    assert.equal(detalhe(await anteciparAtendimento(dep(), ladoJoao(), marcado.id, { inicio: iso("16:05", semana) }, ids.usuarioDora, as("16:01", semana))).agendamento.inicio, iso("16:05", semana));
  });
  it("28 + 29. bloqueio extraordinário: mostra os afetados e não cancela ninguém; bloqueio bloqueia o horário", async () => {
    const semanaBloqueio = 5;
    const marcado = await marcar(lia, ids.corteJoao, "11:00", semanaBloqueio);
    const resultado = resultadoBloqueioExtraordinarioSchema.parse(await ok(joao, "POST", "/agenda/bloqueios-extraordinarios", { data: proximaTerca(semanaBloqueio), horaInicio: "10:00", horaFim: "13:00", motivo: "Imprevisto" }));
    assert.deepEqual(resultado.afetados.map((item: Agendamento) => [item.id, item.status]), [[marcado.id, "confirmado"]]);
    const detalheDele = detalhe(await obterAgendamento(ctx.banco, ladoCliente(), marcado.id));
    assert.equal(detalheDele.agendamento.status, "confirmado");
    const encaixe = await registrarEncaixe(dep(), ladoEmpresa(), { idCliente: randomUUID(), clienteIdentidadeId: caio.identidadeId, servicoId: ids.corteJoao, inicio: iso("12:00", semanaBloqueio), aceitarRisco: true }, ids.usuarioDora, as("12:00", semanaBloqueio));
    assert.equal(encaixe.tipo, "conflito");
    const daEmpresa = resultadoBloqueioExtraordinarioSchema.parse(await ok(barbeariaA, "POST", "/equipe/bloqueios-extraordinarios", { data: proximaTerca(semanaBloqueio), horaInicio: "10:00", horaFim: "12:00", vinculoId: ids.vinculoJoao }));
    assert.deepEqual(daEmpresa.afetados.map((item: Agendamento) => item.id), [marcado.id]);
    const naAgendaDa = async () => agendaEquipeSchema.parse(await ok(dora, "GET", `/empresas/${empresa.a.id}/equipe/agenda?de=${proximaTerca(semanaBloqueio)}&dias=1`)).profissionais.find((pessoa) => pessoa.vinculoId === ids.vinculoBia)?.itens.filter((item) => item.tipo === "indisponivel").length;
    assert.equal(await naAgendaDa(), 0, "o imprevisto de João não aparece na linha da Bia");
    await ok(barbeariaA, "POST", "/equipe/bloqueios-extraordinarios", { data: proximaTerca(semanaBloqueio), horaInicio: "15:00", horaFim: "16:00", vinculoId: ids.vinculoBia });
    assert.equal(await naAgendaDa(), 1, "o imprevisto da empresa para a Bia aparece na agenda da equipe");
    assert.equal((await chamar(salaoB, "POST", "/equipe/bloqueios-extraordinarios", { data: proximaTerca(semanaBloqueio), vinculoId: ids.vinculoJoao })).status, 404, "vínculo de outra empresa");
  });
});

describe("trocar profissional", () => {
  const semana = 6;
  it("22. escolha específica: exige o aceite; nada muda antes dele; 17. depois guarda original e efetivo", async () => {
    const marcado = await marcar(lia, ids.corteJoao, "10:00", semana);
    const oferecido = detalhe(await trocarProfissional(dep(), ladoEmpresa(), marcado.id, { vinculoId: ids.vinculoBia }, ids.usuarioDora, as("08:00", semana)));
    assert.equal(oferecido.agendamento.profissional.identidadeId, joao.identidadeId);
    const oferta = oferecido.agendamento.operacao?.ofertaPendente;
    assert.deepEqual([oferta?.tipo, oferta?.profissionalNome], ["trocar_profissional", "Bia"]);
    const aceito = detalhe(await responderOfertaDoAtendimento(dep(), ladoCliente(), marcado.id, oferta?.id ?? "", true, as("08:05", semana)));
    assert.equal(aceito.agendamento.profissional.identidadeId, bia.identidadeId);
    assert.deepEqual([aceito.agendamento.operacao?.profissionalOriginal, aceito.agendamento.servico.precoCentavos], ["João", 4000]);
    assert.ok(aceito.historicoOperacional?.some((evento) => evento.evento === "profissional_trocado" && evento.detalhe?.includes("aceite do cliente")));
    assert.equal((await chamar(joao, "GET", `/agenda/agendamentos/${marcado.id}`)).status, 404, "quem deixou de atender não vê mais");
  });
  it("23. 'pode ser outro': a troca é direta", async () => {
    const marcado = await marcar(caio, ids.corteJoao, "11:00", semana, { aceitaOutroProfissional: true });
    const trocado = detalhe(await trocarProfissional(dep(), ladoEmpresa(), marcado.id, { vinculoId: ids.vinculoBia }, ids.usuarioDora, as("08:00", semana)));
    assert.deepEqual([trocado.agendamento.profissional.identidadeId, trocado.agendamento.operacao?.ofertaPendente], [bia.identidadeId, null]);
  });
  it("24. o conflito físico protege a troca; profissional de outra empresa não entra; o profissional não troca", async () => {
    const daBia = await marcar(caio, ids.corteBia, "14:00", semana);
    const marcado = await marcar(lia, ids.corteJoao, "14:00", semana, { aceitaOutroProfissional: true });
    assert.equal((await trocarProfissional(dep(), ladoEmpresa(), marcado.id, { vinculoId: ids.vinculoBia }, ids.usuarioDora, as("08:00", semana))).tipo, "horario-indisponivel");
    const semAceite = await marcar(lia, ids.corteJoao, "14:30", semana);
    assert.equal((await trocarProfissional(dep(), ladoEmpresa(), semAceite.id, { vinculoId: ids.vinculoBia }, ids.usuarioDora, as("08:00", semana))).tipo, "ok", "o seguinte da Bia está livre");
    assert.equal((await trocarProfissional(dep(), ladoEmpresa(), marcado.id, { vinculoId: ids.vinculoJoaoB }, ids.usuarioDora, as("08:00", semana))).tipo, "dados-invalidos");
    assert.equal((await chamar(joao, "POST", `/equipe/agendamentos/${marcado.id}/trocar-profissional`, { vinculoId: ids.vinculoBia })).status, 404);
    assert.ok(daBia.id);
  });
});

describe("serviço extra", () => {
  const semana = 7;
  it("25 + 26. mesmo profissional, autorizado ali: alonga o atendimento e soma o valor", async () => {
    const marcado = await marcar(lia, ids.corteJoao, "10:00", semana);
    await iniciarAtendimento(dep(), ladoEmpresa(), marcado.id, as("10:00", semana));
    const depois = detalhe(await adicionarServicoExtra(dep(), ladoEmpresa(), marcado.id, { servicoId: ids.hidratacaoJoao, precoCentavos: 2000, autorizacao: "presencial" }, ids.usuarioDora, as("10:10", semana)));
    assert.deepEqual(depois.agendamento.operacao?.extras.map((extra) => [extra.nome, extra.precoCentavos, extra.situacao, extra.autorizacao]), [["Hidratação", 2000, "autorizado", "presencial"]]);
    assert.equal(depois.agendamento.operacao?.totalCentavos, 6000);
    assert.equal(depois.agendamento.fim, iso("10:50", semana));
    assert.equal(depois.agendamento.servico.precoCentavos, 4000, "o contratado continua como foi");
  });
  it("26. pelo Jaaa: fica pendente; só o 'sim' do cliente soma; recusar não muda nada", async () => {
    const marcado = await marcar(lia, ids.corteJoao, "14:00", semana);
    await registrarChegada(dep(), ladoEmpresa(), marcado.id, as("13:55", semana));
    const pedido = detalhe(await adicionarServicoExtra(dep(), ladoEmpresa(), marcado.id, { servicoId: ids.hidratacaoJoao, autorizacao: "pedir" }, ids.usuarioDora, as("13:56", semana)));
    const extra = pedido.agendamento.operacao?.extras[0];
    assert.deepEqual([extra?.situacao, pedido.agendamento.operacao?.totalCentavos, pedido.agendamento.fim], ["pendente", 4000, iso("14:30", semana)]);
    const sim = detalhe(await responderServicoExtra(dep(), ladoCliente(), marcado.id, extra?.id ?? "", true, as("13:57", semana)));
    assert.deepEqual([sim.agendamento.operacao?.extras[0]?.autorizacao, sim.agendamento.operacao?.totalCentavos, sim.agendamento.fim], ["jaaa", 6500, iso("14:50", semana)]);
    assert.equal((await responderServicoExtra(dep(), ladoCliente(), marcado.id, extra?.id ?? "", true, as("13:58", semana))).tipo, "transicao-invalida", "uma resposta só");
  });
  it("27. outro profissional é OUTRO atendimento: o extra é recusado e o encaixe cria outro", async () => {
    const marcado = await marcar(caio, ids.corteJoao, "16:00", semana);
    await iniciarAtendimento(dep(), ladoEmpresa(), marcado.id, as("16:00", semana));
    assert.equal((await adicionarServicoExtra(dep(), ladoEmpresa(), marcado.id, { servicoId: ids.corteBia, autorizacao: "presencial" }, ids.usuarioDora, as("16:05", semana))).tipo, "dados-invalidos");
    const outro = await registrarEncaixe(dep(), ladoEmpresa(), { idCliente: randomUUID(), clienteIdentidadeId: caio.identidadeId, servicoId: ids.corteBia, inicio: iso("16:05", semana) }, ids.usuarioDora, as("16:05", semana));
    assert.equal(outro.tipo, "criado", JSON.stringify(outro));
    if (outro.tipo === "criado") assert.notEqual(outro.agendamento.id, marcado.id);
  });
  it("extra que passa do próximo atendimento: avisa; só com a decisão de quem administra", async () => {
    const atual = await marcar(lia, ids.corteJoao, "17:00", semana);
    await marcar(caio, ids.corteJoao, "17:30", semana);
    await iniciarAtendimento(dep(), ladoEmpresa(), atual.id, as("17:00", semana));
    const entrada = { servicoId: ids.hidratacaoJoao, autorizacao: "presencial" as const };
    assert.equal((await adicionarServicoExtra(dep(), ladoEmpresa(), atual.id, entrada, ids.usuarioDora, as("17:10", semana))).tipo, "risco");
  });
});

describe("retorno, observações e histórico", () => {
  const semana = 8;
  let concluido = "";
  it("30 + 31. o retorno é um novo agendamento; o original continua concluído", async () => {
    const marcado = await marcar(lia, ids.corteJoao, "10:00", semana);
    concluido = marcado.id;
    await iniciarAtendimento(dep(), ladoEmpresa(), marcado.id, as("10:00", semana));
    const fim = detalhe(await encerrarAgendamento(dep(), ladoEmpresa(), marcado.id, "concluido", as("10:30", semana)));
    assert.deepEqual(fim.agendamento.operacao?.retorno, { ofertaId: ids.corteJoao, servicoId: null, empresaId: empresa.a.id });
    assert.deepEqual(fim.agendamento.operacao?.acoes, ["agendar_retorno"]);
    const retorno = agendamentoSchema.parse(await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/agendamentos`, { idCliente: randomUUID(), clienteIdentidadeId: lia.identidadeId, ofertaId: ids.corteJoao, inicio: iso("10:00", semana + 1), retornoDeId: concluido }));
    assert.equal(retorno.operacao?.retornoDeId, concluido);
    assert.equal(detalhe(await obterAgendamento(ctx.banco, ladoEmpresa(), concluido)).agendamento.status, "concluido");
  });
  it("34. observação interna: a empresa escreve; o cliente nunca vê; o histórico é só acréscimo", async () => {
    const lista = listaObservacoesSchema.parse(await ok(barbeariaA, "POST", `/equipe/agendamentos/${concluido}/observacoes`, { texto: "Prefere máquina 2." }));
    assert.deepEqual(lista.itens.map((nota) => [nota.texto, nota.por]), [["Prefere máquina 2.", "empresa"]]);
    assert.equal((await chamar(lia, "GET", `/equipe/agendamentos/${concluido}/observacoes`)).status, 404);
    assert.equal((await chamar(lia, "GET", `/agenda/agendamentos/${concluido}/observacoes`)).status >= 400, true);
    assert.ok(!JSON.stringify(detalhe(await obterAgendamento(ctx.banco, ladoCliente(), concluido))).includes("máquina"));
    await assert.rejects(ctx.banco.update(observacoesAtendimento).set({ texto: "Alterada" }).where(eq(observacoesAtendimento.agendamentoId, concluido)));
  });
  it("32 + 33. histórico do cliente: cada empresa só vê o dela", async () => {
    await registrarEncaixe(dep(), { papel: "empresa", identidadeId: empresa.b.identidadeId }, { idCliente: randomUUID(), clienteIdentidadeId: lia.identidadeId, servicoId: ids.escovaJoao, inicio: iso("15:00", semana) }, ids.usuarioDora, as("15:00", semana));
    const daA = historicoClienteSchema.parse(await ok(barbeariaA, "GET", `/equipe/clientes/${lia.identidadeId}/historico`));
    assert.ok(daA.itens.length > 0);
    assert.ok(daA.itens.every((item) => item.agendamento.empresa?.identidadeId === empresa.a.identidadeId), "só atendimentos da Barbearia A");
    assert.ok(daA.itens.some((item) => item.observacoes.some((nota) => nota.texto.includes("máquina"))));
    const daB = historicoClienteSchema.parse(await ok(salaoB, "GET", `/equipe/clientes/${lia.identidadeId}/historico`));
    assert.ok(daB.itens.length > 0);
    assert.ok(daB.itens.every((item) => item.agendamento.empresa?.identidadeId === empresa.b.identidadeId && item.observacoes.length === 0), "nada da Barbearia A");
    const doBeto = historicoClienteSchema.parse(await ok(beto, "GET", `/agenda/clientes/${lia.identidadeId}/historico`).catch(() => ({ itens: [], pagina: 0, temMais: false })));
    assert.deepEqual(doBeto.itens, []);
  });
});

describe("regressão: agenda independente", () => {
  const semana = 10;
  it("35. o profissional sem empresa opera com as mesmas ações", async () => {
    const marcado = agendamentoSchema.parse(await ok(lia, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: joao.identidadeId, servicoId: ids.barbaDoJoao, inicio: iso("10:00", semana) }));
    assert.equal(marcado.empresa, null);
    assert.equal(etapa(await registrarChegada(dep(), ladoJoao(), marcado.id, as("09:50", semana))), "chegou");
    assert.equal(etapa(await iniciarAtendimento(dep(), ladoJoao(), marcado.id, as("10:00", semana))), "em_atendimento");
    assert.deepEqual((await adicionarServicoExtra(dep(), ladoJoao(), marcado.id, { servicoId: ids.barbaDoJoao, autorizacao: "presencial" }, ids.usuarioDora, as("10:10", semana))).tipo, "ok");
    assert.equal(etapa(await encerrarAgendamento(dep(), ladoJoao(), marcado.id, "concluido", as("11:00", semana))), "concluido");
  });
  it("direto: iniciar muito antes do previsto anda a reserva, se estiver livre", async () => {
    const marcado = agendamentoSchema.parse(await ok(lia, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: joao.identidadeId, servicoId: ids.barbaDoJoao, inicio: iso("15:00", semana) }));
    const depois = detalhe(await iniciarAtendimento(dep(), ladoJoao(), marcado.id, as("13:00", semana)));
    assert.equal(depois.agendamento.inicio, iso("13:00", semana));
    assert.ok(depois.historicoOperacional?.some((evento) => evento.evento === "reagendado"));
  });
});
