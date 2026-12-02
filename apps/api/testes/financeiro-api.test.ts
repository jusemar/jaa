import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { agendamentos, agendas, descontosAtendimento, entradasFilaEspera, identidades, itensSnapshotFinanceiro, lancamentosFinanceiros, mensagens, notificacoes, pedidosCorrecaoFinanceira, snapshotsFinanceirosAtendimento } from "@jaa/banco/schema";
import {
  agendamentoSchema,
  dataLocalDoInstante,
  demonstrativoFinanceiroSchema,
  detalheAgendamentoSchema,
  detalheVinculoSchema,
  financeiroDoAgendamentoSchema,
  formatarCentavos,
  MOTIVO_PADRAO_AJUSTE,
  lancamentoFinanceiroSchema,
  linkDemonstrativoSchema,
  pendenciasPagaveisSchema,
  listaLancamentosSchema,
  listaPedidosCorrecaoSchema,
  pedidoCorrecaoSchema,
  resumoAgendamentoNaConversaSchema,
  respostaAgendaDaIdentidadeSchema,
  somarDias,
  textoNotificacaoVinculo,
  dadosNotificacaoVinculoSchema,
  type CondicoesFinanceiras,
  type DemonstrativoFinanceiro,
  type DetalheVinculo,
  type LancamentoFinanceiro,
  type RegraComissao,
} from "@jaa/contratos";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { cancelarAgendamento, encerrarAgendamento, type Lado } from "../src/features/agendamentos/casos-de-uso/gerir-agendamento.js";
import { adicionarServicoExtra, iniciarAtendimento, registrarChegada, responderServicoExtra, trocarProfissional } from "../src/features/atendimentos/casos-de-uso/operar-atendimento.js";
import { registrarAcerto, type ContextoFinanceiro } from "../src/features/financeiro/casos-de-uso/conta-do-vinculo.js";
import { apagarVinculosDasEmpresas } from "./apoio/equipe.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * FINANCEIRO ENTRE EMPRESA E PROFISSIONAL, pela API e pelos casos de uso (estes recebem o relógio, para "concluir" numa
 * terça futura). A BARBEARIA A (de Dora) tem João e Bia; o SALÃO B (de Edu) também tem João. Lia e Caio são clientes;
 * Beto é estranho. Os números de cada teste são lidos como DIFERENÇA do saldo, porque a conta do vínculo é contínua.
 */

const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 7 }, (_, i) => `+553198740400${i}`), prefixoIp: "198.18.215." });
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
const ids = { corte: "", barba: "", quimica: "", escova: "", vinculoJoao: "", vinculoBia: "", vinculoJoaoB: "", corteBia: "", escovaJoao: "", doLivre: "", usuarioDora: "" };
let ofertasJoao = { corte: "", barba: "", quimica: "" };
let semanaLivre = 0;

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(semanas = 0): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return somarDias(data, semanas * 7);
  }
}
// Cada atendimento tem a sua VAGA: oito por terça, de hora em hora; "10:00" é o início dela e o resto é relativo.
const VAGAS_POR_TERCA = 8;
const terca = (vaga: number) => proximaTerca(Math.floor(vaga / VAGAS_POR_TERCA));
function as(hora: string, vaga: number): Date {
  const minutos = Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5)) - 600 + 480 + (vaga % VAGAS_POR_TERCA) * 60;
  return new Date(`${terca(vaga)}T${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}:00-03:00`);
}
const iso = (hora: string, vaga: number) => as(hora, vaga).toISOString();
const dep = () => ({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens });
const ladoEmpresa = (): Lado => ({ papel: "empresa", identidadeId: empresa.a.identidadeId });
const ladoJoao = (): Lado => ({ papel: "profissional", identidadeId: joao.identidadeId });
const ladoBia = (): Lado => ({ papel: "profissional", identidadeId: bia.identidadeId });
const ampla = () => `de=${hoje()}&ate=${somarDias(hoje(), 300)}`;

async function chamar(pessoa: Pessoa | null, metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa as Pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as Record<string, unknown>, texto: resposta.body };
}

async function ok<T>(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown): Promise<T> {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.ok([200, 201].includes(resposta.status), `${metodo} ${caminho}: ${resposta.status} ${JSON.stringify(resposta.corpo)}`);
  return resposta.corpo as T;
}

async function criarEmpresaComEquipe(dono: Pessoa, nome: string, nomeUsuario: string) {
  const criada = await chamar(dono, "POST", "/empresas", { nome, nomeUsuario, slug: nomeUsuario.replaceAll("_", "-") });
  assert.equal(criada.status, 201, JSON.stringify(criada.corpo));
  const id = String(criada.corpo.id);
  assert.equal((await chamar(dono, "PUT", `/empresas/${id}/capacidades/equipe`, { ativa: true })).status, 200);
  return { id, identidadeId: String(criada.corpo.identidadeId) };
}

async function servicoNaAgenda(pessoa: Pessoa, atividade: string, nome: string, duracaoMinutos: number, precoCentavos: number) {
  await chamar(pessoa, "POST", "/agenda/ativar");
  let agenda = respostaAgendaDaIdentidadeSchema.parse((await chamar(pessoa, "POST", "/agenda/atividades", { nome: atividade })).corpo).agenda;
  const atividadeId = agenda?.atividades.find((item) => item.nome === atividade)?.id ?? "";
  agenda = respostaAgendaDaIdentidadeSchema.parse((await chamar(pessoa, "POST", `/agenda/atividades/${atividadeId}/servicos`, { nome, duracaoMinutos, precoCentavos })).corpo).agenda;
  return agenda?.atividades.find((item) => item.id === atividadeId)?.servicosOferecidos.find((servico) => servico.nome === nome)?.id ?? "";
}

const TERCA = [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }];
const VINTE: RegraComissao = { tipo: "percentual", percentualBp: 2000 };
const condicoes = (comissao: RegraComissao, resto: Partial<CondicoesFinanceiras> = {}): CondicoesFinanceiras => ({ comissao, recebedor: "empresa", desconto: { quem: "ambos", limitePercentualBp: 1000 }, periodicidade: "mensal", ...resto });
const SERVICOS_JOAO = () => [
  { servicoId: ids.corte, precoCentavos: 10000, duracaoMinutos: 30 },
  { servicoId: ids.barba, precoCentavos: 4000, duracaoMinutos: 15 },
  { servicoId: ids.quimica, precoCentavos: 15000, duracaoMinutos: 30 },
];

/** Uma condição nova entra pelo mecanismo de sempre: a empresa propõe, o João aceita. */
/*
 * Condição ANTIGA "o profissional recebe do cliente": desde 2026-11-29 nenhuma proposta NOVA pode trazê-la (o servidor
 * recusa), mas vínculos que já a aceitaram continuam valendo. Para seguir testando esses vínculos, a versão é aceita
 * pela API e regravada no banco DESCARTÁVEL como era antes da regra (triggers suspensos só nesta transação).
 */
async function tornarCondicaoAntiga(propostaId: string) {
  await ctx.banco.transaction(async (transacao) => {
    await transacao.execute(sql`set local session_replication_role = replica`);
    await transacao.execute(sql`update condicoes_financeiras_proposta set recebedor = 'profissional' where proposta_id = ${propostaId}`);
  });
}

async function combinar(financeiro: CondicoesFinanceiras | undefined, excecoes: Partial<Record<"corte" | "barba" | "quimica", RegraComissao>> = {}) {
  const antiga = financeiro?.recebedor === "profissional";
  if (financeiro && antiga) financeiro = { ...financeiro, recebedor: "empresa" };
  const servicos = SERVICOS_JOAO().map((servico) => {
    const nome = servico.servicoId === ids.corte ? "corte" : servico.servicoId === ids.barba ? "barba" : "quimica";
    const comissao = excecoes[nome];
    return comissao ? { ...servico, comissao } : servico;
  });
  const proposta = detalheVinculoSchema.parse(
    await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${ids.vinculoJoao}/propostas`, { emRespostaA: null, modelo: "empresa", servicos, periodos: TERCA, ...(financeiro ? { financeiro } : {}) }),
  );
  const aceito = detalheVinculoSchema.parse(await ok(joao, "POST", `/vinculos/${ids.vinculoJoao}/aceitar`, { propostaId: proposta.vinculo.pendente?.id }));
  if (antiga && aceito.vinculo.vigente) await tornarCondicaoAntiga(aceito.vinculo.vigente.id);
  const oferta = (id: string) => aceito.vinculo.vigente?.servicos.find((servico) => servico.servicoId === id)?.id ?? "";
  ofertasJoao = { corte: oferta(ids.corte), barba: oferta(ids.barba), quimica: oferta(ids.quimica) };
  return aceito;
}

const marcar = async (cliente: Pessoa, ofertaId: string, hora: string, semanas: number) =>
  agendamentoSchema.parse(await ok(cliente, "POST", "/agendamentos/equipe", { idCliente: randomUUID(), empresaIdentidadeId: empresa.a.identidadeId, ofertaId, inicio: iso(hora, semanas) }));

async function concluir(id: string, hora: string, semanas: number, formaPagamento?: string, lado: Lado = ladoEmpresa()) {
  const resultado = await encerrarAgendamento(dep(), lado, id, "concluido", as(hora, semanas), { entrada: formaPagamento ? { formaPagamento } : {}, operadorUsuarioId: undefined as never });
  assert.equal(resultado.tipo, "ok", JSON.stringify(resultado));
}

/** O banco recusou, e pelo motivo esperado (a mensagem do driver vem embrulhada em `cause`). */
const recusadoPeloBanco = (promessa: PromiseLike<unknown>, motivo: RegExp) =>
  assert.rejects(Promise.resolve(promessa), (erro: Error & { cause?: Error & { constraint?: string } }) => motivo.test(`${erro.cause?.message ?? erro.message} ${erro.cause?.constraint ?? ""}`));

const proximaSemana = () => (semanaLivre += 1);
/** A primeira vaga de uma terça em que nada mais acontece. */
const tercaSoDeste = () => (semanaLivre = (Math.floor(semanaLivre / VAGAS_POR_TERCA) + 2) * VAGAS_POR_TERCA);

/** Marca e conclui um corte numa terça própria; devolve o snapshot. */
async function atendimentoConcluido(formaPagamento?: string, oferta = () => ofertasJoao.corte) {
  const semana = proximaSemana();
  const marcado = await marcar(lia, oferta(), "10:00", semana);
  await concluir(marcado.id, "10:40", semana, formaPagamento);
  const financeiro = financeiroDoAgendamentoSchema.parse(await ok(barbeariaA, "GET", `/equipe/agendamentos/${marcado.id}/financeiro`));
  assert.ok(financeiro.snapshot, "o snapshot nasce com a conclusão");
  return { id: marcado.id, snapshot: financeiro.snapshot };
}

const demonstrativoEmpresa = async (consulta = ampla()) => demonstrativoFinanceiroSchema.parse(await ok(dora, "GET", `/empresas/${empresa.a.id}/financeiro/demonstrativo?${consulta}`));
const demonstrativoJoao = async (consulta = ampla()) => demonstrativoFinanceiroSchema.parse(await ok(joao, "GET", `/financeiro/demonstrativo?${consulta}`));
const contaDo = (demonstrativo: DemonstrativoFinanceiro, vinculoId: string) => {
  const conta = demonstrativo.vinculos.find((item) => item.vinculoId === vinculoId);
  assert.ok(conta);
  return conta.totais;
};
/** Positivo = a empresa deve ao João. */
async function saldoJoao() {
  const total = contaDo(await demonstrativoJoao(), ids.vinculoJoao).saldoTotal;
  return total.aReceberCentavos - total.aPagarCentavos;
}
const acertar = (quem: "empresa" | "profissional", corpo: Record<string, unknown>, vinculoId = ids.vinculoJoao) =>
  quem === "empresa" ? chamar(dora, "POST", `/empresas/${empresa.a.id}/financeiro/vinculos/${vinculoId}/acertos`, corpo) : chamar(joao, "POST", `/financeiro/vinculos/${vinculoId}/acertos`, corpo);
const listaLancamentosEmpresa = async (tipo = "atendimento") => listaLancamentosSchema.parse(await ok(dora, "GET", `/empresas/${empresa.a.id}/financeiro/lancamentos?vinculoId=${ids.vinculoJoao}&tipo=${tipo}&${ampla()}`)).itens;
const lancamentosJoao = async (consulta = ampla()) => listaLancamentosSchema.parse(await ok(joao, "GET", `/financeiro/lancamentos?vinculoId=${ids.vinculoJoao}&${consulta}`)).itens;

before(async () => {
  await ctx.iniciar();
  [joao, bia, dora, edu, lia, caio, beto] = await Promise.all([
    ctx.criarPessoa(0, "fi_joao", "João"),
    ctx.criarPessoa(1, "fi_bia", "Bia"),
    ctx.criarPessoa(2, "fi_dora", "Dora"),
    ctx.criarPessoa(3, "fi_edu", "Edu"),
    ctx.criarPessoa(4, "fi_lia", "Lia"),
    ctx.criarPessoa(5, "fi_caio", "Caio"),
    ctx.criarPessoa(6, "fi_beto", "Beto"),
  ]);
  empresa.a = await criarEmpresaComEquipe(dora, "Barbearia A", "fi_barbearia_a");
  empresa.b = await criarEmpresaComEquipe(edu, "Salão B", "fi_salao_b");
  barbeariaA = como(dora, empresa.a.identidadeId);
  salaoB = como(edu, empresa.b.identidadeId);
  ids.corte = await servicoNaAgenda(barbeariaA, "Cortes", "Corte", 30, 10000);
  ids.barba = await servicoNaAgenda(barbeariaA, "Barbas", "Barba", 15, 4000);
  ids.quimica = await servicoNaAgenda(barbeariaA, "Químicas", "Química", 30, 15000);
  ids.escova = await servicoNaAgenda(salaoB, "Cabelo", "Escova", 45, 6000);
  ids.doLivre = await servicoNaAgenda(joao, "Por conta", "Corte livre", 30, 5000);
  for (const dono of [barbeariaA, salaoB, joao]) assert.equal((await chamar(dono, "PATCH", "/agenda/configuracao", { janelaMaximaDias: 180 })).status, 200);
  // Convite SEM falar de dinheiro: é como os vínculos anteriores a esta fase estão.
  const convite = detalheVinculoSchema.parse(await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos`, { nomeUsuario: "fi_joao", modelo: "empresa", servicos: SERVICOS_JOAO(), periodos: TERCA }));
  const aceito = detalheVinculoSchema.parse(await ok(joao, "POST", `/vinculos/${convite.vinculo.id}/aceitar`, { propostaId: convite.vinculo.pendente?.id }));
  ids.vinculoJoao = aceito.vinculo.id;
  const oferta = (id: string) => aceito.vinculo.vigente?.servicos.find((servico) => servico.servicoId === id)?.id ?? "";
  ofertasJoao = { corte: oferta(ids.corte), barba: oferta(ids.barba), quimica: oferta(ids.quimica) };
  const conviteBia = detalheVinculoSchema.parse(
    await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos`, { nomeUsuario: "fi_bia", modelo: "empresa", servicos: [{ servicoId: ids.corte, precoCentavos: 10000, duracaoMinutos: 30 }], periodos: TERCA, financeiro: condicoes({ tipo: "percentual", percentualBp: 5000 }) }),
  );
  const aceitoBia = detalheVinculoSchema.parse(await ok(bia, "POST", `/vinculos/${conviteBia.vinculo.id}/aceitar`, { propostaId: conviteBia.vinculo.pendente?.id }));
  ids.vinculoBia = aceitoBia.vinculo.id;
  ids.corteBia = aceitoBia.vinculo.vigente?.servicos[0]?.id ?? "";
  const conviteB = detalheVinculoSchema.parse(
    await ok(edu, "POST", `/empresas/${empresa.b.id}/equipe/vinculos`, { nomeUsuario: "fi_joao", modelo: "empresa", servicos: [{ servicoId: ids.escova, precoCentavos: 6000, duracaoMinutos: 45 }], periodos: TERCA, financeiro: condicoes({ tipo: "fixo", valorCentavos: 1000 }) }),
  );
  const aceitoB = detalheVinculoSchema.parse(await ok(joao, "POST", `/vinculos/${conviteB.vinculo.id}/aceitar`, { propostaId: conviteB.vinculo.pendente?.id }));
  ids.vinculoJoaoB = aceitoB.vinculo.id;
  ids.escovaJoao = aceitoB.vinculo.vigente?.servicos[0]?.id ?? "";
  const [conta] = await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, dora.identidadeId));
  ids.usuarioDora = conta?.usuarioId ?? "";
});

after(async () => {
  const todas = [joao, bia, dora, edu, lia, caio, beto].filter(Boolean).map((pessoa) => pessoa.identidadeId).concat([empresa.a.identidadeId, empresa.b.identidadeId].filter(Boolean));
  const agendasDeTodos = (await ctx.banco.select({ id: agendas.id }).from(agendas).where(inArray(agendas.identidadeId, todas))).map((linha) => linha.id);
  await apagarVinculosDasEmpresas(ctx.banco, [empresa.a.id, empresa.b.id].filter(Boolean));
  if (agendasDeTodos.length > 0) {
    await ctx.banco.delete(entradasFilaEspera).where(inArray(entradasFilaEspera.agendaId, agendasDeTodos));
    const daAgenda = ctx.banco.select({ id: agendamentos.id }).from(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
    await ctx.banco.delete(notificacoes).where(inArray(notificacoes.agendamentoId, daAgenda));
    await ctx.banco.delete(mensagens).where(inArray(mensagens.agendamentoId, daAgenda));
    await ctx.banco.delete(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
  }
  await ctx.banco.delete(agendas).where(inArray(agendas.identidadeId, todas));
  await ctx.encerrar();
});

describe("compatibilidade: vínculo que nunca tratou de dinheiro", () => {
  it("atendimento concluído não inventa obrigação nem snapshot", async () => {
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    await concluir(marcado.id, "10:40", semana, "pix");
    assert.equal(financeiroDoAgendamentoSchema.parse(await ok(barbeariaA, "GET", `/equipe/agendamentos/${marcado.id}/financeiro`)).snapshot, null);
    assert.equal(await saldoJoao(), 0);
  });
  it("o demonstrativo diz que as condições ainda não foram combinadas", async () => {
    const conta = (await demonstrativoJoao()).vinculos.find((item) => item.vinculoId === ids.vinculoJoao);
    assert.equal(conta?.condicoesCombinadas, false);
  });
  it("desconto sem condições é recusado com clareza", async () => {
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    const resposta = await chamar(barbeariaA, "POST", `/equipe/agendamentos/${marcado.id}/desconto`, { idCliente: randomUUID(), valorCentavos: 100 });
    assert.equal(resposta.corpo.codigo, "VINCULO_SEM_CONDICOES_FINANCEIRAS");
  });
  it("exceção de comissão sem regra padrão é recusada", async () => {
    const servicos = SERVICOS_JOAO().map((servico) => ({ ...servico, comissao: VINTE }));
    const resposta = await chamar(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${ids.vinculoJoao}/propostas`, { emRespostaA: null, modelo: "empresa", servicos, periodos: TERCA });
    assert.equal(resposta.corpo.codigo, "PROPOSTA_INVALIDA");
  });
});

describe("negociação e modelos de comissão", () => {
  it("5. até o aceite, a condição vigente continua valendo", async () => {
    const proposta = detalheVinculoSchema.parse(await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${ids.vinculoJoao}/propostas`, { emRespostaA: null, modelo: "empresa", servicos: SERVICOS_JOAO(), periodos: TERCA, financeiro: condicoes(VINTE) }));
    assert.equal(proposta.vinculo.vigente?.financeiro, null);
    assert.deepEqual(proposta.vinculo.pendente?.financeiro?.comissao, VINTE);
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    await concluir(marcado.id, "10:40", semana);
    assert.equal(financeiroDoAgendamentoSchema.parse(await ok(barbeariaA, "GET", `/equipe/agendamentos/${marcado.id}/financeiro`)).snapshot, null, "a proposta pendente não vale");
    await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${ids.vinculoJoao}/retirar`, { propostaId: proposta.vinculo.pendente?.id });
  });
  it("1. sem comissão: tudo pertence ao profissional", async () => {
    await combinar(condicoes({ tipo: "sem_comissao" }));
    const antes = await saldoJoao();
    const { snapshot } = await atendimentoConcluido("dinheiro");
    assert.equal(snapshot.comissaoCentavos, 0);
    assert.equal(snapshot.profissionalCentavos, 10000);
    assert.equal(await saldoJoao(), antes + 10000);
  });
  it("2. percentual; 5. empresa recebe: R$100, R$20 da empresa, R$80 a repassar", async () => {
    await combinar(condicoes(VINTE, { recebedor: "empresa" }));
    const antes = await saldoJoao();
    const { snapshot } = await atendimentoConcluido("pix");
    assert.deepEqual([snapshot.cobradoCentavos, snapshot.comissaoCentavos, snapshot.profissionalCentavos, snapshot.recebedor], [10000, 2000, 8000, "empresa"]);
    assert.equal(await saldoJoao(), antes + 8000);
  });
  it("6. profissional recebe: R$100, R$80 dele, R$20 a repassar à empresa", async () => {
    await combinar(condicoes(VINTE, { recebedor: "profissional" }));
    const antes = await saldoJoao();
    const { snapshot } = await atendimentoConcluido("debito");
    assert.equal(snapshot.recebedor, "profissional");
    assert.equal(await saldoJoao(), antes - 2000);
  });
  it("3. valor fixo", async () => {
    await combinar(condicoes({ tipo: "fixo", valorCentavos: 3000 }));
    const { snapshot } = await atendimentoConcluido("credito");
    assert.equal(snapshot.comissaoCentavos, 3000);
    assert.deepEqual(snapshot.itens[0]?.regra, { tipo: "fixo", valorCentavos: 3000 });
  });
  it("4. exceção por serviço prevalece sobre a regra padrão", async () => {
    await combinar(condicoes(VINTE), { barba: { tipo: "percentual", percentualBp: 1500 }, quimica: { tipo: "fixo", valorCentavos: 3000 } });
    const padrao = await atendimentoConcluido("outro");
    assert.equal(padrao.snapshot.itens[0]?.regraOrigem, "padrao");
    assert.equal(padrao.snapshot.comissaoCentavos, 2000);
    const barba = await atendimentoConcluido("pix", () => ofertasJoao.barba);
    assert.equal(barba.snapshot.itens[0]?.regraOrigem, "excecao");
    assert.equal(barba.snapshot.comissaoCentavos, 600);
    const quimica = await atendimentoConcluido("pix", () => ofertasJoao.quimica);
    assert.equal(quimica.snapshot.comissaoCentavos, 3000);
  });
  it("proposta só de horário herda o dinheiro combinado, com as exceções", async () => {
    const aceito: DetalheVinculo = await combinar(undefined);
    assert.deepEqual(aceito.vinculo.vigente?.financeiro?.comissao, VINTE);
    assert.deepEqual(aceito.vinculo.vigente?.servicos.find((servico) => servico.servicoId === ids.barba)?.comissao, { tipo: "percentual", percentualBp: 1500 });
  });
  it("7–11. a forma de pagamento fica registrada e nada mais é pedido", async () => {
    await combinar(condicoes(VINTE));
    for (const forma of ["dinheiro", "pix", "debito", "credito", "outro"]) {
      const { snapshot } = await atendimentoConcluido(forma);
      assert.equal(snapshot.formaPagamento, forma);
    }
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    const invalida = await encerrarAgendamento(dep(), ladoEmpresa(), marcado.id, "concluido", as("10:40", semana), { entrada: { formaPagamento: "cartao", numero: "4111" } });
    assert.equal(invalida.tipo, "dados-invalidos", "dado de cartão nunca passa");
    const semForma = await encerrarAgendamento(dep(), ladoEmpresa(), marcado.id, "concluido", as("10:40", semana));
    assert.equal(semForma.tipo, "ok", "app anterior a esta fase conclui como sempre");
  });
});

describe("descontos", () => {
  const descontar = (pessoa: Pessoa, porta: "agenda" | "equipe", id: string, corpo: Record<string, unknown>) => chamar(pessoa, "POST", `/${porta}/agendamentos/${id}/desconto`, { idCliente: randomUUID(), ...corpo });

  it("12. dentro do limite: aplica na hora, com autor; 14. comissão sobre o valor efetivo", async () => {
    await combinar(condicoes(VINTE, { desconto: { quem: "ambos", limitePercentualBp: 2000 } }));
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    const resposta = detalheAgendamentoSchema.parse((await descontar(barbeariaA, "equipe", marcado.id, { valorCentavos: 2000, motivo: "Cliente antigo" })).corpo);
    assert.equal(resposta.agendamento.operacao?.descontoCentavos, 2000);
    assert.equal(resposta.agendamento.operacao?.cobradoCentavos, 8000);
    assert.equal(resposta.agendamento.operacao?.financeiro?.desconto?.por, "empresa");
    assert.ok(resposta.historicoOperacional?.some((evento) => evento.evento === "desconto_aplicado"));
    await concluir(marcado.id, "10:40", semana, "pix");
    const { snapshot } = financeiroDoAgendamentoSchema.parse(await ok(barbeariaA, "GET", `/equipe/agendamentos/${marcado.id}/financeiro`));
    assert.deepEqual([snapshot?.brutoCentavos, snapshot?.descontoCentavos, snapshot?.cobradoCentavos, snapshot?.comissaoCentavos], [10000, 2000, 8000, 1600]);
    assert.equal(snapshot?.desconto?.por, "empresa");
    assert.equal(snapshot?.desconto?.motivo, "Cliente antigo");
  });
  it("13. acima do limite: pendente, nada muda até o OUTRO lado aceitar", async () => {
    await combinar(condicoes(VINTE, { desconto: { quem: "ambos", limitePercentualBp: 1000 } }));
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    const pedido = detalheAgendamentoSchema.parse((await descontar(joao, "agenda", marcado.id, { percentualBp: 3000 })).corpo);
    const desconto = pedido.agendamento.operacao?.financeiro?.desconto;
    assert.equal(desconto?.situacao, "pendente");
    assert.equal(desconto?.valorCentavos, 3000);
    assert.equal(pedido.agendamento.operacao?.cobradoCentavos, 10000, "nada mudou");
    assert.equal(desconto?.podeResponder, false, "quem pede não aprova");
    assert.equal((await chamar(joao, "POST", `/agenda/agendamentos/${marcado.id}/desconto/${desconto?.id}/aceitar`)).status, 409, "autoaprovação é recusada");
    const avisos = (await ctx.banco.select().from(notificacoes).where(eq(notificacoes.agendamentoId, marcado.id))).filter((aviso) => aviso.tipo === "agendamento_resposta_pedida");
    assert.deepEqual(avisos.map((aviso) => aviso.identidadeId), [empresa.a.identidadeId], "o outro lado é avisado; o cliente não");
    const aceito = detalheAgendamentoSchema.parse(await ok(barbeariaA, "POST", `/equipe/agendamentos/${marcado.id}/desconto/${desconto?.id}/aceitar`));
    assert.equal(aceito.agendamento.operacao?.cobradoCentavos, 7000);
    assert.equal(aceito.agendamento.operacao?.financeiro?.desconto?.aprovadoPor, "empresa");
    await concluir(marcado.id, "10:40", semana);
    const { snapshot } = financeiroDoAgendamentoSchema.parse(await ok(barbeariaA, "GET", `/equipe/agendamentos/${marcado.id}/financeiro`));
    assert.equal(snapshot?.desconto?.aprovadoPor, "empresa");
    assert.equal(snapshot?.comissaoCentavos, 1400);
  });
  it("pedido sem resposta caduca ao concluir: o financeiro não trava o atendimento", async () => {
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    await descontar(joao, "agenda", marcado.id, { percentualBp: 5000 });
    await concluir(marcado.id, "10:40", semana);
    const { snapshot } = financeiroDoAgendamentoSchema.parse(await ok(barbeariaA, "GET", `/equipe/agendamentos/${marcado.id}/financeiro`));
    assert.equal(snapshot?.descontoCentavos, 0);
    const [linha] = await ctx.banco.select({ situacao: descontosAtendimento.situacao }).from(descontosAtendimento).where(eq(descontosAtendimento.agendamentoId, marcado.id));
    assert.equal(linha?.situacao, "caducado");
  });
  it("quem não pode conceder é recusado; recusar e retirar liberam outro desconto", async () => {
    await combinar(condicoes(VINTE, { desconto: { quem: "empresa", limitePercentualBp: 1000 } }));
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    assert.equal((await descontar(joao, "agenda", marcado.id, { valorCentavos: 100 })).corpo.codigo, "DESCONTO_NAO_PERMITIDO");
    const primeiro = detalheAgendamentoSchema.parse((await descontar(barbeariaA, "equipe", marcado.id, { valorCentavos: 500 })).corpo);
    assert.equal((await descontar(barbeariaA, "equipe", marcado.id, { valorCentavos: 100 })).corpo.codigo, "DESCONTO_JA_EXISTE");
    const retirado = detalheAgendamentoSchema.parse(await ok(barbeariaA, "POST", `/equipe/agendamentos/${marcado.id}/desconto/${primeiro.agendamento.operacao?.financeiro?.desconto?.id}/retirar`));
    assert.equal(retirado.agendamento.operacao?.descontoCentavos, 0);
    assert.equal((await descontar(barbeariaA, "equipe", marcado.id, { valorCentavos: 20000 })).corpo.codigo, "DESCONTO_INVALIDO");
    await combinar(condicoes(VINTE));
  });
  it("repetir o MESMO pedido não duplica", async () => {
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    const idCliente = randomUUID();
    await chamar(barbeariaA, "POST", `/equipe/agendamentos/${marcado.id}/desconto`, { idCliente, valorCentavos: 500 });
    await chamar(barbeariaA, "POST", `/equipe/agendamentos/${marcado.id}/desconto`, { idCliente, valorCentavos: 500 });
    assert.equal((await ctx.banco.select().from(descontosAtendimento).where(eq(descontosAtendimento.agendamentoId, marcado.id))).length, 1);
  });
  it("o estranho, a outra empresa e o cliente não concedem", async () => {
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    assert.equal((await descontar(salaoB, "equipe", marcado.id, { valorCentavos: 100 })).status, 404);
    assert.equal((await descontar(bia, "agenda", marcado.id, { valorCentavos: 100 })).status, 404);
    assert.equal((await descontar(lia, "agenda", marcado.id, { valorCentavos: 100 })).status, 404);
  });
});

describe("vários serviços e serviço extra", () => {
  it("15–18. cada serviço tem o seu cálculo; o desconto geral rateia e os centavos fecham", async () => {
    await combinar(condicoes(VINTE, { desconto: { quem: "ambos", limitePercentualBp: 10000 } }), { barba: { tipo: "percentual", percentualBp: 1500 } });
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    await registrarChegada(dep(), ladoEmpresa(), marcado.id, as("09:55", semana));
    await iniciarAtendimento(dep(), ladoEmpresa(), marcado.id, as("10:00", semana));
    const extra = await adicionarServicoExtra(dep(), ladoEmpresa(), marcado.id, { servicoId: ofertasJoao.barba, autorizacao: "pedir", aceitarRisco: true }, ids.usuarioDora);
    assert.equal(extra.tipo, "ok");
    const pendente = extra.tipo === "ok" ? extra.detalhe.agendamento.operacao?.extras[0] : undefined;
    assert.ok(pendente);
    await responderServicoExtra(dep(), { papel: "cliente", identidadeId: lia.identidadeId }, marcado.id, pendente.id, true, as("10:05", semana));
    await chamar(barbeariaA, "POST", `/equipe/agendamentos/${marcado.id}/desconto`, { idCliente: randomUUID(), valorCentavos: 1001 });
    await concluir(marcado.id, "10:50", semana, "pix");
    const { snapshot } = financeiroDoAgendamentoSchema.parse(await ok(barbeariaA, "GET", `/equipe/agendamentos/${marcado.id}/financeiro`));
    assert.ok(snapshot);
    assert.deepEqual(snapshot.itens.map((item) => item.tipo), ["principal", "extra"]);
    assert.deepEqual(snapshot.itens.map((item) => item.precoCentavos), [10000, 4000]);
    assert.deepEqual(snapshot.itens.map((item) => item.descontoCentavos), [715, 286], "maior resto");
    assert.equal(snapshot.itens[1]?.regraOrigem, "excecao");
    assert.equal(snapshot.itens.reduce((soma, item) => soma + item.cobradoCentavos, 0), snapshot.cobradoCentavos);
    assert.equal(snapshot.cobradoCentavos, 12999);
    assert.equal(snapshot.comissaoCentavos, 1857 + 557);
    assert.equal(snapshot.comissaoCentavos + snapshot.profissionalCentavos, snapshot.cobradoCentavos);
    await combinar(condicoes(VINTE));
  });
  it("extra pendente na conclusão não entra na conta", async () => {
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    await iniciarAtendimento(dep(), ladoEmpresa(), marcado.id, as("10:00", semana));
    await adicionarServicoExtra(dep(), ladoEmpresa(), marcado.id, { servicoId: ofertasJoao.barba, autorizacao: "pedir", aceitarRisco: true }, ids.usuarioDora);
    await concluir(marcado.id, "10:50", semana);
    const { snapshot } = financeiroDoAgendamentoSchema.parse(await ok(barbeariaA, "GET", `/equipe/agendamentos/${marcado.id}/financeiro`));
    assert.equal(snapshot?.brutoCentavos, 10000);
  });
  it("troca de profissional: quem atendeu é quem entra na conta, pelas condições dele", async () => {
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    const trocado = await trocarProfissional(dep(), ladoEmpresa(), marcado.id, { vinculoId: ids.vinculoBia, presencial: true }, ids.usuarioDora, as("09:00", semana));
    assert.equal(trocado.tipo, "ok", JSON.stringify(trocado));
    await concluir(marcado.id, "10:40", semana, "pix");
    const { snapshot } = financeiroDoAgendamentoSchema.parse(await ok(barbeariaA, "GET", `/equipe/agendamentos/${marcado.id}/financeiro`));
    assert.equal(snapshot?.vinculoId, ids.vinculoBia);
    assert.equal(snapshot?.profissionalNome, "Bia");
    assert.equal(snapshot?.comissaoCentavos, 5000, "a regra da Bia é 50%");
  });
});

describe("snapshot imutável", () => {
  it("19. o banco recusa alterar ou apagar snapshot, itens e lançamentos", async () => {
    const { snapshot } = await atendimentoConcluido("pix");
    const [lancamento] = await ctx.banco.select().from(lancamentosFinanceiros).where(eq(lancamentosFinanceiros.snapshotId, snapshot.id));
    assert.ok(lancamento);
    const recusa = /Registro financeiro não muda/;
    await recusadoPeloBanco(ctx.banco.update(snapshotsFinanceirosAtendimento).set({ comissaoCentavos: 1 }).where(eq(snapshotsFinanceirosAtendimento.id, snapshot.id)), recusa);
    await recusadoPeloBanco(ctx.banco.delete(snapshotsFinanceirosAtendimento).where(eq(snapshotsFinanceirosAtendimento.id, snapshot.id)), recusa);
    await recusadoPeloBanco(ctx.banco.update(itensSnapshotFinanceiro).set({ comissaoCentavos: 1 }).where(eq(itensSnapshotFinanceiro.snapshotId, snapshot.id)), recusa);
    await recusadoPeloBanco(ctx.banco.update(lancamentosFinanceiros).set({ efeitoCentavos: 1 }).where(eq(lancamentosFinanceiros.id, lancamento.id)), recusa);
    await recusadoPeloBanco(ctx.banco.delete(lancamentosFinanceiros).where(eq(lancamentosFinanceiros.id, lancamento.id)), recusa);
  });
  it("o banco recusa snapshot cujos itens não fecham", async () => {
    await recusadoPeloBanco(
      ctx.banco.execute(sql`
        with s as (select * from snapshots_financeiros_atendimento limit 1)
        insert into itens_snapshot_financeiro (snapshot_id, tipo, nome, preco_centavos, desconto_centavos, cobrado_centavos, regra_tipo, regra_origem, comissao_centavos)
        select id, 'principal', 'x', 10, 20, 0, 'sem_comissao', 'padrao', 5 from s
      `),
      /itens_snapshot_financeiro_conta_coerente/,
    );
  });
  it("20. alterar o vínculo depois não muda o passado", async () => {
    const { snapshot } = await atendimentoConcluido("pix");
    assert.equal(snapshot.comissaoCentavos, 2000);
    await combinar(condicoes({ tipo: "percentual", percentualBp: 9000 }));
    const depois = await atendimentoConcluido("pix");
    assert.equal(depois.snapshot.comissaoCentavos, 9000, "a condição nova vale para frente");
    const relido = financeiroDoAgendamentoSchema.parse(await ok(barbeariaA, "GET", `/equipe/agendamentos/${snapshot.agendamentoId}/financeiro`));
    assert.equal(relido.snapshot?.comissaoCentavos, 2000, "o atendimento já concluído não recalcula");
    assert.ok((relido.snapshot?.versaoCondicoes ?? 0) < depois.snapshot.versaoCondicoes);
    await combinar(condicoes(VINTE));
  });
});

describe("acertos, ajustes e estornos", () => {
  const acerto = (valorCentavos: number, extra: Record<string, unknown> = {}) => ({ idCliente: randomUUID(), valorCentavos, data: hoje(), forma: "pix", ...extra });

  it("25. saldo empresa → profissional; 24. acerto parcial mantém o resto pendente", async () => {
    const antes = await saldoJoao();
    assert.ok(antes > 0, "até aqui a empresa deve ao João");
    const resposta = await acertar("empresa", acerto(antes - 50));
    assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
    const lancamento = lancamentoFinanceiroSchema.parse(resposta.corpo);
    assert.equal(lancamento.pagador, "empresa");
    assert.equal(lancamento.autor, "empresa");
    assert.equal(await saldoJoao(), 50);
    assert.equal(contaDo(await demonstrativoJoao(), ids.vinculoJoao).saldoTotal.aReceberCentavos, 50);
    assert.equal(contaDo(await demonstrativoEmpresa(), ids.vinculoJoao).saldoTotal.aPagarCentavos, 50);
  });
  it("23. acerto total zera; depois não há o que acertar", async () => {
    assert.equal((await acertar("empresa", acerto(50, { forma: "dinheiro", observacao: "Em mãos" }))).status, 201);
    assert.equal(await saldoJoao(), 0);
    assert.equal((await acertar("empresa", acerto(1))).corpo.codigo, "SEM_SALDO_PENDENTE");
  });
  it("não aceita acerto maior que o saldo, data no futuro nem valor quebrado", async () => {
    await atendimentoConcluido("pix");
    const saldo = await saldoJoao();
    assert.equal((await acertar("empresa", acerto(saldo + 1))).corpo.codigo, "ACERTO_MAIOR_QUE_O_SALDO");
    assert.equal((await acertar("empresa", acerto(1, { data: somarDias(hoje(), 2) }))).status, 400);
    assert.equal((await acertar("empresa", acerto(10.5))).status, 400);
    assert.equal((await acertar("empresa", { idCliente: randomUUID(), valorCentavos: 1, data: hoje(), forma: "cartao" })).status, 400);
  });
  it("26. saldo profissional → empresa: quem paga é quem deve", async () => {
    await acertar("empresa", acerto(await saldoJoao()));
    await combinar(condicoes(VINTE, { recebedor: "profissional" }));
    await atendimentoConcluido("pix");
    assert.equal(await saldoJoao(), -2000);
    // Só a empresa registra; quem pagou continua sendo quem devia.
    assert.equal((await acertar("profissional", acerto(2000))).status, 403);
    const lancamento = lancamentoFinanceiroSchema.parse((await acertar("empresa", acerto(2000))).corpo);
    assert.deepEqual([lancamento.pagador, lancamento.autor], ["profissional", "empresa"]);
    assert.equal(await saldoJoao(), 0);
    await combinar(condicoes(VINTE));
  });
  it("22. ajuste: motivo curto recusado (em branco vira o padrão), autoria registrada e só a favor do OUTRO lado", async () => {
    const motivoCurto = await chamar(dora, "POST", `/empresas/${empresa.a.id}/financeiro/vinculos/${ids.vinculoJoao}/ajustes`, { idCliente: randomUUID(), valorCentavos: 100, aFavorDe: "profissional", motivo: "ok" });
    assert.equal(motivoCurto.status, 400);
    const aMeuFavor = await chamar(dora, "POST", `/empresas/${empresa.a.id}/financeiro/vinculos/${ids.vinculoJoao}/ajustes`, { idCliente: randomUUID(), valorCentavos: 100, aFavorDe: "empresa", motivo: "Quero pagar menos" });
    assert.equal(aMeuFavor.corpo.codigo, "AJUSTE_NAO_PERMITIDO", "ninguém apaga a própria dívida sozinho");
    const antes = await saldoJoao();
    const ajuste = lancamentoFinanceiroSchema.parse(await ok(dora, "POST", `/empresas/${empresa.a.id}/financeiro/vinculos/${ids.vinculoJoao}/ajustes`, { idCliente: randomUUID(), valorCentavos: 300, aFavorDe: "profissional", motivo: "Bônus combinado" }));
    assert.equal(ajuste.motivo, "Bônus combinado");
    assert.equal(ajuste.autor, "empresa");
    assert.equal(await saldoJoao(), antes + 300);
    const [aviso] = await ctx.banco.select().from(notificacoes).where(eq(notificacoes.chave, `lancamento:${ajuste.id}`));
    assert.equal(aviso?.identidadeId, joao.identidadeId, "o outro lado é avisado");
  });
  it("21. estorno de atendimento: só quem perde com ele; original intacto e saldo volta", async () => {
    await combinar(condicoes(VINTE, { recebedor: "profissional" }));
    const antes = await saldoJoao();
    await atendimentoConcluido("pix");
    assert.equal(await saldoJoao(), antes - 2000);
    const original = (await lancamentosJoao()).find((item: LancamentoFinanceiro) => item.tipo === "atendimento" && item.valorCentavos === 2000 && item.estornadoCentavos === 0);
    assert.ok(original);
    assert.deepEqual([original.podeEstornar, original.podePedirEstorno], [false, false], "o profissional só acompanha");
    const doJoao = await chamar(joao, "POST", `/financeiro/vinculos/${ids.vinculoJoao}/lancamentos/${original.id}/estorno`, { idCliente: randomUUID(), motivo: "Não devo" });
    assert.deepEqual([doJoao.status, doJoao.corpo.codigo], [403, "IDENTIDADE_NAO_AUTORIZADA"]);
    const semMotivo = await chamar(dora, "POST", `/empresas/${empresa.a.id}/financeiro/vinculos/${ids.vinculoJoao}/lancamentos/${original.id}/estorno`, { idCliente: randomUUID() });
    assert.equal(semMotivo.status, 400);
    const estorno = lancamentoFinanceiroSchema.parse(await ok(dora, "POST", `/empresas/${empresa.a.id}/financeiro/vinculos/${ids.vinculoJoao}/lancamentos/${original.id}/estorno`, { idCliente: randomUUID(), motivo: "Atendimento refeito sem custo" }));
    assert.equal(estorno.originalId, original.id);
    assert.equal(estorno.valorCentavos, 2000);
    assert.equal(await saldoJoao(), antes);
    const relido = (await lancamentosJoao()).find((item: LancamentoFinanceiro) => item.id === original.id);
    assert.equal(relido?.valorCentavos, 2000, "o lançamento original continua lá");
    assert.equal(relido?.estornadoCentavos, 2000);
    assert.equal((await chamar(dora, "POST", `/empresas/${empresa.a.id}/financeiro/vinculos/${ids.vinculoJoao}/lancamentos/${original.id}/estorno`, { idCliente: randomUUID(), motivo: "De novo" })).corpo.codigo, "ESTORNO_INVALIDO");
    assert.equal((await chamar(dora, "POST", `/empresas/${empresa.a.id}/financeiro/vinculos/${ids.vinculoJoao}/lancamentos/${estorno.id}/estorno`, { idCliente: randomUUID(), motivo: "Estorno do estorno" })).corpo.codigo, "ESTORNO_INVALIDO");
    await combinar(condicoes(VINTE));
  });
  it("o profissional não contesta nem estorna um pagamento: só acompanha (403, nada muda)", async () => {
    await atendimentoConcluido("pix");
    const saldo = await saldoJoao();
    const pagamento = lancamentoFinanceiroSchema.parse((await acertar("empresa", acerto(saldo))).corpo);
    assert.equal(await saldoJoao(), 0);
    const tentativa = await chamar(joao, "POST", `/financeiro/vinculos/${ids.vinculoJoao}/lancamentos/${pagamento.id}/estorno`, { idCliente: randomUUID(), valorCentavos: 1000, motivo: "Recebi menos" });
    assert.equal(tentativa.status, 403);
    assert.equal(await saldoJoao(), 0);
  });
  it("o banco recusa estorno que passa do original, mesmo por fora da regra", async () => {
    const [qualquer] = await ctx.banco.select().from(lancamentosFinanceiros).where(eq(lancamentosFinanceiros.tipo, "ajuste"));
    assert.ok(qualquer);
    await recusadoPeloBanco(
      ctx.banco.insert(lancamentosFinanceiros).values({ vinculoId: qualquer.vinculoId, tipo: "estorno", efeitoCentavos: -(qualquer.efeitoCentavos + 1), referencia: hoje(), originalId: qualquer.id, motivo: "Demais", idCliente: randomUUID(), autorLado: "empresa", autorIdentidadeId: empresa.a.identidadeId }),
      /Estorno incoerente/,
    );
  });
});

describe("correção com concordância das partes", () => {
  const acerto = (valorCentavos: number) => ({ idCliente: randomUUID(), valorCentavos, data: hoje(), forma: "pix" });
  const empresaVinculo = () => `/empresas/${empresa.a.id}/financeiro/vinculos/${ids.vinculoJoao}`;
  const joaoVinculo = () => `/financeiro/vinculos/${ids.vinculoJoao}`;

  it("a empresa pede; o profissional só acompanha: não aceita, não recusa, não retira nem pede (403); nada muda", async () => {
    await atendimentoConcluido("pix");
    const antes = await saldoJoao();
    assert.ok(antes > 500);
    const pedido = pedidoCorrecaoSchema.parse(await ok(dora, "POST", `${empresaVinculo()}/pedidos-correcao`, { tipo: "ajuste", idCliente: randomUUID(), valorCentavos: 500, motivo: "Lançado a maior" }));
    assert.deepEqual([pedido.situacao, pedido.por, pedido.podeRetirar], ["pendente", "empresa", true]);
    assert.equal(await saldoJoao(), antes, "pendente não mexe na conta");
    const avisos = await ctx.banco.select().from(notificacoes).where(eq(notificacoes.chave, `correcao:${pedido.id}:pedida`));
    assert.equal(avisos[0]?.identidadeId, joao.identidadeId, "o profissional é avisado");
    assert.equal((await chamar(dora, "POST", `${empresaVinculo()}/pedidos-correcao/${pedido.id}/aceitar`)).corpo.codigo, "PEDIDO_CORRECAO_INVALIDO", "autoaprovação é recusada");
    assert.equal((await chamar(edu, "POST", `/empresas/${empresa.b.id}/financeiro/vinculos/${ids.vinculoJoao}/pedidos-correcao/${pedido.id}/aceitar`)).status, 404, "outra empresa não responde");
    const visto = listaPedidosCorrecaoSchema.parse(await ok(joao, "GET", "/financeiro/pedidos-correcao")).itens.find((item) => item.id === pedido.id);
    assert.deepEqual([visto?.podeResponder, visto?.podeRetirar], [false, false]);
    for (const acao of ["aceitar", "recusar", "retirar"]) assert.equal((await chamar(joao, "POST", `${joaoVinculo()}/pedidos-correcao/${pedido.id}/${acao}`)).status, 403, acao);
    assert.equal((await chamar(joao, "POST", `${joaoVinculo()}/pedidos-correcao`, { tipo: "ajuste", idCliente: randomUUID(), valorCentavos: 100, motivo: "Quero pedir" })).status, 403);
    assert.equal(await saldoJoao(), antes);
    assert.equal(pedidoCorrecaoSchema.parse(await ok(dora, "POST", `${empresaVinculo()}/pedidos-correcao/${pedido.id}/retirar`)).situacao, "retirado");
  });

  it("retry do pedido não duplica; outro conteúdo com o mesmo id é recusado", async () => {
    const antes = await saldoJoao();
    const corpo = { tipo: "ajuste", idCliente: randomUUID(), valorCentavos: 100, motivo: "Tentativa de ajuste" };
    const [a, b] = await Promise.all([chamar(dora, "POST", `${empresaVinculo()}/pedidos-correcao`, corpo), chamar(dora, "POST", `${empresaVinculo()}/pedidos-correcao`, corpo)]);
    assert.deepEqual([a.status, b.status].sort(), [200, 201]);
    assert.equal(a.corpo.id, b.corpo.id);
    assert.equal((await chamar(dora, "POST", `${empresaVinculo()}/pedidos-correcao`, { ...corpo, valorCentavos: 200 })).corpo.codigo, "ID_CLIENTE_REUTILIZADO");
    assert.equal(pedidoCorrecaoSchema.parse(await ok(dora, "POST", `${empresaVinculo()}/pedidos-correcao/${a.corpo.id}/retirar`)).situacao, "retirado");
    assert.equal(await saldoJoao(), antes);
  });

  it("furo fechado: quem deu um crédito não o desfaz sozinho, e o banco recusa mesmo por fora da regra", async () => {
    const antes = await saldoJoao();
    const bonus = lancamentoFinanceiroSchema.parse(await ok(dora, "POST", `${empresaVinculo()}/ajustes`, { idCliente: randomUUID(), valorCentavos: 700, aFavorDe: "profissional", motivo: "Bônus do mês" }));
    assert.equal(bonus.podeEstornar, false);
    assert.equal(bonus.podePedirEstorno, true);
    assert.equal((await chamar(dora, "POST", `${empresaVinculo()}/lancamentos/${bonus.id}/estorno`, { idCliente: randomUUID(), motivo: "Mudei de ideia" })).corpo.codigo, "AJUSTE_NAO_PERMITIDO");
    assert.equal(await saldoJoao(), antes + 700);
    await recusadoPeloBanco(
      ctx.banco.insert(lancamentosFinanceiros).values({ vinculoId: ids.vinculoJoao, tipo: "ajuste", efeitoCentavos: -100, referencia: hoje(), motivo: "Por fora", idCliente: randomUUID(), autorLado: "empresa", autorIdentidadeId: empresa.a.identidadeId }),
      /aceite da outra parte/,
    );
    assert.equal(await saldoJoao(), antes + 700);
    await acertar("empresa", acerto(await saldoJoao()));
  });

  it("o banco recusa alterar ou apagar um pedido já respondido", async () => {
    const pedido = pedidoCorrecaoSchema.parse(await ok(dora, "POST", `${empresaVinculo()}/pedidos-correcao`, { tipo: "ajuste", idCliente: randomUUID(), valorCentavos: 100, motivo: "Para testar o banco" }));
    await ok(dora, "POST", `${empresaVinculo()}/pedidos-correcao/${pedido.id}/retirar`);
    await recusadoPeloBanco(ctx.banco.update(pedidosCorrecaoFinanceira).set({ situacao: "aceito" }).where(eq(pedidosCorrecaoFinanceira.id, pedido.id)), /só recebe a resposta/);
    await recusadoPeloBanco(ctx.banco.delete(pedidosCorrecaoFinanceira).where(eq(pedidosCorrecaoFinanceira.id, pedido.id)), /não é apagado/);
  });

  it("a empresa B não alcança o vínculo da empresa A; cliente não tem rota", async () => {
    assert.equal((await chamar(edu, "POST", `/empresas/${empresa.b.id}/financeiro/vinculos/${ids.vinculoJoao}/pedidos-correcao`, { tipo: "ajuste", idCliente: randomUUID(), valorCentavos: 1, motivo: "Tentativa" })).status, 404);
    assert.equal((await chamar(lia, "POST", `/financeiro/vinculos/${ids.vinculoJoao}/pedidos-correcao`, { tipo: "ajuste", idCliente: randomUUID(), valorCentavos: 1, motivo: "Tentativa" })).status, 403, "comando de profissional: 403 igual para qualquer vínculo");
    assert.deepEqual(listaPedidosCorrecaoSchema.parse(await ok(lia, "GET", "/financeiro/pedidos-correcao")).itens, []);
  });
});

describe("ajuste de remuneração da conta: pagamento por fora, sem escolher atendimento, sem dívida nova", () => {
  const acerto = (valorCentavos: number) => ({ idCliente: randomUUID(), valorCentavos, data: hoje(), forma: "pix" });
  const empresaVinculo = () => `/empresas/${empresa.a.id}/financeiro/vinculos/${ids.vinculoJoao}`;
  const ajustar = (corpo: Record<string, unknown>, pessoa: Pessoa = dora) => chamar(pessoa, "POST", `${pessoa === dora ? empresaVinculo() : `/financeiro/vinculos/${ids.vinculoJoao}`}/ajuste-remuneracao`, { idCliente: randomUUID(), ...corpo });
  const pagavelEmpresa = async () => pendenciasPagaveisSchema.parse(await ok(dora, "GET", `/empresas/${empresa.a.id}/financeiro/pendencias`)).itens.find((item) => item.vinculoId === ids.vinculoJoao);
  const totaisEmpresa = async () => contaDo(await demonstrativoEmpresa(), ids.vinculoJoao);
  const totaisDoJoao = async () => contaDo(await demonstrativoJoao(), ids.vinculoJoao);

  before(async () => {
    // Conta zerada, um corte de R$ 100 recebido pela empresa (R$ 80 do João, R$ 20 de comissão) e pago ao João.
    const saldo = await saldoJoao();
    if (saldo !== 0) await acertar("empresa", acerto(Math.abs(saldo)));
    await atendimentoConcluido("pix");
    await acertar("empresa", acerto(await saldoJoao()));
    assert.equal(await saldoJoao(), 0);
    const [empresaT, joaoT] = [await totaisEmpresa(), await totaisDoJoao()];
    assert.ok(empresaT.comissaoCentavos > 0 && joaoT.acertadoCentavos > 0);
  });

  it("cenário aprovado: pagou mais 10 por fora → comissão −10, remuneração +10, pago +10, nada a pagar, um lançamento novo", async () => {
    const [antesEmpresa, antesJoao] = [await totaisEmpresa(), await totaisDoJoao()];
    const doVinculo = () => ctx.banco.select().from(lancamentosFinanceiros).where(eq(lancamentosFinanceiros.vinculoId, ids.vinculoJoao)).orderBy(asc(lancamentosFinanceiros.id));
    const lancamentosAntes = await doVinculo();
    const resposta = await ajustar({ valorCentavos: 1000, sentido: "aumentar" });
    assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
    const ajuste = lancamentoFinanceiroSchema.parse(resposta.corpo);
    assert.deepEqual([ajuste.tipo, ajuste.valorCentavos, ajuste.efeitoParaMimCentavos, ajuste.pagador, ajuste.aFavorDe, ajuste.originalId, ajuste.atendimento, ajuste.motivo, ajuste.autor], ["ajuste", 1000, 0, "empresa", "profissional", null, null, MOTIVO_PADRAO_AJUSTE, "empresa"]);
    assert.equal(await saldoJoao(), 0, "pagamento e obrigação andam juntos");
    const [depoisEmpresa, depoisJoao] = [await totaisEmpresa(), await totaisDoJoao()];
    assert.equal(depoisEmpresa.comissaoCentavos, antesEmpresa.comissaoCentavos - 1000);
    assert.equal(depoisEmpresa.acertadoCentavos, antesEmpresa.acertadoCentavos + 1000);
    assert.equal(depoisJoao.liquidoProfissionalCentavos, antesJoao.liquidoProfissionalCentavos + 1000);
    assert.equal(depoisJoao.acertadoCentavos, antesJoao.acertadoCentavos + 1000);
    assert.equal(depoisEmpresa.recebidoEmpresaCentavos, antesEmpresa.recebidoEmpresaCentavos, "o recebido do cliente não muda");
    assert.deepEqual([depoisEmpresa.saldoTotal, depoisEmpresa.ajustesCentavos], [{ aReceberCentavos: 0, aPagarCentavos: 0 }, antesEmpresa.ajustesCentavos]);
    assert.deepEqual(await pagavelEmpresa(), { vinculoId: ids.vinculoJoao, aPagarCentavos: 0, aReceberCentavos: 0 }, "nenhum 'Pagar'");
    const lancamentosDepois = await doVinculo();
    assert.deepEqual(lancamentosDepois.map((item) => item.id), [...lancamentosAntes.map((item) => item.id), ajuste.id], "um lançamento novo");
    assert.deepEqual(lancamentosDepois.slice(0, -1), lancamentosAntes, "os anteriores não mudam");
    assert.equal((await lancamentosJoao(`${ampla()}&tipo=acerto`)).filter((item) => item.id === ajuste.id).length, 1, "no filtro de pagamentos");
    const [aviso] = await ctx.banco.select().from(notificacoes).where(eq(notificacoes.chave, `lancamento:${ajuste.id}`));
    assert.equal(aviso?.identidadeId, joao.identidadeId, "o João é avisado, sem precisar confirmar");
  });

  it("devolução de R$ 5: comissão +5, remuneração −5, pago −5, nada a pagar; +5 para a empresa, −5 para o profissional", async () => {
    const [antesEmpresa, antesJoao] = [await totaisEmpresa(), await totaisDoJoao()];
    const devolucao = lancamentoFinanceiroSchema.parse((await ajustar({ valorCentavos: 500, sentido: "reduzir", motivo: "Devolveu em dinheiro" })).corpo);
    assert.deepEqual([devolucao.pagador, devolucao.aFavorDe, devolucao.motivo], ["profissional", "empresa", "Devolveu em dinheiro"]);
    const [depoisEmpresa, depoisJoao] = [await totaisEmpresa(), await totaisDoJoao()];
    assert.deepEqual([depoisEmpresa.comissaoCentavos, depoisEmpresa.acertadoCentavos, depoisEmpresa.recebidoEmpresaCentavos], [antesEmpresa.comissaoCentavos + 500, antesEmpresa.acertadoCentavos - 500, antesEmpresa.recebidoEmpresaCentavos]);
    assert.deepEqual([depoisJoao.liquidoProfissionalCentavos, depoisJoao.acertadoCentavos], [antesJoao.liquidoProfissionalCentavos - 500, antesJoao.acertadoCentavos - 500]);
    assert.equal(await saldoJoao(), 0);
  });

  it("limites acumulados: aumentar até a comissão da conta, reduzir até o que o profissional recebeu; valor inválido é recusado", async () => {
    for (const valorCentavos of [0, -100, 10.5]) assert.equal((await ajustar({ valorCentavos, sentido: "aumentar" })).status, 400, String(valorCentavos));
    // Tetos por cima (a conta do João acumula atendimentos de outros testes, alguns recebidos por ele): passar deles
    // sempre passa do limite real, que só conta os atendimentos recebidos pela empresa.
    const conta = await totaisEmpresa();
    const disponivelAumentar = conta.comissaoCentavos;
    const disponivelReduzir = Math.min(conta.liquidoProfissionalCentavos, conta.acertadoCentavos);
    const acima = await ajustar({ valorCentavos: disponivelAumentar + 1, sentido: "aumentar" });
    assert.deepEqual([acima.status, acima.corpo.codigo], [409, "AJUSTE_NAO_PERMITIDO"], JSON.stringify(acima.corpo));
    assert.match(String(acima.corpo.mensagem), /limite da conta com João/);
    assert.equal((await ajustar({ valorCentavos: disponivelReduzir + 1, sentido: "reduzir" })).status, 409);
    assert.equal(await saldoJoao(), 0);
  });

  it("só a empresa registra: o profissional recebe 403; motivo até 100; repetir não duplica", async () => {
    const doJoao = await ajustar({ valorCentavos: 100, sentido: "reduzir" }, joao);
    assert.deepEqual([doJoao.status, doJoao.corpo.codigo], [403, "IDENTIDADE_NAO_AUTORIZADA"]);
    assert.equal((await chamar(edu, "POST", `/empresas/${empresa.b.id}/financeiro/vinculos/${ids.vinculoJoao}/ajuste-remuneracao`, { idCliente: randomUUID(), valorCentavos: 100, sentido: "aumentar" })).status, 404);
    assert.equal((await ajustar({ valorCentavos: 100, sentido: "aumentar", motivo: "x".repeat(101) })).status, 400);
    const corpo = { idCliente: randomUUID(), valorCentavos: 100, sentido: "aumentar", motivo: "x".repeat(100) };
    const [a, b] = await Promise.all([ajustar(corpo), ajustar(corpo)]);
    assert.deepEqual([a.status, b.status].sort(), [200, 201]);
    assert.equal(a.corpo.id, b.corpo.id);
    assert.equal((await ajustar({ ...corpo, valorCentavos: 200 })).corpo.codigo, "ID_CLIENTE_REUTILIZADO");
  });

  it("o banco recusa ajuste de remuneração da conta fora do limite acumulado", async () => {
    const base = { vinculoId: ids.vinculoJoao, tipo: "ajuste" as const, efeitoCentavos: 0, referencia: hoje(), motivo: "Por fora", autorLado: "empresa" as const, autorIdentidadeId: empresa.a.identidadeId };
    const { comissaoCentavos } = await totaisEmpresa();
    await recusadoPeloBanco(ctx.banco.insert(lancamentosFinanceiros).values({ ...base, idCliente: randomUUID(), ajusteRemuneracaoCentavos: comissaoCentavos + 1 }), /fora do limite da conta/);
  });
});

describe("não bloqueia e não some", () => {
  it("28–29. saldo pendente não impede agendar nem atender; período não fecha nada", async () => {
    await atendimentoConcluido("pix");
    assert.ok((await saldoJoao()) > 0);
    const seguinte = await atendimentoConcluido("pix");
    assert.ok(seguinte.snapshot.id, "com saldo pendente e sem nenhum fechamento, o próximo atendimento segue");
  });
});

describe("cancelado e não compareceu", () => {
  it("37–38. não geram comissão, snapshot nem lançamento", async () => {
    const semana = proximaSemana();
    const cancelado = agendamentoSchema.parse(await ok(lia, "POST", "/agendamentos/equipe", { idCliente: randomUUID(), empresaIdentidadeId: empresa.a.identidadeId, ofertaId: ids.corteBia, inicio: iso("10:00", semana) }));
    assert.equal((await cancelarAgendamento(dep(), ladoEmpresa(), cancelado.id, as("08:00", semana))).tipo, "ok");
    const faltou = agendamentoSchema.parse(await ok(caio, "POST", "/agendamentos/equipe", { idCliente: randomUUID(), empresaIdentidadeId: empresa.a.identidadeId, ofertaId: ids.corteBia, inicio: iso("11:00", semana) }));
    assert.equal((await encerrarAgendamento(dep(), ladoEmpresa(), faltou.id, "nao_compareceu", as("11:30", semana))).tipo, "ok");
    for (const id of [cancelado.id, faltou.id]) assert.equal((await ctx.banco.select().from(snapshotsFinanceirosAtendimento).where(eq(snapshotsFinanceirosAtendimento.agendamentoId, id))).length, 0);
  });
  it("agenda independente não ganha financeiro", async () => {
    const [agenda] = await ctx.banco.select({ id: agendas.id }).from(agendas).where(eq(agendas.identidadeId, joao.identidadeId));
    const direto = await ctx.banco.select().from(snapshotsFinanceirosAtendimento).where(sql`${snapshotsFinanceirosAtendimento.agendamentoId} in (select id from agendamentos where agenda_id = ${agenda?.id} and vinculo_id is null)`);
    assert.equal(direto.length, 0);
  });
});

describe("privacidade", () => {
  let id = "";
  before(async () => {
    const semana = tercaSoDeste();
    const marcado = agendamentoSchema.parse(await ok(lia, "POST", "/agendamentos/equipe", { idCliente: randomUUID(), empresaIdentidadeId: empresa.a.identidadeId, ofertaId: ids.corteBia, inicio: iso("10:00", semana) }));
    id = marcado.id;
    await chamar(barbeariaA, "POST", `/equipe/agendamentos/${id}/desconto`, { idCliente: randomUUID(), valorCentavos: 500 });
    await encerrarAgendamento(dep(), ladoBia(), id, "concluido", as("10:40", semana), { entrada: { formaPagamento: "credito" } });
  });
  it("30. profissional só vê o que é dele; 31. empresa só vê a sua", async () => {
    const doJoao = await demonstrativoJoao();
    assert.ok(doJoao.vinculos.every((conta) => conta.vinculoId !== ids.vinculoBia), "João não vê a Bia");
    const nomes = doJoao.vinculos.map((conta) => conta.outraParteNome);
    assert.deepEqual(new Set(nomes), new Set(["Barbearia A", "Salão B"]), "o João vê as duas empresas dele");
    const consulta = `vinculoId=${ids.vinculoBia}&${ampla()}`;
    assert.equal((await chamar(joao, "GET", `/financeiro/demonstrativo?${consulta}`)).status, 404);
    assert.equal((await chamar(joao, "GET", `/financeiro/lancamentos?${consulta}`)).corpo.itens !== undefined && listaLancamentosSchema.parse((await chamar(joao, "GET", `/financeiro/lancamentos?${consulta}`)).corpo).itens.length, 0);
    assert.equal((await chamar(joao, "POST", `/financeiro/vinculos/${ids.vinculoBia}/acertos`, { idCliente: randomUUID(), valorCentavos: 1, data: hoje(), forma: "pix" })).status, 403, "o profissional não registra, em vínculo nenhum");
    const doSalao = demonstrativoFinanceiroSchema.parse(await ok(edu, "GET", `/empresas/${empresa.b.id}/financeiro/demonstrativo?${ampla()}`));
    assert.deepEqual(doSalao.vinculos.map((conta) => conta.vinculoId), [ids.vinculoJoaoB], "o Salão não vê a conta do João na Barbearia");
    assert.equal((await chamar(edu, "GET", `/empresas/${empresa.a.id}/financeiro/demonstrativo`)).status, 404);
    assert.equal((await chamar(edu, "GET", `/empresas/${empresa.b.id}/financeiro/demonstrativo?vinculoId=${ids.vinculoBia}`)).status, 404);
    assert.equal((await chamar(edu, "POST", `/empresas/${empresa.a.id}/financeiro/vinculos/${ids.vinculoBia}/ajustes`, { idCliente: randomUUID(), valorCentavos: 1, aFavorDe: "profissional", motivo: "Tentativa" })).status, 404);
    assert.equal((await chamar(edu, "POST", `/empresas/${empresa.b.id}/financeiro/vinculos/${ids.vinculoBia}/ajustes`, { idCliente: randomUUID(), valorCentavos: 1, aFavorDe: "profissional", motivo: "Tentativa" })).status, 404);
    assert.equal((await chamar(salaoB, "GET", `/equipe/agendamentos/${id}/financeiro`)).status, 404);
    assert.equal((await chamar(joao, "GET", `/agenda/agendamentos/${id}/financeiro`)).status, 404);
    assert.equal((await chamar(beto, "GET", `/empresas/${empresa.a.id}/financeiro/lancamentos`)).status, 404);
  });
  it("32. cliente vê o próprio valor; nunca comissão, divisão ou saldo", async () => {
    const resposta = await chamar(lia, "GET", `/agendamentos/${id}`);
    assert.equal(resposta.status, 200);
    const detalhe = detalheAgendamentoSchema.parse(resposta.corpo);
    assert.equal(detalhe.agendamento.operacao?.descontoCentavos, 500);
    assert.equal(detalhe.agendamento.operacao?.cobradoCentavos, 9500);
    assert.equal(detalhe.agendamento.operacao?.formaPagamento, "credito");
    assert.equal(detalhe.agendamento.operacao?.financeiro, null);
    for (const proibido of ["comissao", "liquido", "profissionalCentavos", "recebedor", "saldo", "acerto", "limiteDesconto"]) assert.ok(!resposta.texto.toLowerCase().includes(proibido.toLowerCase()), `vazou ${proibido}`);
    assert.equal((await chamar(lia, "GET", `/agenda/agendamentos/${id}/financeiro`)).status, 404);
    assert.equal((await chamar(lia, "GET", `/equipe/agendamentos/${id}/financeiro`)).status, 404);
    const seuProprio = demonstrativoFinanceiroSchema.parse(await ok(lia, "GET", "/financeiro/demonstrativo"));
    assert.deepEqual(seuProprio.vinculos, [], "cliente não tem conta de vínculo nenhum");
  });
  it("card da conversa: valor real, coerente com o detalhe, sem nada interno", async () => {
    const lerCard = async (agendamentoId: string) => {
      const [mensagem] = await ctx.banco.select({ conversaId: mensagens.conversaId }).from(mensagens).where(eq(mensagens.agendamentoId, agendamentoId));
      const resposta = await chamar(lia, "GET", `/conversas/${mensagem?.conversaId}/mensagens`);
      assert.equal(resposta.status, 200);
      const pagina = resposta.corpo as { itens?: Array<{ agendamento?: { id: string } | null }>; mensagens?: Array<{ agendamento?: { id: string } | null }> };
      const card = (pagina.itens ?? pagina.mensagens ?? []).find((item) => item.agendamento?.id === agendamentoId)?.agendamento;
      assert.ok(card, "card na conversa");
      return { card: resumoAgendamentoNaConversaSchema.parse(card), texto: resposta.texto };
    };
    await combinar(condicoes(VINTE, { desconto: { quem: "ambos", limitePercentualBp: 2000 } }));
    const semana = tercaSoDeste();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    assert.equal((await lerCard(marcado.id)).card.cobranca, undefined, "sem desconto: só o contratado, e a chave nem vai");
    await chamar(barbeariaA, "POST", `/equipe/agendamentos/${marcado.id}/desconto`, { idCliente: randomUUID(), valorCentavos: 1000 });
    assert.deepEqual((await lerCard(marcado.id)).card.cobranca, { situacao: "a_pagar", valorCentavos: 9000, descontoCentavos: 1000 });
    await concluir(marcado.id, "10:40", semana, "pix");
    const { card, texto } = await lerCard(marcado.id);
    assert.deepEqual(card.cobranca, { situacao: "pago", valorCentavos: 9000, descontoCentavos: 1000 });
    const detalhe = detalheAgendamentoSchema.parse(await ok(lia, "GET", `/agendamentos/${marcado.id}`)).agendamento.operacao;
    assert.equal(detalhe?.cobradoCentavos, card.cobranca?.valorCentavos, "card e detalhe dizem o mesmo");
    assert.equal(detalhe?.pagamentoRegistrado, true);
    for (const proibido of ["comissao", "profissionalCentavos", "recebedor", "limiteDesconto"]) assert.ok(!texto.toLowerCase().includes(proibido.toLowerCase()), `vazou ${proibido}`);
    await combinar(condicoes(VINTE, { desconto: { quem: "ambos", limitePercentualBp: 0 } }));
    const pendente = await marcar(lia, ofertasJoao.corte, "10:00", proximaSemana());
    await chamar(barbeariaA, "POST", `/equipe/agendamentos/${pendente.id}/desconto`, { idCliente: randomUUID(), valorCentavos: 100 });
    assert.equal((await lerCard(pendente.id)).card.cobranca, undefined, "desconto só pedido não aparece");
    assert.equal((await chamar(lia, "POST", `/agendamentos/${pendente.id}/cancelar`)).status, 200);
    assert.equal((await lerCard(pendente.id)).card.cobranca, undefined, "cancelado não tem valor a pagar");
  });
  it("o pedido de desconto pendente não chega ao cliente", async () => {
    await combinar(condicoes(VINTE, { desconto: { quem: "ambos", limitePercentualBp: 0 } }));
    const semana = proximaSemana();
    const marcado = await marcar(caio, ofertasJoao.corte, "10:00", semana);
    await chamar(barbeariaA, "POST", `/equipe/agendamentos/${marcado.id}/desconto`, { idCliente: randomUUID(), valorCentavos: 100 });
    const visto = detalheAgendamentoSchema.parse(await ok(caio, "GET", `/agendamentos/${marcado.id}`));
    assert.equal(visto.agendamento.operacao?.descontoCentavos, 0);
    assert.equal(visto.agendamento.operacao?.financeiro, null);
    const [avisoCliente] = await ctx.banco.select().from(notificacoes).where(eq(notificacoes.identidadeId, caio.identidadeId));
    assert.ok(!avisoCliente || avisoCliente.tipo !== "agendamento_resposta_pedida");
  });
});

describe("demonstrativo e PDF", () => {
  it("33. os totais fecham com os lançamentos e o período filtra", async () => {
    const semana = tercaSoDeste();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    await chamar(barbeariaA, "POST", `/equipe/agendamentos/${marcado.id}/desconto`, { idCliente: randomUUID(), valorCentavos: 1000 });
    // A condição foi aberta sem limite no teste anterior; aceita aqui para o valor entrar.
    const lido = detalheAgendamentoSchema.parse(await ok(barbeariaA, "GET", `/equipe/agendamentos/${marcado.id}`));
    await chamar(joao, "POST", `/agenda/agendamentos/${marcado.id}/desconto/${lido.agendamento.operacao?.financeiro?.desconto?.id}/aceitar`);
    await concluir(marcado.id, "10:40", semana, "pix");
    tercaSoDeste();
    const dia = terca(semana);
    const consulta = `de=${dia}&ate=${dia}&vinculoId=${ids.vinculoBia}`;
    assert.equal(contaDo(demonstrativoFinanceiroSchema.parse(await ok(dora, "GET", `/empresas/${empresa.a.id}/financeiro/demonstrativo?${consulta}`)), ids.vinculoBia).atendimentos, 0, "outro vínculo");
    const doDia = demonstrativoFinanceiroSchema.parse(await ok(joao, "GET", `/financeiro/demonstrativo?de=${dia}&ate=${dia}&vinculoId=${ids.vinculoJoao}`));
    assert.equal(doDia.totais.atendimentos, 1);
    assert.deepEqual([doDia.totais.brutoCentavos, doDia.totais.descontosCentavos, doDia.totais.comissaoCentavos, doDia.totais.liquidoProfissionalCentavos], [10000, 1000, 1800, 7200]);
    assert.equal(doDia.totais.aReceberCentavos, 7200);
    assert.equal(doDia.totais.recebidoEmpresaCentavos, 9000);
    const itens = listaLancamentosSchema.parse(await ok(joao, "GET", `/financeiro/lancamentos?de=${dia}&ate=${dia}&vinculoId=${ids.vinculoJoao}&tipo=atendimento`)).itens;
    assert.equal(itens.length, 1, "tocar no total mostra o que o formou");
    assert.equal(itens[0]?.atendimento?.clienteNome, "Lia");
    assert.equal(itens[0]?.atendimento?.itens[0]?.nome, "Corte");
  });
  it("período inválido é recusado", async () => {
    assert.equal((await chamar(joao, "GET", "/financeiro/demonstrativo?de=2026-02-01&ate=2026-01-01")).status, 400);
    assert.equal((await chamar(joao, "GET", "/financeiro/demonstrativo?de=2020-01-01&ate=2026-01-01")).status, 400);
  });
  it("34. o PDF traz exatamente os números do demonstrativo", async () => {
    const consulta = `${ampla()}&vinculoId=${ids.vinculoJoao}`;
    const tela = await demonstrativoJoao(consulta);
    const resposta = await ctx.api(joao, "GET", `/financeiro/demonstrativo.pdf?${consulta}`);
    assert.equal(resposta.statusCode, 200);
    assert.equal(resposta.headers["content-type"], "application/pdf");
    const texto = resposta.rawPayload.toString("latin1");
    assert.ok(texto.startsWith("%PDF-1.4"));
    assert.ok(texto.trimEnd().endsWith("%%EOF"));
    const valores = [tela.totais.brutoCentavos, tela.totais.comissaoCentavos, tela.totais.liquidoProfissionalCentavos, tela.totais.acertadoCentavos, tela.totais.aReceberCentavos, tela.totais.saldoTotal.aReceberCentavos];
    if (tela.totais.descontosCentavos > 0) valores.push(tela.totais.descontosCentavos);
    for (const valor of valores.filter((centavos) => centavos > 0)) {
      assert.ok(texto.includes(formatarCentavos(valor)), `${formatarCentavos(valor)} no PDF`);
    }
    assert.ok(texto.includes("(Atendimentos conclu\xeddos)") && texto.includes(`(${tela.totais.atendimentos}) Tj`));
    assert.ok(texto.includes("SALDO EM ABERTO HOJE"));
    assert.ok(texto.includes("Lia"), "com os lançamentos");
    assert.ok(!texto.includes("Bia:"), "sem nada de outro vínculo");
  });
  it("o PDF é protegido como o demonstrativo", async () => {
    assert.equal((await chamar(edu, "GET", `/empresas/${empresa.a.id}/financeiro/demonstrativo.pdf`)).status, 404);
    assert.equal((await chamar(joao, "GET", `/financeiro/demonstrativo.pdf?vinculoId=${ids.vinculoBia}`)).status, 404);
    assert.equal((await chamar(null, "GET", "/financeiro/demonstrativo.pdf")).status, 401);
  });
  it("link curto para o app: abre sem sessão, expira, e só com token válido", async () => {
    const link = linkDemonstrativoSchema.parse(await ok(joao, "POST", "/financeiro/demonstrativo/link", {}));
    const aberto = await ctx.api(null as unknown as Pessoa, "GET", link.caminho);
    assert.equal(aberto.statusCode, 200);
    assert.ok(aberto.rawPayload.toString("latin1").startsWith("%PDF"));
    assert.equal((await chamar(null, "GET", `/publico/demonstrativos/${"x".repeat(43)}`)).status, 404);
    const { pdfPeloLink } = await import("../src/features/financeiro/casos-de-uso/conta-do-vinculo.js");
    const token = link.caminho.split("/").at(-1) ?? "";
    assert.equal((await pdfPeloLink(ctx.banco, token, new Date(Date.now() + 3 * 60_000))).tipo, "nao-encontrado", "expira");
    assert.equal((await chamar(lia, "POST", `/empresas/${empresa.a.id}/financeiro/demonstrativo/link`, {})).status, 404);
  });
});

describe("concorrência e idempotência", () => {
  it("35. conclusão simultânea gera UMA comissão", async () => {
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    const resultados = await Promise.all([
      encerrarAgendamento(dep(), ladoEmpresa(), marcado.id, "concluido", as("10:40", semana), { entrada: { formaPagamento: "pix" } }),
      encerrarAgendamento(dep(), ladoJoao(), marcado.id, "concluido", as("10:40", semana), { entrada: { formaPagamento: "pix" } }),
      encerrarAgendamento(dep(), ladoEmpresa(), marcado.id, "concluido", as("10:41", semana), { entrada: { formaPagamento: "pix" } }),
    ]);
    assert.ok(resultados.every((resultado) => resultado.tipo === "ok"), JSON.stringify(resultados.map((resultado) => resultado.tipo)));
    const snapshots = await ctx.banco.select().from(snapshotsFinanceirosAtendimento).where(eq(snapshotsFinanceirosAtendimento.agendamentoId, marcado.id));
    assert.equal(snapshots.length, 1);
    assert.equal((await ctx.banco.select().from(lancamentosFinanceiros).where(eq(lancamentosFinanceiros.snapshotId, snapshots[0]?.id ?? ""))).length, 1);
  });
  it("36. repetir a conclusão não duplica nem muda a forma registrada", async () => {
    const { id, snapshot } = await atendimentoConcluido("pix");
    const semana = semanaLivre;
    await concluir(id, "12:00", semana, "dinheiro");
    const relido = await ctx.banco.select().from(snapshotsFinanceirosAtendimento).where(eq(snapshotsFinanceirosAtendimento.agendamentoId, id));
    assert.equal(relido.length, 1);
    assert.equal(relido[0]?.formaPagamento, "pix");
    assert.equal(relido[0]?.id, snapshot.id);
  });
  it("retry de acerto com o mesmo id não duplica; com outro conteúdo é recusado", async () => {
    await atendimentoConcluido("pix");
    const antes = await saldoJoao();
    const corpo = { idCliente: randomUUID(), valorCentavos: 100, data: hoje(), forma: "pix" };
    const [a, b] = await Promise.all([acertar("empresa", corpo), acertar("empresa", corpo)]);
    assert.deepEqual([a.status, b.status].sort(), [200, 201]);
    assert.equal(a.corpo.id, b.corpo.id);
    assert.equal(await saldoJoao(), antes - 100);
    assert.equal((await acertar("empresa", { ...corpo, valorCentavos: 200 })).corpo.codigo, "ID_CLIENTE_REUTILIZADO");
  });
  it("dois acertos diferentes que juntos passam do saldo: só um entra", async () => {
    const saldo = await saldoJoao();
    assert.ok(saldo > 0);
    const [a, b] = await Promise.all([
      acertar("empresa", { idCliente: randomUUID(), valorCentavos: saldo, data: hoje(), forma: "pix" }),
      acertar("empresa", { idCliente: randomUUID(), valorCentavos: saldo, data: hoje(), forma: "pix" }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [201, 409]);
    assert.equal(await saldoJoao(), 0);
  });
  it("aceite de nova condição e conclusão simultâneos usam UMA versão inteira", async () => {
    await ok(dora, "GET", `/empresas/${empresa.a.id}/financeiro/demonstrativo`);
    const semana = proximaSemana();
    const marcado = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    const proposta = detalheVinculoSchema.parse(await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${ids.vinculoJoao}/propostas`, { emRespostaA: null, modelo: "empresa", servicos: SERVICOS_JOAO(), periodos: TERCA, financeiro: condicoes({ tipo: "percentual", percentualBp: 4000 }) }));
    await Promise.all([chamar(joao, "POST", `/vinculos/${ids.vinculoJoao}/aceitar`, { propostaId: proposta.vinculo.pendente?.id }), concluir(marcado.id, "10:40", semana, "pix")]);
    const { snapshot } = financeiroDoAgendamentoSchema.parse(await ok(barbeariaA, "GET", `/equipe/agendamentos/${marcado.id}/financeiro`));
    assert.ok([snapshot?.comissaoCentavos].some((valor) => valor === 2000 || valor === 4000), `comissão ${snapshot?.comissaoCentavos}`);
    await combinar(condicoes(VINTE));
  });
  it("caso de uso direto: lado errado não registra", async () => {
    const contexto: ContextoFinanceiro = { lado: "empresa", usuarioId: "x", identidadeId: empresa.b.identidadeId, empresaId: empresa.b.id };
    const resultado = await registrarAcerto(dep(), contexto, ids.vinculoJoao, { idCliente: randomUUID(), valorCentavos: 1, data: hoje(), forma: "pix" });
    assert.equal(resultado.tipo, "nao-encontrado");
  });
});

describe("nova regra: no atendimento pela empresa, a EMPRESA recebe; pagamento registrado sem confirmação (2026-11-29)", () => {
  const propor = (financeiro?: Record<string, unknown>) =>
    chamar(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${ids.vinculoJoao}/propostas`, { emRespostaA: null, modelo: "empresa", servicos: SERVICOS_JOAO(), periodos: TERCA, ...(financeiro ? { financeiro } : {}) });

  it("o SERVIDOR recusa proposta nova com o profissional recebendo do cliente (não é só a tela)", async () => {
    const resposta = await propor(condicoes(VINTE, { recebedor: "profissional" }));
    assert.equal(resposta.status, 400);
    assert.equal(resposta.corpo.codigo, "PROPOSTA_INVALIDA");
    assert.match(String(resposta.corpo.mensagem), /quem recebe do cliente é a empresa/i);
  });

  it("sem dizer quem recebe (apps novos não perguntam), vale a empresa", async () => {
    const { recebedor: _semRecebedor, ...semRecebedor } = condicoes(VINTE);
    const proposta = detalheVinculoSchema.parse((await propor(semRecebedor)).corpo);
    assert.equal(proposta.vinculo.pendente?.financeiro?.recebedor, "empresa");
    const aceito = detalheVinculoSchema.parse(await ok(joao, "POST", `/vinculos/${ids.vinculoJoao}/aceitar`, { propostaId: proposta.vinculo.pendente?.id }));
    assert.equal(aceito.vinculo.vigente?.financeiro?.recebedor, "empresa");
  });

  it("condição ANTIGA já aceita: continua valendo e é herdada intacta numa proposta só de horários (nada é convertido)", async () => {
    await combinar(condicoes(VINTE, { recebedor: "profissional" }));
    const proposta = detalheVinculoSchema.parse((await propor()).corpo);
    const aceito = detalheVinculoSchema.parse(await ok(joao, "POST", `/vinculos/${ids.vinculoJoao}/aceitar`, { propostaId: proposta.vinculo.pendente?.id }));
    assert.equal(aceito.vinculo.vigente?.financeiro?.recebedor, "profissional", "só horários não muda quem recebe");
    await combinar(condicoes(VINTE));
  });

  it("40%: R$ 40,00 → empresa R$ 16,00, profissional R$ 24,00; pagamento parcial R$ 10,00, restante R$ 14,00, depois zero", async () => {
    // Zera o que havia antes, para conferir só este atendimento.
    const antes = await saldoJoao();
    if (antes > 0) await acertar("empresa", { idCliente: randomUUID(), valorCentavos: antes, data: hoje(), forma: "pix" });
    const servicosQuarenta = SERVICOS_JOAO().map((servico) => (servico.servicoId === ids.corte ? { ...servico, precoCentavos: 4000 } : servico));
    const proposta = detalheVinculoSchema.parse(
      await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${ids.vinculoJoao}/propostas`, { emRespostaA: null, modelo: "empresa", servicos: servicosQuarenta, periodos: TERCA, financeiro: condicoes({ tipo: "percentual", percentualBp: 4000 }) }),
    );
    const aceito = detalheVinculoSchema.parse(await ok(joao, "POST", `/vinculos/${ids.vinculoJoao}/aceitar`, { propostaId: proposta.vinculo.pendente?.id }));
    ofertasJoao = { ...ofertasJoao, corte: aceito.vinculo.vigente?.servicos.find((servico) => servico.servicoId === ids.corte)?.id ?? "" };
    const { snapshot } = await atendimentoConcluido("debito");
    assert.deepEqual([snapshot.cobradoCentavos, snapshot.comissaoCentavos, snapshot.profissionalCentavos, snapshot.recebedor], [4000, 1600, 2400, "empresa"]);
    assert.equal(await saldoJoao(), 2400);

    // Acima do saldo: recusado no servidor.
    assert.equal((await acertar("empresa", { idCliente: randomUUID(), valorCentavos: 2401, data: hoje(), forma: "pix" })).corpo.codigo, "ACERTO_MAIOR_QUE_O_SALDO");
    // Parcial, com duplo clique (mesmo idCliente): um registro só.
    const parcial = { idCliente: randomUUID(), valorCentavos: 1000, data: hoje(), forma: "pix" };
    const [a, b] = await Promise.all([acertar("empresa", parcial), acertar("empresa", parcial)]);
    assert.equal(a.corpo.id, b.corpo.id);
    assert.equal(await saldoJoao(), 1400, "saldo restante R$ 14,00, sem o profissional confirmar nada");
    // O profissional é avisado, com valor e forma, e NÃO precisa confirmar.
    const [aviso] = await ctx.banco.select().from(notificacoes).where(eq(notificacoes.chave, `lancamento:${String(a.corpo.id)}`));
    assert.equal(aviso?.identidadeId, joao.identidadeId);
    const texto = textoNotificacaoVinculo("vinculo_financeiro", dadosNotificacaoVinculoSchema.parse(aviso?.dados));
    assert.match(texto.texto, /registrou um pagamento de R\$ 10,00 para você via Pix\.$/);
    // O pagamento aparece UMA vez para cada lado (o mesmo lançamento, duas perspectivas).
    const doJoao = (await lancamentosJoao(`${ampla()}&tipo=acerto`)).filter((item: LancamentoFinanceiro) => item.id === a.corpo.id);
    assert.equal(doJoao.length, 1);
    assert.deepEqual([doJoao[0]?.pagador, doJoao[0]?.efeitoParaMimCentavos], ["empresa", -1000]);
    // O restante quita.
    assert.equal((await acertar("empresa", { idCliente: randomUUID(), valorCentavos: 1400, data: hoje(), forma: "dinheiro" })).status, 201);
    assert.equal(await saldoJoao(), 0);
    await combinar(condicoes(VINTE));
  });
});

describe("encerramento", () => {
  it("27. vínculo encerrado continua com saldo, demonstrativo e acertos", async () => {
    const semana = proximaSemana();
    const marcadoAntes = await marcar(lia, ofertasJoao.corte, "10:00", semana);
    const saldo = await saldoJoao();
    await ok(joao, "POST", `/vinculos/${ids.vinculoJoao}/encerrar`, { motivo: "Mudei de cidade" });
    assert.equal((await demonstrativoJoao()).vinculos.find((item) => item.vinculoId === ids.vinculoJoao)?.status, "encerrado");
    assert.equal(await saldoJoao(), saldo, "encerrar não apaga nada");
    // O atendimento futuro não é cancelado pelo encerramento: concluído depois, usa a última condição que valeu.
    await concluir(marcadoAntes.id, "10:40", semana, "pix");
    assert.equal(await saldoJoao(), saldo + 8000);
    const resposta = await acertar("empresa", { idCliente: randomUUID(), valorCentavos: saldo + 8000, data: hoje(), forma: "transferencia" });
    assert.equal(resposta.status, 201, "o acerto continua possível");
    assert.equal(await saldoJoao(), 0);
    const lancamentos = await lancamentosJoao();
    assert.ok(lancamentos.length > 5, "o histórico inteiro continua");
  });
  it("com o ÚLTIMO vínculo encerrado e conta entre as partes, a área continua aparecendo", async () => {
    await ok(joao, "POST", `/vinculos/${ids.vinculoJoaoB}/encerrar`, {});
    const contexto = await ok<{ capacidades: Array<{ tipo: string }> }>(joao, "GET", "/conta/contexto");
    assert.ok(contexto.capacidades.some((capacidade) => capacidade.tipo === "vinculo_profissional"));
  });
});
