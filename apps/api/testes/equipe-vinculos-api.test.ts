import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { agendamentos, agendas, mensagens, propostasVinculo, servicosPropostaVinculo, vinculosProfissionais } from "@jaa/banco/schema";
import {
  agendaEquipeSchema,
  agendamentoSchema,
  dataLocalDoInstante,
  detalheAgendamentoSchema,
  detalheVinculoSchema,
  disponibilidadeServicoSchema,
  equipePublicaSchema,
  listaVinculosSchema,
  paginaNotificacoesSchema,
  respostaAgendaDaIdentidadeSchema,
  somarDias,
  type DetalheVinculo,
} from "@jaa/contratos";
import { eq, inArray, sql } from "drizzle-orm";
import { apagarVinculosDasEmpresas } from "./apoio/equipe.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * VÍNCULO PROFISSIONAL ↔ EMPRESA + AGENDA INTEGRADA, pela API de verdade.
 *
 * João é profissional INDEPENDENTE (agenda própria com "Barba", terças 08:00–18:00). A BARBEARIA A (de Dora)
 * e o SALÃO B (de Edu) o convidam; ele negocia com cada uma. Lia e Caio são clientes; Beto é estranho a tudo.
 * O que se prova: negociação bilateral com versões, uma disponibilidade FÍSICA só (empresas e atendimento
 * próprio disputam o mesmo horário — inclusive ao mesmo tempo), privacidade entre empresas, os dois caminhos
 * do cliente, a recepção marcando, administração por lado e o encerramento sem apagar nada.
 */

const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 7 }, (_, i) => `+553198720400${i}`), prefixoIp: "198.18.204." });
let joao: Pessoa;
let dora: Pessoa;
let edu: Pessoa;
let lia: Pessoa;
let caio: Pessoa;
let beto: Pessoa;
let semEquipe: Pessoa;
let barbeariaA: Pessoa;
let salaoB: Pessoa;
const empresa = { a: { id: "", identidadeId: "" }, b: { id: "", identidadeId: "" }, c: { id: "", identidadeId: "" } };
const ids = { barba: "", corte: "", escova: "", vinculoA: "", vinculoB: "", v1: "", v2: "", v3: "", ofertaCorteA: "", ofertaBarbaB: "", independente: "", viaA: "", viaB: "" };

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(semanas = 0): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return somarDias(data, semanas * 7);
  }
}
const as = (hora: string, data = proximaTerca()) => new Date(`${data}T${hora}:00-03:00`).toISOString();

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as Record<string, unknown> };
}

async function ok<T>(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown, schema?: { parse: (v: unknown) => T }): Promise<T> {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.ok([200, 201].includes(resposta.status), `${metodo} ${caminho}: ${resposta.status} ${JSON.stringify(resposta.corpo)}`);
  return (schema ? schema.parse(resposta.corpo) : resposta.corpo) as T;
}

const vinculo = (corpo: unknown) => detalheVinculoSchema.parse(corpo);

async function criarEmpresaComEquipe(dono: Pessoa, nome: string, nomeUsuario: string, equipe = true) {
  const criada = await chamar(dono, "POST", "/empresas", { nome, nomeUsuario, slug: nomeUsuario.replaceAll("_", "-") });
  assert.equal(criada.status, 201, JSON.stringify(criada.corpo));
  const id = String(criada.corpo.id);
  // `equipe` traz `agenda` junto (dependência).
  if (equipe) assert.equal((await chamar(dono, "PUT", `/empresas/${id}/capacidades/equipe`, { ativa: true })).status, 200);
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

const TERCA = [{ diaSemana: 2, inicio: "09:00", fim: "17:00" }];
const marcarNaEmpresa = (cliente: Pessoa, empresaIdentidadeId: string, ofertaId: string, inicio: string) =>
  chamar(cliente, "POST", "/agendamentos/equipe", { idCliente: randomUUID(), empresaIdentidadeId, ofertaId, inicio });

before(async () => {
  await ctx.iniciar();
  [joao, dora, edu, lia, caio, beto, semEquipe] = await Promise.all([
    ctx.criarPessoa(0, "eq_joao", "João"),
    ctx.criarPessoa(1, "eq_dora", "Dora"),
    ctx.criarPessoa(2, "eq_edu", "Edu"),
    ctx.criarPessoa(3, "eq_lia", "Lia"),
    ctx.criarPessoa(4, "eq_caio", "Caio"),
    ctx.criarPessoa(5, "eq_beto", "Beto"),
    ctx.criarPessoa(6, "eq_sem", "Sem Equipe"),
  ]);
  empresa.a = await criarEmpresaComEquipe(dora, "Barbearia A", "eq_barbearia_a");
  empresa.b = await criarEmpresaComEquipe(edu, "Salão B", "eq_salao_b");
  empresa.c = await criarEmpresaComEquipe(semEquipe, "Loja C", "eq_loja_c", false);
  barbeariaA = como(dora, empresa.a.identidadeId);
  salaoB = como(edu, empresa.b.identidadeId);
  ids.barba = await servicoNaAgenda(joao, "Barbearia", "Barba", 30, 3000, true);
  ids.corte = await servicoNaAgenda(barbeariaA, "Cortes", "Corte masculino", 30, 4000);
  ids.escova = await servicoNaAgenda(salaoB, "Cabelo", "Escova", 45, 6000);
});

after(async () => {
  await apagarVinculosDasEmpresas(ctx.banco, [empresa.a.id, empresa.b.id, empresa.c.id].filter(Boolean));
  const todas = [joao, dora, edu, lia, caio, beto, semEquipe].filter(Boolean).map((pessoa) => pessoa.identidadeId).concat([empresa.a.identidadeId, empresa.b.identidadeId, empresa.c.identidadeId].filter(Boolean));
  const agendasDeTodos = (await ctx.banco.select({ id: agendas.id }).from(agendas).where(inArray(agendas.identidadeId, todas))).map((linha) => linha.id);
  if (agendasDeTodos.length > 0) {
    const daAgenda = ctx.banco.select({ id: agendamentos.id }).from(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
    await ctx.banco.delete(mensagens).where(inArray(mensagens.agendamentoId, daAgenda));
    await ctx.banco.delete(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
  }
  await ctx.banco.delete(agendas).where(inArray(agendas.identidadeId, todas));
  await ctx.encerrar();
});

describe("profissional independente (legado) e convite", () => {
  it("1. o independente continua igual: Lia marca a Barba com João às 10:00", async () => {
    const marcado = agendamentoSchema.parse(await ok(lia, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: joao.identidadeId, servicoId: ids.barba, inicio: as("10:00") }));
    ids.independente = marcado.id;
    assert.equal(marcado.empresa, null);
  });

  it("2 + 3. a empresa convida pela @usuario; convite NÃO ativa nada", async () => {
    const detalhe = vinculo(
      await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos`, {
        nomeUsuario: "@eq_joao",
        modelo: "empresa",
        servicos: [{ servicoId: ids.corte, precoCentavos: 4500, duracaoMinutos: 40 }],
        periodos: TERCA,
        mensagem: "Venha atender com a gente.",
      }),
    );
    ids.vinculoA = detalhe.vinculo.id;
    ids.v1 = detalhe.vinculo.pendente?.id ?? "";
    assert.equal(detalhe.vinculo.status, "em_negociacao");
    assert.equal(detalhe.vinculo.vigente, null);
    assert.equal(detalhe.vinculo.pendente?.versao, 1);
    assert.deepEqual(detalhe.vinculo.acoes, ["propor", "retirar", "encerrar"]);
    assert.equal((await chamar(lia, "GET", `/publico/empresas/${empresa.a.identidadeId}/equipe`)).status, 404, "sem vínculo ativo, ninguém agenda pela equipe");
    const doJoao = listaVinculosSchema.parse(await ok(joao, "GET", "/vinculos"));
    assert.deepEqual(doJoao.itens.map((item) => [item.id, item.lado, item.acoes]), [[ids.vinculoA, "profissional", ["propor", "aceitar", "recusar", "encerrar"]]]);
  });

  it("um vínculo em aberto por par; convite de pessoa inexistente; empresa sem `equipe` e estranhos = 404", async () => {
    const repetido = await chamar(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos`, { nomeUsuario: "eq_joao", modelo: "empresa", servicos: [{ servicoId: ids.corte, precoCentavos: 4500, duracaoMinutos: 40 }], periodos: [] });
    assert.deepEqual([repetido.status, repetido.corpo.codigo], [409, "VINCULO_JA_EXISTE"]);
    assert.equal((await chamar(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos`, { nomeUsuario: "eq_ninguem", modelo: "empresa", servicos: [{ servicoId: ids.corte, precoCentavos: 4500, duracaoMinutos: 40 }], periodos: [] })).status, 404);
    for (const caminho of ["/equipe/vinculos", "/equipe/agenda?de=2030-01-01&dias=1", "/equipe/servicos"]) {
      assert.equal((await chamar(semEquipe, "GET", `/empresas/${empresa.c.id}${caminho}`)).status, 404, `sem equipe: ${caminho}`);
      assert.equal((await chamar(beto, "GET", `/empresas/${empresa.a.id}${caminho}`)).status, 404, `estranho: ${caminho}`);
      assert.equal((await chamar(joao, "GET", `/empresas/${empresa.a.id}${caminho}`)).status, 404, `profissional não administra a empresa: ${caminho}`);
    }
    assert.equal((await chamar(beto, "GET", `/vinculos/${ids.vinculoA}`)).status, 404);
    assert.equal((await chamar(edu, "GET", `/empresas/${empresa.b.id}/equipe/vinculos/${ids.vinculoA}`)).status, 404, "a outra empresa não vê o vínculo");
  });

  it("serviço numa proposta não é excluído (nem com a atividade): 409 com o código de sempre, nunca 500", async () => {
    const agenda = respostaAgendaDaIdentidadeSchema.parse((await chamar(barbeariaA, "GET", "/agenda")).corpo).agenda;
    const cortes = agenda?.atividades.find((atividade) => atividade.servicosOferecidos.some((servico) => servico.id === ids.corte));
    assert.ok(cortes);
    const excluir = await chamar(barbeariaA, "DELETE", `/agenda/atividades/${cortes.id}/servicos/${ids.corte}`);
    assert.deepEqual([excluir.status, excluir.corpo.codigo], [409, "SERVICO_COM_AGENDAMENTOS"]);
    assert.match(String(excluir.corpo.mensagem), /proposta de profissional/);
    const remover = await chamar(barbeariaA, "DELETE", `/agenda/atividades/${cortes.id}`);
    assert.deepEqual([remover.status, remover.corpo.codigo], [409, "ATIVIDADE_COM_AGENDAMENTOS"]);
    const depois = respostaAgendaDaIdentidadeSchema.parse((await chamar(barbeariaA, "GET", "/agenda")).corpo).agenda;
    assert.ok(depois?.atividades.find((atividade) => atividade.id === cortes.id)?.servicosOferecidos.some((servico) => servico.id === ids.corte), "nada foi apagado");
  });
});

describe("negociação versionada (proposta, contraproposta, aceite)", () => {
  it("modelo: o profissional não propõe no modelo da empresa; serviço do profissional não entra no modelo da empresa", async () => {
    const noModeloDaEmpresa = await chamar(joao, "POST", `/vinculos/${ids.vinculoA}/propostas`, { emRespostaA: ids.v1, modelo: "empresa", servicos: [{ servicoId: ids.corte, precoCentavos: 5000, duracaoMinutos: 40 }], periodos: TERCA });
    assert.deepEqual([noModeloDaEmpresa.status, noModeloDaEmpresa.corpo.codigo], [400, "PROPOSTA_INVALIDA"]);
    const servicoDoProfissional = await chamar(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${ids.vinculoA}/propostas`, { emRespostaA: ids.v1, modelo: "empresa", servicos: [{ servicoId: ids.barba, precoCentavos: 3000, duracaoMinutos: 30 }], periodos: TERCA });
    assert.deepEqual([servicoDoProfissional.status, servicoDoProfissional.corpo.codigo], [400, "PROPOSTA_INVALIDA"]);
    const servicoDeOutraEmpresa = await chamar(joao, "POST", `/vinculos/${ids.vinculoA}/propostas`, { emRespostaA: ids.v1, modelo: "negociado", servicos: [{ servicoId: ids.escova, precoCentavos: 3000, duracaoMinutos: 30 }], periodos: TERCA });
    assert.deepEqual([servicoDeOutraEmpresa.status, servicoDeOutraEmpresa.corpo.codigo], [400, "PROPOSTA_INVALIDA"]);
    const manipulada = await chamar(joao, "POST", `/vinculos/${ids.vinculoA}/propostas`, { emRespostaA: ids.v1, modelo: "negociado", servicos: [{ servicoId: ids.corte, precoCentavos: 5000, duracaoMinutos: 40 }], periodos: TERCA, status: "aceita", vinculoId: randomUUID() });
    assert.equal(manipulada.status, 400, "campo fora do contrato é recusado");
  });

  it("contraproposta = nova versão; a anterior fica `substituida` (nada é sobrescrito)", async () => {
    const detalhe = vinculo(
      await ok(joao, "POST", `/vinculos/${ids.vinculoA}/propostas`, {
        emRespostaA: ids.v1,
        modelo: "negociado",
        servicos: [
          { servicoId: ids.corte, precoCentavos: 5000, duracaoMinutos: 40 },
          { servicoId: ids.barba, precoCentavos: 3500, duracaoMinutos: 30 },
        ],
        periodos: TERCA,
      }),
    );
    ids.v2 = detalhe.vinculo.pendente?.id ?? "";
    assert.equal(detalhe.vinculo.status, "em_negociacao");
    assert.deepEqual(
      detalhe.propostas.map((proposta) => [proposta.versao, proposta.autor, proposta.status]),
      [
        [2, "profissional", "pendente"],
        [1, "empresa", "substituida"],
      ],
    );
    // A v1 continua EXATAMENTE como foi proposta.
    assert.deepEqual(detalhe.propostas[1]?.servicos.map((servico) => [servico.nome, servico.precoCentavos, servico.duracaoMinutos]), [["Corte masculino", 4500, 40]]);
  });

  it("concorrência: responder/propor sobre a versão velha é recusado; ninguém aceita a própria proposta", async () => {
    const velha = await chamar(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${ids.vinculoA}/aceitar`, { propostaId: ids.v1 });
    assert.deepEqual([velha.status, velha.corpo.codigo], [409, "PROPOSTA_DESATUALIZADA"]);
    const contraVelha = await chamar(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${ids.vinculoA}/propostas`, { emRespostaA: ids.v1, modelo: "empresa", servicos: [{ servicoId: ids.corte, precoCentavos: 4500, duracaoMinutos: 40 }], periodos: TERCA });
    assert.deepEqual([contraVelha.status, contraVelha.corpo.codigo], [409, "PROPOSTA_DESATUALIZADA"]);
    const propria = await chamar(joao, "POST", `/vinculos/${ids.vinculoA}/aceitar`, { propostaId: ids.v2 });
    assert.deepEqual([propria.status, propria.corpo.codigo], [409, "ACAO_DE_VINCULO_INVALIDA"]);
  });

  it("aceite bilateral ativa o vínculo com a versão aceita como VIGENTE", async () => {
    const detalhe = vinculo(await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${ids.vinculoA}/aceitar`, { propostaId: ids.v2 }));
    assert.equal(detalhe.vinculo.status, "ativo");
    assert.equal(detalhe.vinculo.vigente?.id, ids.v2);
    assert.equal(detalhe.vinculo.pendente, null);
    assert.ok(detalhe.vinculo.ativadoEm);
    ids.ofertaCorteA = detalhe.vinculo.vigente?.servicos.find((servico) => servico.nome === "Corte masculino")?.id ?? "";
    assert.deepEqual(detalhe.vinculo.vigente?.periodos, TERCA);
  });

  it("nova condição num vínculo ativo: a vigente vale até o aceite; recusar mantém a vigente", async () => {
    let detalhe = vinculo(
      await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${ids.vinculoA}/propostas`, {
        emRespostaA: null,
        modelo: "negociado",
        servicos: [{ servicoId: ids.corte, precoCentavos: 5500, duracaoMinutos: 40 }],
        periodos: TERCA,
      }),
    );
    ids.v3 = detalhe.vinculo.pendente?.id ?? "";
    assert.deepEqual([detalhe.vinculo.status, detalhe.vinculo.vigente?.id], ["ativo", ids.v2]);
    const publica = equipePublicaSchema.parse(await ok(lia, "GET", `/publico/empresas/${empresa.a.identidadeId}/equipe`));
    assert.deepEqual(
      publica.profissionais[0]?.ofertas.map((oferta) => [oferta.nome, oferta.precoCentavos]),
      [
        ["Barba", 3500],
        ["Corte masculino", 5000],
      ],
      "o cliente vê as condições VIGENTES, nunca as pendentes",
    );
    detalhe = vinculo(await ok(joao, "POST", `/vinculos/${ids.vinculoA}/recusar`, { propostaId: ids.v3 }));
    assert.deepEqual([detalhe.vinculo.status, detalhe.vinculo.vigente?.id, detalhe.vinculo.pendente], ["ativo", ids.v2, null]);
    assert.deepEqual(
      detalhe.propostas.map((proposta) => [proposta.versao, proposta.status]),
      [
        [3, "recusada"],
        [2, "aceita"],
        [1, "substituida"],
      ],
    );
  });

  it("aviso de vínculo: só para quem pede `incluir=vinculos` (o app 0.7.0 não recebe)", async () => {
    const novos = paginaNotificacoesSchema.parse(await ok(joao, "GET", "/notificacoes?incluir=vinculos"));
    assert.ok(novos.itens.some((item) => item.tipo === "vinculo_proposta" && item.vinculo?.id === ids.vinculoA && item.titulo === "Convite para a equipe"));
    const antigos = paginaNotificacoesSchema.parse(await ok(joao, "GET", "/notificacoes"));
    assert.equal(antigos.itens.filter((item) => item.tipo.startsWith("vinculo_")).length, 0);
    assert.ok(paginaNotificacoesSchema.parse(await ok(dora, "GET", "/notificacoes?incluir=vinculos")).itens.length === 0, "Dora (pessoa) não recebe: o aviso é da EMPRESA");
    const daEmpresa = paginaNotificacoesSchema.parse(await ok(barbeariaA, "GET", "/notificacoes?incluir=vinculos"));
    assert.ok(daEmpresa.itens.some((item) => item.tipo === "vinculo_recusado"));
  });

  it("segunda empresa: o Salão B não propõe no modelo do profissional; com o negociado, João aceita", async () => {
    const noModeloDoProfissional = await chamar(edu, "POST", `/empresas/${empresa.b.id}/equipe/vinculos`, { nomeUsuario: "eq_joao", modelo: "profissional", servicos: [{ servicoId: ids.barba, precoCentavos: 3000, duracaoMinutos: 30 }], periodos: TERCA });
    assert.deepEqual([noModeloDoProfissional.status, noModeloDoProfissional.corpo.codigo], [400, "PROPOSTA_INVALIDA"]);
    const convite = vinculo(
      await ok(edu, "POST", `/empresas/${empresa.b.id}/equipe/vinculos`, {
        nomeUsuario: "eq_joao",
        modelo: "negociado",
        servicos: [
          { servicoId: ids.barba, precoCentavos: 3200, duracaoMinutos: 30 },
          { servicoId: ids.escova, precoCentavos: 6000, duracaoMinutos: 45 },
        ],
        periodos: TERCA,
      }),
    );
    ids.vinculoB = convite.vinculo.id;
    const aceito = vinculo(await ok(joao, "POST", `/vinculos/${ids.vinculoB}/aceitar`, { propostaId: convite.vinculo.pendente?.id }));
    assert.equal(aceito.vinculo.status, "ativo");
    ids.ofertaBarbaB = aceito.vinculo.vigente?.servicos.find((servico) => servico.nome === "Barba")?.id ?? "";
    assert.equal(listaVinculosSchema.parse(await ok(joao, "GET", "/vinculos")).itens.filter((item) => item.status === "ativo").length, 2, "uma pessoa, duas empresas, a mesma identidade");
  });
});

describe("uma disponibilidade FÍSICA só", () => {
  it("cliente pelos dois caminhos: por serviço e por profissional", async () => {
    const publica = equipePublicaSchema.parse(await ok(lia, "GET", `/publico/empresas/${empresa.b.identidadeId}/equipe`));
    assert.deepEqual(
      publica.servicos.map((servico) => [servico.nome, servico.ofertas.map((oferta) => oferta.profissional.nomeUsuario)]),
      [
        ["Barba", ["eq_joao"]],
        ["Escova", ["eq_joao"]],
      ],
    );
    assert.deepEqual(publica.profissionais.map((pessoa) => [pessoa.nomeUsuario, pessoa.ofertas.length]), [["eq_joao", 2]]);
    assert.equal(JSON.stringify(publica).includes("modelo"), false, "nada das condições internas no público");
  });

  it("o horário do atendimento independente não aparece nas empresas", async () => {
    const livres = disponibilidadeServicoSchema.parse(await ok(lia, "GET", `/publico/empresas/${empresa.a.identidadeId}/equipe/ofertas/${ids.ofertaCorteA}/horarios?data=${proximaTerca()}`));
    const horas = livres.horarios.map((horario) => horario.hora);
    assert.ok(horas.includes("09:00") && horas.includes("10:30"));
    // Barba independente 10:00–10:30; corte de 40 min às 09:30 iria até 10:10.
    for (const ocupada of ["09:30", "09:45", "10:00", "10:15"]) assert.ok(!horas.includes(ocupada), `${ocupada} cruza com o atendimento independente`);
    assert.equal((await marcarNaEmpresa(caio, empresa.a.identidadeId, ids.ofertaCorteA, as("10:00"))).status, 409);
  });

  it("conflito entre empresas: A marca às 14:00; B não consegue 14:00 nem 14:30; consegue 14:45", async () => {
    const viaA = await marcarNaEmpresa(lia, empresa.a.identidadeId, ids.ofertaCorteA, as("14:00"));
    assert.equal(viaA.status, 201, JSON.stringify(viaA.corpo));
    ids.viaA = String(viaA.corpo.id);
    assert.equal(agendamentoSchema.parse(viaA.corpo).empresa?.identidadeId, empresa.a.identidadeId);
    assert.equal((await marcarNaEmpresa(caio, empresa.b.identidadeId, ids.ofertaBarbaB, as("14:00"))).status, 409);
    assert.equal((await marcarNaEmpresa(caio, empresa.b.identidadeId, ids.ofertaBarbaB, as("14:30"))).status, 409);
    const viaB = await marcarNaEmpresa(caio, empresa.b.identidadeId, ids.ofertaBarbaB, as("14:45"));
    assert.equal(viaB.status, 201, JSON.stringify(viaB.corpo));
    ids.viaB = String(viaB.corpo.id);
  });

  it("conflito empresa × independente: o atendimento próprio também não cabe no horário da empresa", async () => {
    const proprio = await chamar(caio, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: joao.identidadeId, servicoId: ids.barba, inicio: as("14:15") });
    assert.equal(proprio.status, 409);
  });

  it("corrida real: Lia por A e Caio por B no MESMO horário, ao mesmo tempo — só um vence", async () => {
    for (const hora of ["16:00", "15:30"]) {
      const [porA, porB] = await Promise.all([marcarNaEmpresa(lia, empresa.a.identidadeId, ids.ofertaCorteA, as(hora)), marcarNaEmpresa(caio, empresa.b.identidadeId, ids.ofertaBarbaB, as(hora))]);
      assert.deepEqual([porA.status, porB.status].sort(), [201, 409], `${hora}: ${porA.status}/${porB.status}`);
    }
    const [{ total }] = (await ctx.banco.execute<{ total: number }>(sql`
      select count(*)::int as total from agendamentos a1 join agendamentos a2 on a1.agenda_id = a2.agenda_id and a1.id < a2.id
      where a1.status <> 'cancelado' and a2.status <> 'cancelado' and a1.inicio < a2.fim and a2.inicio < a1.fim
        and a1.agenda_id = (select id from agendas where identidade_id = ${joao.identidadeId})
    `)).rows as [{ total: number }];
    assert.equal(total, 0, "nunca dois atendimentos da mesma pessoa ao mesmo tempo");
  });
});

describe("Agenda da Equipe e privacidade", () => {
  it("a empresa vê os SEUS atendimentos completos e o resto só como Indisponível", async () => {
    const agenda = agendaEquipeSchema.parse(await ok(edu, "GET", `/empresas/${empresa.b.id}/equipe/agenda?de=${proximaTerca()}&dias=1`));
    const doJoao = agenda.profissionais.find((pessoa) => pessoa.vinculoId === ids.vinculoB);
    assert.ok(doJoao);
    const proprios = doJoao.itens.filter((item) => item.tipo === "agendamento");
    const ocupados = doJoao.itens.filter((item) => item.tipo === "indisponivel");
    assert.ok(proprios.every((item) => item.agendamento.empresa?.identidadeId === empresa.b.identidadeId && item.agendamento.papel === "empresa"));
    assert.ok(proprios.some((item) => item.agendamento.id === ids.viaB));
    assert.ok(ocupados.length >= 2, "o independente e o da Barbearia A aparecem como indisponível");
    for (const item of ocupados) assert.deepEqual(Object.keys(item).sort(), ["fim", "inicio", "tipo"]);
    const texto = JSON.stringify(ocupados);
    for (const segredo of ["Lia", "eq_lia", "Corte", "Barbearia A", ids.viaA, ids.independente]) assert.ok(!texto.includes(segredo), `vazou: ${segredo}`);
  });

  it("semana, filtro por profissional e vínculo de outra empresa", async () => {
    const semana = agendaEquipeSchema.parse(await ok(dora, "GET", `/empresas/${empresa.a.id}/equipe/agenda?de=${somarDias(proximaTerca(), -1)}&dias=7&vinculoId=${ids.vinculoA}`));
    assert.deepEqual([semana.de, semana.ate, semana.profissionais.map((pessoa) => pessoa.vinculoId)], [somarDias(proximaTerca(), -1), somarDias(proximaTerca(), 5), [ids.vinculoA]]);
    assert.equal((await chamar(dora, "GET", `/empresas/${empresa.a.id}/equipe/agenda?de=${proximaTerca()}&dias=1&vinculoId=${ids.vinculoB}`)).status, 404);
    assert.equal((await chamar(dora, "GET", `/empresas/${empresa.a.id}/equipe/agenda?de=${proximaTerca()}&dias=3`)).status, 400);
  });

  it("o profissional vê tudo dele (inclusive pelas empresas, com a empresa marcada)", async () => {
    const dia = await ok<Record<string, unknown>>(joao, "GET", `/agenda/dia?data=${proximaTerca()}`);
    const itens = (dia.agendamentos ?? []) as Array<{ id: string; empresa: { nomeExibicao: string } | null }>;
    assert.ok(itens.some((item) => item.id === ids.viaA && item.empresa?.nomeExibicao === "Barbearia A"));
    assert.ok(itens.some((item) => item.id === ids.independente && item.empresa === null));
  });
});

describe("recepção e administração por lado", () => {
  it("a empresa marca um cliente com conta (sem antecedência mínima); cliente sem conta não é inventado", async () => {
    const livres = disponibilidadeServicoSchema.parse(await ok(dora, "GET", `/empresas/${empresa.a.id}/equipe/ofertas/${ids.ofertaCorteA}/horarios?data=${proximaTerca(1)}`));
    assert.ok(livres.horarios.length > 0);
    const marcado = await chamar(dora, "POST", `/empresas/${empresa.a.id}/equipe/agendamentos`, { idCliente: randomUUID(), clienteIdentidadeId: caio.identidadeId, ofertaId: ids.ofertaCorteA, inicio: livres.horarios[0]?.inicio });
    assert.equal(marcado.status, 201, JSON.stringify(marcado.corpo));
    assert.equal(agendamentoSchema.parse(marcado.corpo).papel, "empresa");
    // O card fica na conversa entre o CLIENTE e a EMPRESA.
    const [card] = await ctx.banco.select({ remetente: mensagens.remetenteIdentidadeId }).from(mensagens).where(eq(mensagens.agendamentoId, String(marcado.corpo.id)));
    assert.equal(card?.remetente, empresa.a.identidadeId);
    const semConta = await chamar(dora, "POST", `/empresas/${empresa.a.id}/equipe/agendamentos`, { idCliente: randomUUID(), clienteIdentidadeId: empresa.b.identidadeId, ofertaId: ids.ofertaCorteA, inicio: livres.horarios[1]?.inicio });
    assert.equal(semConta.status, 404);
    assert.equal((await chamar(edu, "POST", `/empresas/${empresa.b.id}/equipe/agendamentos`, { idCliente: randomUUID(), clienteIdentidadeId: caio.identidadeId, ofertaId: ids.ofertaCorteA, inicio: livres.horarios[2]?.inicio })).status, 404, "oferta de outra empresa");
  });

  it("pela identidade EMPRESARIAL atuante (a porta dos apps): a dona vê; a outra empresa e a pessoa não", async () => {
    assert.equal((await chamar(barbeariaA, "GET", `/equipe/agendamentos/${ids.viaA}`)).status, 200);
    assert.equal(detalheAgendamentoSchema.parse((await chamar(barbeariaA, "GET", `/equipe/agendamentos/${ids.viaA}`)).corpo).agendamento.papel, "empresa");
    assert.equal((await chamar(salaoB, "GET", `/equipe/agendamentos/${ids.viaA}`)).status, 404);
    assert.equal((await chamar(dora, "GET", `/equipe/agendamentos/${ids.viaA}`)).status, 404, "agindo como pessoa não é a empresa");
    // Contexto da conta: a capacidade que faz a área "Empresas" aparecer para o profissional.
    const contexto = (await chamar(joao, "GET", "/conta/contexto")).corpo as { capacidades: Array<{ tipo: string; estado: string }> };
    assert.deepEqual(contexto.capacidades.find((capacidade) => capacidade.tipo === "vinculo_profissional")?.estado, "ativa");
  });

  it("cada empresa administra só os SEUS; o profissional administra os dele; autoria registrada", async () => {
    const caminhoA = `/empresas/${empresa.a.id}/equipe/agendamentos/${ids.viaA}`;
    assert.equal((await chamar(edu, "POST", `/empresas/${empresa.b.id}/equipe/agendamentos/${ids.viaA}/cancelar`)).status, 404, "a outra empresa não toca");
    assert.equal((await chamar(edu, "GET", `/empresas/${empresa.b.id}/equipe/agendamentos/${ids.viaA}`)).status, 404);
    assert.equal((await chamar(dora, "GET", `/empresas/${empresa.a.id}/equipe/agendamentos/${ids.independente}`)).status, 404, "nem o atendimento próprio do profissional");
    const ainda = await chamar(dora, "POST", `${caminhoA}/concluir`);
    assert.deepEqual([ainda.status, ainda.corpo.codigo], [409, "AGENDAMENTO_AINDA_NAO_COMECOU"]);
    const reagendado = detalheAgendamentoSchema.parse(await ok(dora, "POST", `${caminhoA}/reagendar`, { inicio: as("11:00") }));
    assert.equal(reagendado.agendamento.hora, "11:00");
    assert.deepEqual(reagendado.historico.map((evento) => [evento.evento, evento.por]), [
      ["confirmado", "cliente"],
      ["reagendado", "empresa"],
    ]);
    // O profissional (dono da agenda física) também administra: cancela o de B.
    const cancelado = detalheAgendamentoSchema.parse(await ok(joao, "POST", `/agenda/agendamentos/${ids.viaB}/cancelar`));
    assert.equal(cancelado.agendamento.cancelamento?.por, "profissional");
    // Cliente: avisado pelas duas partes certas (a Lia recebeu o reagendamento feito pela empresa).
    const daLia = paginaNotificacoesSchema.parse(await ok(lia, "GET", "/notificacoes"));
    assert.ok(daLia.itens.some((item) => item.tipo === "agendamento_reagendado" && item.agendamento?.id === ids.viaA));
  });
});

describe("encerrar o vínculo", () => {
  it("encerrado: novos agendamentos bloqueados, futuros mantidos, histórico consultável", async () => {
    const encerrado = vinculo(await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${ids.vinculoA}/encerrar`, { motivo: "Fim da temporada." }));
    assert.deepEqual([encerrado.vinculo.status, encerrado.vinculo.finalizadoPor, encerrado.vinculo.motivo, encerrado.vinculo.acoes], ["encerrado", "empresa", "Fim da temporada.", []]);
    assert.equal(encerrado.vinculo.vigente?.id, ids.v2, "a última condição que valeu continua visível");
    assert.equal(encerrado.propostas.length, 3);
    // O agendamento futuro feito pela A continua lá, confirmado.
    const [futuro] = await ctx.banco.select({ status: agendamentos.status }).from(agendamentos).where(eq(agendamentos.id, ids.viaA));
    assert.equal(futuro?.status, "confirmado");
    assert.equal((await chamar(lia, "GET", `/publico/empresas/${empresa.a.identidadeId}/equipe`)).status, 404);
    assert.equal((await marcarNaEmpresa(caio, empresa.a.identidadeId, ids.ofertaCorteA, as("09:00", proximaTerca(2)))).status, 404);
    const reagendar = await chamar(dora, "POST", `/empresas/${empresa.a.id}/equipe/agendamentos/${ids.viaA}/reagendar`, { inicio: as("12:00") });
    assert.deepEqual([reagendar.status, reagendar.corpo.codigo], [409, "HORARIO_INDISPONIVEL"]);
    // Ainda administrável: a empresa vê e pode cancelar o que é dela.
    assert.equal((await chamar(dora, "GET", `/empresas/${empresa.a.id}/equipe/agendamentos/${ids.viaA}`)).status, 200);
    const agenda = agendaEquipeSchema.parse(await ok(dora, "GET", `/empresas/${empresa.a.id}/equipe/agenda?de=${proximaTerca()}&dias=1`));
    assert.ok(agenda.profissionais.some((pessoa) => pessoa.vinculoId === ids.vinculoA && pessoa.status === "encerrado"), "finalizado com atendimento no período ainda aparece");
    assert.equal((await chamar(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${ids.vinculoA}/encerrar`, {})).status, 409);
  });

  it("depois de encerrado, um convite novo é OUTRO vínculo; o antigo segue no histórico", async () => {
    const novo = vinculo(await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos`, { nomeUsuario: "eq_joao", modelo: "empresa", servicos: [{ servicoId: ids.corte, precoCentavos: 4500, duracaoMinutos: 40 }], periodos: [] }));
    assert.notEqual(novo.vinculo.id, ids.vinculoA);
    const recusado = vinculo(await ok(joao, "POST", `/vinculos/${novo.vinculo.id}/recusar`, { propostaId: novo.vinculo.pendente?.id }));
    assert.deepEqual([recusado.vinculo.status, recusado.vinculo.finalizadoPor], ["recusado", "profissional"]);
    const lista = listaVinculosSchema.parse(await ok(dora, "GET", `/empresas/${empresa.a.id}/equipe/vinculos`));
    assert.deepEqual(lista.itens.map((item) => item.status).sort(), ["encerrado", "recusado"]);
  });

  it("retirar a própria proposta numa negociação a cancela", async () => {
    const convite = vinculo(await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos`, { nomeUsuario: "eq_caio", modelo: "empresa", servicos: [{ servicoId: ids.corte, precoCentavos: 4500, duracaoMinutos: 40 }], periodos: [] }));
    const retirado = vinculo(await ok(dora, "POST", `/empresas/${empresa.a.id}/equipe/vinculos/${convite.vinculo.id}/retirar`, { propostaId: convite.vinculo.pendente?.id }));
    assert.equal(retirado.vinculo.status, "cancelado");
    assert.deepEqual(retirado.propostas.map((proposta) => proposta.status), ["retirada"]);
  });

  it("desligar a capacidade `equipe` com vínculo ativo é recusado (B ainda tem João)", async () => {
    const desligar = await chamar(edu, "PUT", `/empresas/${empresa.b.id}/capacidades/equipe`, { ativa: false });
    assert.deepEqual([desligar.status, desligar.corpo.codigo], [409, "CAPACIDADE_EM_USO"]);
  });
});

describe("garantias do BANCO (0072)", () => {
  it("vínculo, proposta e oferta não são apagados nem reescritos; vigente só aceita; agendamento só com vínculo ativo", async () => {
    // A restrição que recusou (o driver a traz em `cause`).
    const recusa = (consulta: Promise<unknown>, restricao: string) =>
      assert.rejects(consulta, (erro: unknown) => {
        const causa = (erro as { cause?: { constraint?: string } }).cause;
        return causa?.constraint === restricao;
      });
    await assert.rejects(ctx.banco.delete(vinculosProfissionais).where(eq(vinculosProfissionais.id, ids.vinculoA)));
    await assert.rejects(ctx.banco.update(propostasVinculo).set({ modelo: "empresa" }).where(eq(propostasVinculo.id, ids.v2)));
    await assert.rejects(ctx.banco.update(propostasVinculo).set({ status: "pendente" }).where(eq(propostasVinculo.id, ids.v2)));
    await assert.rejects(ctx.banco.delete(servicosPropostaVinculo).where(eq(servicosPropostaVinculo.id, ids.ofertaCorteA)));
    await assert.rejects(ctx.banco.update(servicosPropostaVinculo).set({ precoCentavos: 1 }).where(eq(servicosPropostaVinculo.id, ids.ofertaCorteA)));
    // Vigente apontando para proposta não aceita (a v3 foi recusada).
    await assert.rejects(ctx.banco.update(vinculosProfissionais).set({ propostaVigenteId: ids.v3 }).where(eq(vinculosProfissionais.id, ids.vinculoB)));
    // Encerrado não volta a ativo.
    await assert.rejects(ctx.banco.update(vinculosProfissionais).set({ status: "ativo", finalizadoEm: null, finalizadoPor: null }).where(eq(vinculosProfissionais.id, ids.vinculoA)));
    // Agendamento direto no banco por um vínculo ENCERRADO.
    const [antigo] = await ctx.banco.select().from(agendamentos).where(eq(agendamentos.id, ids.viaA));
    assert.ok(antigo);
    await recusa(
      ctx.banco.transaction(async (transacao) => {
        await transacao.insert(agendamentos).values({ ...antigo, id: randomUUID(), idCliente: randomUUID(), inicio: new Date(`${proximaTerca(3)}T12:00:00Z`), fim: new Date(`${proximaTerca(3)}T12:40:00Z`), status: "confirmado" });
      }),
      "agendamentos_do_vinculo",
    );
  });
});

export type { DetalheVinculo };
