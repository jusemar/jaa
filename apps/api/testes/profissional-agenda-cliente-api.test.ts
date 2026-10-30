import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { contatos, historicoAgendamento, mensagens, perfisProfissionais } from "@jaa/banco/schema";
import {
  agendamentoSchema,
  dataLocalDoInstante,
  detalheAgendamentoSchema,
  disponibilidadeServicoSchema,
  paginaNotificacoesSchema,
  respostaPerfilProfissionalSchema,
  somarDias,
  type PerfilProfissionalDoDono,
} from "@jaa/contratos";
import { and, count, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { agendarClienteComoProfissional, confirmarAgendamento } from "../src/features/agendamentos/casos-de-uso/confirmar-agendamento.js";
import { processarLembretes } from "../src/features/agendamentos/casos-de-uso/lembretes-agendamento.js";
import { horariosLivresDoServico } from "../src/features/profissionais/casos-de-uso/consultar-disponibilidade.js";
import { buscarServicoAgendavel } from "../src/features/profissionais/repositorios/repositorio-disponibilidade.js";
import { chaveConversaDireta } from "../src/features/conversas/repositorios/repositorio-conversas.js";
import { apagarAgendamentosDosPerfis } from "./apoio/agendamentos.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * O PROFISSIONAL AGENDA O CLIENTE: combinou direto com ele e marca na própria Agenda. É o MESMO
 * agendamento confirmado (Agenda, disponibilidade, conflito, conversa, card, histórico, avisos,
 * lembretes, contatos e política do cliente), pela MESMA confirmação — só sem a antecedência mínima,
 * que é regra do cliente marcar online. Lia: atende todo dia, o dia inteiro, antecedência de 2 h para o
 * cliente. Rui: só terça 08–18. Ana e Beto são clientes; Caio não tem perfil.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 5 }, (_, i) => `+553198712200${i}`), prefixoIp: "198.18.122." });
let lia: Pessoa;
let rui: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
let caio: Pessoa;
const ids = { corteLia: "", perfilLia: "", corteRui: "", perfilRui: "" };
const MIN = 60_000;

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

async function profissional(pessoa: Pessoa, periodos: Array<{ diaSemana: number; inicio: string; fim: string }>, antecedenciaMinimaMinutos: number) {
  await exigir(pessoa, "POST", "/profissional/perfil");
  await exigir(pessoa, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigir(pessoa, "PUT", "/profissional/perfil/base/ponto", { latitude: -19.9191, longitude: -43.9386 });
  let perfil = await exigir(pessoa, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  const atividade = perfil.atividades.find((item) => item.atividadeId === CABELEIREIRO)?.id ?? "";
  await exigir(pessoa, "PUT", `/profissional/perfil/atividades/${atividade}/horarios`, { periodos });
  perfil = await exigir(pessoa, "POST", `/profissional/perfil/atividades/${atividade}/servicos`, { nome: "Corte", duracaoMinutos: 60, precoCentavos: 4000 });
  await exigir(pessoa, "PATCH", `/profissional/perfil/atividades/${atividade}/configuracao`, { permiteAgendamento: true });
  await exigir(pessoa, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos, intervaloMinutos: 0, janelaMaximaDias: 60 });
  await exigir(pessoa, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  perfil = await exigir(pessoa, "POST", "/profissional/perfil/ativar");
  return { perfilId: perfil.id, corte: perfil.atividades.flatMap((item) => item.servicosOferecidos).find((servico) => servico.nome === "Corte")?.id ?? "" };
}

// O profissional marca o cliente na própria Agenda.
const agendar = (quem: Pessoa, cliente: Pessoa | string, inicio: string, { servicoId = ids.corteLia, idCliente = randomUUID() } = {}) =>
  chamar(quem, "POST", "/profissional/agendamentos", { idCliente, clienteIdentidadeId: typeof cliente === "string" ? cliente : cliente.identidadeId, servicoId, inicio });

async function horariosDoProfissional(quem: Pessoa, data: string, servicoId = ids.corteLia) {
  const resposta = await chamar(quem, "GET", `/profissional/agenda/servicos/${servicoId}/disponibilidade?data=${data}`);
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  return disponibilidadeServicoSchema.parse(resposta.corpo).horarios.map((horario) => horario.inicio);
}
async function horariosPublicos(data: string, servicoId = ids.corteLia, de: Pessoa = lia) {
  const resposta = await chamar(caio, "GET", `/profissionais/${de.identidadeId}/agenda/servicos/${servicoId}/disponibilidade?data=${data}`);
  return disponibilidadeServicoSchema.parse(resposta.corpo).horarios.map((horario) => horario.inicio);
}
const avisosDe = async (pessoa: Pessoa) => paginaNotificacoesSchema.parse((await chamar(pessoa, "GET", "/notificacoes")).corpo).itens;

before(async () => {
  await ctx.iniciar();
  lia = await ctx.criarPessoa(0, "pa_lia", "Lia");
  rui = await ctx.criarPessoa(1, "pa_rui", "Rui");
  ana = await ctx.criarPessoa(2, "pa_ana", "Ana");
  beto = await ctx.criarPessoa(3, "pa_beto", "Beto");
  caio = await ctx.criarPessoa(4, "pa_caio", "Caio");
  const daLia = await profissional(lia, [1, 2, 3, 4, 5, 6, 7].map((diaSemana) => ({ diaSemana, inicio: "00:00", fim: "24:00" })), 120);
  ids.corteLia = daLia.corte;
  ids.perfilLia = daLia.perfilId;
  const doRui = await profissional(rui, [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }], 0);
  ids.corteRui = doRui.corte;
  ids.perfilRui = doRui.perfilId;
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, [ids.perfilLia, ids.perfilRui].filter(Boolean));
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [lia, rui, ana, beto, caio].filter(Boolean).map((p) => p.identidadeId)));
  await ctx.encerrar();
});

describe("profissional agenda o cliente", () => {
  it("cria CONFIRMADO, do lado do profissional; aparece na Agenda e o horário some para todos", async () => {
    const inicio = instante("09:00");
    assert.ok((await horariosPublicos(proximaTerca())).includes(inicio));
    const resposta = await agendar(lia, ana, inicio);
    assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
    const agendamento = agendamentoSchema.parse(resposta.corpo);
    assert.deepEqual([agendamento.status, agendamento.papel, agendamento.cliente.identidadeId, agendamento.hora], ["confirmado", "profissional", ana.identidadeId, "09:00"]);
    assert.deepEqual(agendamento.acoes, ["cancelar", "reagendar"]);
    assert.equal(agendamento.alteracaoClienteAte, null, "a frase de prazo é do lado do cliente");

    const dia = (await chamar(lia, "GET", `/profissional/agenda/dia?data=${proximaTerca()}`)).corpo as { agendamentos: Array<{ id: string }> };
    assert.ok(dia.agendamentos.some((item) => item.id === agendamento.id));
    assert.ok(!(await horariosPublicos(proximaTerca())).includes(inicio));
    assert.ok(!(await horariosDoProfissional(lia, proximaTerca())).includes(inicio));
    // Para a cliente, é um agendamento dela como outro qualquer.
    const daAna = (await chamar(ana, "GET", "/agendamentos?situacao=proximos")).corpo as { itens: Array<{ id: string }> };
    assert.ok(daAna.itens.some((item) => item.id === agendamento.id));
  });

  it("conflito continua protegido (inclusive contra o cliente marcando ao mesmo tempo)", async () => {
    assert.equal((await agendar(lia, beto, instante("09:30"))).status, 409);
    const inicio = instante("11:00");
    const [doProfissional, doCliente] = await Promise.all([
      agendar(lia, ana, inicio),
      chamar(beto, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.corteLia, inicio }),
    ]);
    assert.deepEqual([doProfissional.status, doCliente.status].sort(), [201, 409]);
  });

  /*
   * RELÓGIO FIXO: a regra é relativa a "agora", então o teste ESCOLHE o agora (o mesmo padrão dos casos de
   * uso, que recebem `agora`) em vez de depender da hora em que a suíte roda — com o relógio real, perto
   * das 23 h o alvo de "daqui a 30 min" não cabia mais no dia (serviço de 60 min) e o teste falhava.
   * Agora: terça daqui a 3 semanas, 10:00 em São Paulo; alvo 10:30 (dentro das 2 h do cliente).
   */
  it("dentro da antecedência mínima do cliente (2 h), o profissional ainda marca; o cliente não (relógio fixo)", async () => {
    const dia = proximaTerca(3);
    const agora = new Date(instante("10:00", dia));
    const alvo = instante("10:30", dia);
    const servico = await buscarServicoAgendavel(ctx.banco, lia.identidadeId, ids.corteLia);
    assert.ok(servico);
    const livres = async (regras: "cliente" | "profissional") => (await horariosLivresDoServico(ctx.banco, servico, dia, agora, undefined, regras)).map((horario) => horario.inicio.toISOString());
    const doCliente = await livres("cliente");
    assert.ok(!doCliente.includes(alvo), "para o cliente, a 30 min não aparece");
    assert.equal(doCliente[0], instante("12:00", dia), "para o cliente, o primeiro é exatamente agora + 2 h");
    const doProfissional = await livres("profissional");
    assert.ok(doProfissional.includes(alvo), "para o profissional, aparece");
    assert.equal(doProfissional[0], instante("10:00", dia), "para o profissional, desde agora (nunca antes)");

    const dependencias = { banco: ctx.banco, eventosMensagens: ctx.eventosMensagens };
    const recusado = await confirmarAgendamento(dependencias, ana.identidadeId, { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.corteLia, inicio: alvo }, { agora });
    assert.equal(recusado.tipo, "horario-indisponivel");
    const criado = await agendarClienteComoProfissional(dependencias, lia.identidadeId, { idCliente: randomUUID(), clienteIdentidadeId: beto.identidadeId, servicoId: ids.corteLia, inicio: alvo }, { agora });
    assert.equal(criado.tipo, "criado");
    // Passado, nunca — nem para o profissional.
    const passado = await agendarClienteComoProfissional(dependencias, lia.identidadeId, { idCliente: randomUUID(), clienteIdentidadeId: beto.identidadeId, servicoId: ids.corteLia, inicio: instante("09:00", dia) }, { agora });
    assert.equal(passado.tipo, "horario-indisponivel");
  });

  /*
   * O mesmo pelas ROTAS (relógio real), sem depender da hora: com antecedência de 7 dias, o dia de
   * depois de amanhã (todo ele entre 24 h e 72 h à frente) fica inteiro DENTRO da antecedência do cliente,
   * qualquer que seja a hora da suíte. Cliente: nada. Profissional: o dia todo, e ele marca (às 03:00, longe
   * dos horários dos outros testes).
   */
  it("pelas rotas: a antecedência do cliente não vale para o profissional (independente da hora)", async () => {
    const depoisDeAmanha = somarDias(hoje(), 2);
    const as3h = instante("03:00", depoisDeAmanha);
    await exigir(lia, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 10_080 });
    try {
      assert.deepEqual(await horariosPublicos(depoisDeAmanha), [], "para o cliente, nada");
      assert.ok((await horariosDoProfissional(lia, depoisDeAmanha)).includes(as3h), "para o profissional, aparece");
      const recusado = await chamar(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.corteLia, inicio: as3h });
      assert.equal(recusado.status, 409);
      assert.equal((await agendar(lia, beto, as3h)).status, 201);
    } finally {
      await exigir(lia, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 120 });
    }
  });

  it("bloqueio e fora da grade continuam impedindo", async () => {
    assert.ok((await chamar(lia, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: proximaTerca(1), horaInicio: "14:00", horaFim: "16:00", motivo: "Compromisso" })).status < 300);
    assert.equal((await agendar(lia, ana, instante("14:00", proximaTerca(1)))).status, 409);
    // Rui só atende terça 08–18.
    assert.equal((await agendar(rui, ana, instante("19:00"), { servicoId: ids.corteRui })).status, 409);
    assert.equal((await agendar(rui, ana, instante("10:00", somarDias(proximaTerca(), 1)), { servicoId: ids.corteRui })).status, 409);
    assert.equal((await agendar(rui, ana, instante("10:00"), { servicoId: ids.corteRui })).status, 201);
  });

  it("retry com a mesma tentativa: um agendamento, um card, um aviso", async () => {
    const tentativa = randomUUID();
    const [um, dois] = await Promise.all([agendar(lia, beto, instante("13:00"), { idCliente: tentativa }), agendar(lia, beto, instante("13:00"), { idCliente: tentativa })]);
    assert.deepEqual([um.status, dois.status].sort(), [200, 201]);
    assert.equal(um.corpo.id, dois.corpo.id);
    const id = String(um.corpo.id);
    assert.equal((await ctx.banco.select({ total: count() }).from(mensagens).where(eq(mensagens.agendamentoId, id)))[0]?.total, 1);
    assert.equal((await avisosDe(beto)).filter((aviso) => aviso.agendamento!.id === id).length, 1);
  });
});

describe("o mesmo agendamento de sempre", () => {
  it("card único na conversa que já existia, enviado por quem marcou; a cliente o vê do lado dela", async () => {
    const aberta = await chamar(ana, "POST", "/conversas/diretas", { nomeUsuario: "pa_lia" });
    const conversaId = String(aberta.corpo.id);
    const resposta = await agendar(lia, ana, instante("15:00"));
    const id = String(resposta.corpo.id);
    const cards = await ctx.banco.select({ conversaId: mensagens.conversaId, remetente: mensagens.remetenteIdentidadeId }).from(mensagens).where(eq(mensagens.agendamentoId, id));
    assert.deepEqual(cards, [{ conversaId, remetente: lia.identidadeId }]);
    const paginaDaAna = (await chamar(ana, "GET", `/conversas/${conversaId}/mensagens`)).corpo as { mensagens: Array<{ agendamento: { id: string; clienteIdentidadeId: string } | null }> };
    const card = paginaDaAna.mensagens.find((mensagem) => mensagem.agendamento?.id === id);
    assert.equal(card?.agendamento?.clienteIdentidadeId, ana.identidadeId);
  });

  it("aviso para a cliente ('Lia marcou…'); a profissional não é avisada da própria ação", async () => {
    const resposta = await agendar(lia, beto, instante("16:00"));
    const id = String(resposta.corpo.id);
    const doBeto = (await avisosDe(beto)).filter((aviso) => aviso.agendamento!.id === id);
    assert.deepEqual(
      doBeto.map((aviso) => [aviso.tipo, aviso.texto, aviso.agendamento!.papel]),
      [["agendamento_novo", `Lia marcou Corte para ${proximaTerca().slice(8, 10)}/${proximaTerca().slice(5, 7)} às 16:00.`, "cliente"]],
    );
    assert.equal((await avisosDe(lia)).filter((aviso) => aviso.agendamento!.id === id).length, 0);
  });

  it("histórico: agendado pelo profissional; lembretes e contato como sempre", async () => {
    const resposta = await agendar(lia, ana, instante("10:00", proximaTerca(1)));
    const id = String(resposta.corpo.id);
    const detalhe = detalheAgendamentoSchema.parse((await chamar(ana, "GET", `/agendamentos/${id}`)).corpo);
    assert.deepEqual(detalhe.historico.map((evento) => [evento.evento, evento.por]), [["confirmado", "profissional"]]);
    const [autor] = await ctx.banco.select({ autor: historicoAgendamento.autorIdentidadeId }).from(historicoAgendamento).where(eq(historicoAgendamento.agendamentoId, id));
    assert.equal(autor?.autor, lia.identidadeId);

    const inicio = Date.parse(instante("10:00", proximaTerca(1)));
    const lembretes = (await processarLembretes({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens }, new Date(inicio - 1439 * MIN))).filter((n) => n.agendamentoId === id);
    assert.deepEqual(lembretes.map((n) => n.identidadeId), [ana.identidadeId]);

    const linhas = await ctx.banco.select({ total: count() }).from(contatos).where(and(eq(contatos.identidadeId, lia.identidadeId), eq(contatos.contatoIdentidadeId, ana.identidadeId)));
    assert.equal(linhas[0]?.total, 1, "o contato não duplica com vários agendamentos");
  });

  it("a cliente cancela e reagenda conforme a política do agendamento", async () => {
    const resposta = await agendar(lia, ana, instante("12:00", proximaTerca(1)));
    const id = String(resposta.corpo.id);
    const daAna = detalheAgendamentoSchema.parse((await chamar(ana, "GET", `/agendamentos/${id}`)).corpo).agendamento;
    assert.deepEqual(daAna.acoes, ["cancelar", "reagendar"]);
    assert.equal((await chamar(ana, "POST", `/agendamentos/${id}/reagendar`, { inicio: instante("13:00", proximaTerca(1)) })).status, 200);
    assert.equal((await chamar(ana, "POST", `/agendamentos/${id}/cancelar`)).status, 200);
  });
});

describe("quem pode", () => {
  it("outro profissional não agenda no perfil de outra pessoa; quem não tem perfil, também não", async () => {
    assert.equal((await agendar(rui, ana, instante("10:30"), { servicoId: ids.corteLia })).status, 404);
    assert.equal((await agendar(caio, ana, instante("10:30"))).status, 404);
    assert.equal((await chamar(rui, "GET", `/profissional/agenda/servicos/${ids.corteLia}/disponibilidade?data=${proximaTerca()}`)).status, 404);
  });

  it("como empresa: 403 (o perfil profissional é da pessoa)", async () => {
    const empresa = await chamar(lia, "POST", "/empresas", { nome: "Salão PA", nomeUsuario: "pa_salao", slug: "pa-salao" });
    assert.equal(empresa.status, 201);
    const comoEmpresa = como(lia, empresa.corpo.identidadeId as string);
    assert.equal((await agendar(comoEmpresa, ana, instante("17:00"))).status, 403);
    assert.equal((await chamar(comoEmpresa, "GET", `/profissional/agenda/servicos/${ids.corteLia}/disponibilidade?data=${proximaTerca()}`)).status, 403);
    // E a empresa não serve de cliente: precisa ser uma pessoa com conta.
    const empresaComoCliente = await agendar(lia, empresa.corpo.identidadeId as string, instante("17:00"));
    assert.deepEqual([empresaComoCliente.status, empresaComoCliente.corpo.codigo], [404, "IDENTIDADE_NAO_ENCONTRADA"]);
  });

  it("cliente inexistente: 404; a si mesmo: 400; campo a mais: 400", async () => {
    assert.equal((await agendar(lia, randomUUID(), instante("17:30"))).status, 404);
    assert.equal((await agendar(lia, lia, instante("17:30"))).status, 400);
    assert.equal((await chamar(lia, "POST", "/profissional/agendamentos", { idCliente: randomUUID(), clienteIdentidadeId: ana.identidadeId, servicoId: ids.corteLia, inicio: instante("17:30"), precoCentavos: 1 })).status, 400);
  });

  it("conversa: nada duplicado — uma conversa por par", async () => {
    const chave = chaveConversaDireta(lia.identidadeId, beto.identidadeId);
    const linhas = await ctx.banco.execute<{ total: number }>(`select count(*)::int as total from conversas where chave_direta = '${chave}'`);
    assert.equal(linhas.rows[0]?.total, 1);
  });
});
