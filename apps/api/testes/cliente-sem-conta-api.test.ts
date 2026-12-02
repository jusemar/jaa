import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { agendamentos, agendas, mensagens, notificacoes, snapshotsFinanceirosAtendimento } from "@jaa/banco/schema";
import { agendamentoSchema, dataLocalDoInstante, detalheVinculoSchema, respostaAgendaDaIdentidadeSchema, somarDias, type Agendamento } from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { encerrarAgendamento, type Lado } from "../src/features/agendamentos/casos-de-uso/gerir-agendamento.js";
import { apagarVinculosDasEmpresas } from "./apoio/equipe.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * CLIENTE SEM CONTA NO JAAA (0078): a recepção da BARBEARIA (de Dora) e o profissional independente (João, que
 * também atende pela barbearia com 40% de comissão) marcam quem chegou ou ligou — só nome e telefone opcional.
 * Prova: nenhuma conta/identidade criada, nada de card/aviso/contato com o cliente, mesma proteção de conflito,
 * conclusão com comissão de sempre, idempotência pela tentativa e privacidade (só quem administra vê o telefone).
 */
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 4 }, (_, i) => `+553198760500${i}`), prefixoIp: "198.18.221." });
let joao: Pessoa;
let dora: Pessoa;
let lia: Pessoa;
let beto: Pessoa;
let barbearia: Pessoa;
const empresa = { id: "", identidadeId: "" };
const ids = { corte: "", barbaPropria: "", vinculo: "", ofertaCorte: "" };

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(semanas = 0): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return somarDias(data, semanas * 7);
  }
}
const as = (hora: string, semanas = 0) => new Date(`${proximaTerca(semanas)}T${hora}:00-03:00`);

async function chamar(pessoa: Pessoa | null, metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa as Pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as Record<string, unknown> };
}
async function ok<T>(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown): Promise<T> {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.ok([200, 201].includes(resposta.status), `${metodo} ${caminho}: ${resposta.status} ${JSON.stringify(resposta.corpo)}`);
  return resposta.corpo as T;
}

async function servicoNaAgenda(pessoa: Pessoa, atividade: string, nome: string, duracaoMinutos: number, precoCentavos: number, agendavel: boolean) {
  await chamar(pessoa, "POST", "/agenda/ativar");
  let agenda = respostaAgendaDaIdentidadeSchema.parse((await chamar(pessoa, "POST", "/agenda/atividades", { nome: atividade })).corpo).agenda;
  const atividadeId = agenda?.atividades.find((item) => item.nome === atividade)?.id ?? "";
  agenda = respostaAgendaDaIdentidadeSchema.parse((await chamar(pessoa, "POST", `/agenda/atividades/${atividadeId}/servicos`, { nome, duracaoMinutos, precoCentavos })).corpo).agenda;
  if (agendavel) {
    await chamar(pessoa, "PUT", `/agenda/atividades/${atividadeId}/horarios`, { periodos: [{ diaSemana: 2, inicio: "08:00", fim: "12:00" }] });
    await chamar(pessoa, "PATCH", `/agenda/atividades/${atividadeId}`, { permiteAgendamento: true });
  }
  return agenda?.atividades.find((item) => item.id === atividadeId)?.servicosOferecidos.find((servico) => servico.nome === nome)?.id ?? "";
}

const pelaRecepcao = (corpo: Record<string, unknown>) => chamar(dora, "POST", `/empresas/${empresa.id}/equipe/agendamentos`, { idCliente: randomUUID(), ofertaId: ids.ofertaCorte, ...corpo });
const notificacoesDoAgendamento = (id: string) => ctx.banco.select({ identidadeId: notificacoes.identidadeId, tipo: notificacoes.tipo }).from(notificacoes).where(eq(notificacoes.agendamentoId, id));

before(async () => {
  await ctx.iniciar();
  [joao, dora, lia, beto] = await Promise.all([ctx.criarPessoa(0, "csc_joao", "João"), ctx.criarPessoa(1, "csc_dora", "Dora"), ctx.criarPessoa(2, "csc_lia", "Lia"), ctx.criarPessoa(3, "csc_beto", "Beto")]);
  const criada = await chamar(dora, "POST", "/empresas", { nome: "Barbearia Sem Conta", nomeUsuario: "csc_barbearia", slug: "csc-barbearia" });
  assert.equal(criada.status, 201, JSON.stringify(criada.corpo));
  empresa.id = String(criada.corpo.id);
  empresa.identidadeId = String(criada.corpo.identidadeId);
  assert.equal((await chamar(dora, "PUT", `/empresas/${empresa.id}/capacidades/equipe`, { ativa: true })).status, 200);
  barbearia = como(dora, empresa.identidadeId);
  ids.corte = await servicoNaAgenda(barbearia, "Cabelo", "Corte masculino", 30, 4000, false);
  ids.barbaPropria = await servicoNaAgenda(joao, "Atendimento próprio", "Barba", 20, 3000, true);
  const convite = detalheVinculoSchema.parse(
    await ok(dora, "POST", `/empresas/${empresa.id}/equipe/vinculos`, {
      nomeUsuario: "csc_joao",
      modelo: "empresa",
      servicos: [{ servicoId: ids.corte, precoCentavos: 4000, duracaoMinutos: 30 }],
      periodos: [{ diaSemana: 2, inicio: "13:00", fim: "18:00" }],
      financeiro: { comissao: { tipo: "percentual", percentualBp: 4000 }, recebedor: "empresa", desconto: { quem: "ambos", limitePercentualBp: 0 }, periodicidade: "mensal" },
    }),
  );
  ids.vinculo = convite.vinculo.id;
  const aceito = detalheVinculoSchema.parse(await ok(joao, "POST", `/vinculos/${ids.vinculo}/aceitar`, { propostaId: convite.vinculo.pendente?.id }));
  ids.ofertaCorte = aceito.vinculo.vigente?.servicos[0]?.id ?? "";
});

after(async () => {
  await apagarVinculosDasEmpresas(ctx.banco, [empresa.id].filter(Boolean));
  const todas = [joao, dora, lia, beto].filter(Boolean).map((pessoa) => pessoa.identidadeId).concat(empresa.identidadeId ? [empresa.identidadeId] : []);
  const agendasDeTodos = (await ctx.banco.select({ id: agendas.id }).from(agendas).where(inArray(agendas.identidadeId, todas))).map((linha) => linha.id);
  if (agendasDeTodos.length > 0) {
    const daAgenda = ctx.banco.select({ id: agendamentos.id }).from(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
    await ctx.banco.delete(mensagens).where(inArray(mensagens.agendamentoId, daAgenda));
    // Os agendamentos que sobraram (atendimento próprio; os da empresa já saíram com os vínculos).
    await ctx.banco.delete(notificacoes).where(inArray(notificacoes.agendamentoId, daAgenda));
    await ctx.banco.delete(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
  }
  await ctx.encerrar();
});

describe("recepção da empresa marca cliente sem conta", () => {
  let marcado: Agendamento;

  it("só nome (e telefone opcional): nenhuma conta criada, sem card, sem aviso ao cliente; o profissional é avisado", async () => {
    const idCliente = randomUUID();
    const resposta = await chamar(dora, "POST", `/empresas/${empresa.id}/equipe/agendamentos`, { idCliente, ofertaId: ids.ofertaCorte, inicio: as("14:00").toISOString(), clienteExterno: { nome: "  Carlos   Silva ", telefone: "(31) 99999-8888" } });
    assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
    marcado = agendamentoSchema.parse(resposta.corpo);
    assert.equal(marcado.cliente.nomeExibicao, "Carlos Silva");
    assert.equal(marcado.cliente.nomeUsuario, "", "sem @usuario: não há conta");
    assert.equal(marcado.cliente.identidadeId, marcado.id, "a parte cliente leva o id do agendamento (não há identidade)");
    assert.deepEqual(marcado.clienteExterno, { nome: "Carlos Silva", telefone: "+5531999998888" });
    const [linha] = await ctx.banco.select().from(agendamentos).where(eq(agendamentos.id, marcado.id));
    assert.equal(linha?.clienteIdentidadeId, null);
    assert.equal((await ctx.banco.select().from(mensagens).where(eq(mensagens.agendamentoId, marcado.id))).length, 0, "nenhum card/conversa");
    assert.deepEqual((await notificacoesDoAgendamento(marcado.id)).map((aviso) => [aviso.identidadeId, aviso.tipo]), [[joao.identidadeId, "agendamento_novo"]]);
    // A mesma tentativa repetida não duplica.
    const repetida = await chamar(dora, "POST", `/empresas/${empresa.id}/equipe/agendamentos`, { idCliente, ofertaId: ids.ofertaCorte, inicio: as("14:00").toISOString(), clienteExterno: { nome: "Carlos Silva", telefone: "(31) 99999-8888" } });
    assert.equal(agendamentoSchema.parse(repetida.corpo).id, marcado.id);
  });

  it("validação: nenhum ou os dois tipos de cliente, nome vazio e telefone inválido são recusados", async () => {
    for (const corpo of [{}, { clienteIdentidadeId: lia.identidadeId, clienteExterno: { nome: "Ana" } }, { clienteExterno: { nome: " " } }, { clienteExterno: { nome: "Ana", telefone: "123" } }]) {
      const resposta = await pelaRecepcao({ inicio: as("15:00").toISOString(), ...corpo });
      assert.equal(resposta.status, 400, JSON.stringify(corpo));
    }
  });

  it("a mesma proteção de conflito: ninguém mais cabe no horário do cliente sem conta (com ou sem conta)", async () => {
    assert.equal((await pelaRecepcao({ inicio: as("14:15").toISOString(), clienteExterno: { nome: "Outra Pessoa" } })).status, 409);
    assert.equal((await pelaRecepcao({ inicio: as("14:00").toISOString(), clienteIdentidadeId: lia.identidadeId })).status, 409);
  });

  it("privacidade: a empresa e o profissional veem nome e telefone; estranhos, nada", async () => {
    const daEmpresa = agendamentoSchema.parse((await ok<{ agendamento: unknown }>(barbearia, "GET", `/equipe/agendamentos/${marcado.id}`)).agendamento);
    assert.equal(daEmpresa.clienteExterno?.telefone, "+5531999998888");
    const doProfissional = agendamentoSchema.parse((await ok<{ agendamento: unknown }>(joao, "GET", `/agenda/agendamentos/${marcado.id}`)).agendamento);
    assert.equal(doProfissional.clienteExterno?.nome, "Carlos Silva");
    assert.equal((await chamar(beto, "GET", `/agenda/agendamentos/${marcado.id}`)).status, 404);
    assert.equal((await chamar(lia, "GET", `/agendamentos/${marcado.id}`)).status, 404);
  });

  it("concluir: comissão de 40% como sempre, com o nome do cliente no registro e sem identidade", async () => {
    const lado: Lado = { papel: "empresa", identidadeId: empresa.identidadeId };
    const resultado = await encerrarAgendamento({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens }, lado, marcado.id, "concluido", as("14:40"), { entrada: { formaPagamento: "dinheiro" }, operadorUsuarioId: undefined as never });
    assert.equal(resultado.tipo, "ok", JSON.stringify(resultado));
    const [registro] = await ctx.banco.select().from(snapshotsFinanceirosAtendimento).where(eq(snapshotsFinanceirosAtendimento.agendamentoId, marcado.id));
    assert.equal(registro?.clienteIdentidadeId, null);
    assert.equal(registro?.clienteNome, "Carlos Silva");
    assert.deepEqual([registro?.cobradoCentavos, registro?.comissaoCentavos, registro?.profissionalCentavos], [4000, 1600, 2400]);
  });
});

describe("profissional independente e encaixe com cliente sem conta", () => {
  it("o profissional marca na própria agenda e cancela; nada é enviado a ninguém de fora", async () => {
    const resposta = await chamar(joao, "POST", "/agenda/agendamentos", { idCliente: randomUUID(), servicoId: ids.barbaPropria, inicio: as("09:00").toISOString(), clienteExterno: { nome: "Maria Souza" } });
    assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
    const agendamento = agendamentoSchema.parse(resposta.corpo);
    assert.deepEqual(agendamento.clienteExterno, { nome: "Maria Souza", telefone: null });
    assert.equal((await notificacoesDoAgendamento(agendamento.id)).length, 0, "quem marcou é o dono; o cliente não tem conta");
    // Retorno é só para cliente com conta.
    assert.equal((await chamar(joao, "POST", "/agenda/agendamentos", { idCliente: randomUUID(), servicoId: ids.barbaPropria, inicio: as("10:00").toISOString(), clienteExterno: { nome: "Maria" }, retornoDeId: agendamento.id })).status, 400);
    const cancelado = await chamar(joao, "POST", `/agenda/agendamentos/${agendamento.id}/cancelar`, { motivo: "Cliente ligou desmarcando" });
    assert.equal(cancelado.status, 200, JSON.stringify(cancelado.corpo));
    assert.equal((await notificacoesDoAgendamento(agendamento.id)).length, 0);
  });

  it("encaixe (chegou sem hora marcada) com cliente sem conta, pela porta da empresa", async () => {
    const resposta = await chamar(barbearia, "POST", "/equipe/encaixes", { idCliente: randomUUID(), servicoId: ids.ofertaCorte, inicio: as("16:00").toISOString(), clienteExterno: { nome: "Pedro Encaixe", telefone: "31 3333-4444" } });
    assert.ok([200, 201].includes(resposta.status), JSON.stringify(resposta.corpo));
    const encaixe = agendamentoSchema.parse((resposta.corpo as { agendamento?: unknown }).agendamento ?? resposta.corpo);
    assert.deepEqual(encaixe.clienteExterno, { nome: "Pedro Encaixe", telefone: "+553133334444" });
    assert.equal((await ctx.banco.select().from(mensagens).where(eq(mensagens.agendamentoId, encaixe.id))).length, 0);
  });

  it("cliente com conta continua exatamente como antes (card na conversa e aviso)", async () => {
    const resposta = await pelaRecepcao({ inicio: as("15:00").toISOString(), clienteIdentidadeId: lia.identidadeId });
    assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
    const agendamento = agendamentoSchema.parse(resposta.corpo);
    assert.equal(agendamento.clienteExterno, undefined);
    assert.equal(agendamento.cliente.identidadeId, lia.identidadeId);
    assert.equal((await ctx.banco.select().from(mensagens).where(eq(mensagens.agendamentoId, agendamento.id))).length, 1);
    assert.ok((await notificacoesDoAgendamento(agendamento.id)).some((aviso) => aviso.identidadeId === lia.identidadeId));
  });
});
