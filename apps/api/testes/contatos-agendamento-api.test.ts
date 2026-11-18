import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { agendamentos, contatos, historicoAgendamento, mensagens, perfisProfissionais } from "@jaa/banco/schema";
import { agendamentoSchema, dataLocalDoInstante, listaContatosSchema, respostaPerfilProfissionalSchema, somarDias, type PerfilProfissionalDoDono } from "@jaa/contratos";
import { and, count, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { apagarAgendamentosDosPerfis } from "./apoio/agendamentos.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * QUEM AGENDA VIRA CONTATO DO PROFISSIONAL: confirmar um agendamento salva o cliente nos contatos da
 * identidade PESSOAL dona do perfil — só nesse sentido, sem duplicar nem mexer em apelido/favorito.
 * Contato e agendamento são domínios independentes. Lia e Rui são profissionais; Ana, Beto e Caio clientes.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 5 }, (_, i) => `+553198712100${i}`), prefixoIp: "198.18.121." });
let lia: Pessoa;
let rui: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
let caio: Pessoa;
const ids = { corteLia: "", perfilLia: "", corteRui: "", perfilRui: "" };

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

async function profissional(pessoa: Pessoa) {
  await exigir(pessoa, "POST", "/profissional/perfil");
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

const confirmar = (cliente: Pessoa, hora: string, { com = lia, idCliente = randomUUID(), data = proximaTerca() } = {}) =>
  chamar(cliente, "POST", "/agendamentos", { idCliente, profissionalIdentidadeId: com.identidadeId, servicoId: com === lia ? ids.corteLia : ids.corteRui, inicio: instante(hora, data) });

async function agendado(cliente: Pessoa, hora: string, opcoes: Parameters<typeof confirmar>[2] = {}) {
  const resposta = await confirmar(cliente, hora, opcoes);
  assert.ok(resposta.status === 201 || resposta.status === 200, JSON.stringify(resposta.corpo));
  return agendamentoSchema.parse(resposta.corpo);
}

async function contatosDe(pessoa: Pessoa) {
  const resposta = await chamar(pessoa, "GET", "/contatos");
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  return listaContatosSchema.parse(resposta.corpo).contatos;
}
const idsDosContatos = async (pessoa: Pessoa) => (await contatosDe(pessoa)).map((contato) => contato.identidade.identidadeId).sort();
const linhasDeContato = async (dono: Pessoa, contato: Pessoa) =>
  (await ctx.banco.select({ total: count() }).from(contatos).where(and(eq(contatos.identidadeId, dono.identidadeId), eq(contatos.contatoIdentidadeId, contato.identidadeId))))[0]?.total ?? 0;

before(async () => {
  await ctx.iniciar();
  lia = await ctx.criarPessoa(0, "ct_lia", "Lia");
  rui = await ctx.criarPessoa(1, "ct_rui", "Rui");
  ana = await ctx.criarPessoa(2, "ct_ana", "Ana");
  beto = await ctx.criarPessoa(3, "ct_beto", "Beto");
  caio = await ctx.criarPessoa(4, "ct_caio", "Caio");
  const daLia = await profissional(lia);
  ids.corteLia = daLia.corte;
  ids.perfilLia = daLia.perfilId;
  const doRui = await profissional(rui);
  ids.corteRui = doRui.corte;
  ids.perfilRui = doRui.perfilId;
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, [ids.perfilLia, ids.perfilRui].filter(Boolean));
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [lia, rui, ana, beto, caio].filter(Boolean).map((p) => p.identidadeId)));
  await ctx.encerrar();
});

describe("quem agenda vira contato do profissional", () => {
  it("antes de confirmar nada é salvo; confirmado, o cliente entra nos contatos do profissional — e só nesse sentido", async () => {
    // Ver serviços e horários (o que o visitante e o cliente fazem antes de confirmar) não salva nada.
    assert.equal((await chamar(ana, "GET", `/profissionais/${lia.identidadeId}/agenda/servicos/${ids.corteLia}/disponibilidade?data=${proximaTerca()}`)).status, 200);
    assert.deepEqual(await idsDosContatos(lia), []);

    await agendado(ana, "09:00");
    const daLia = await contatosDe(lia);
    assert.deepEqual(daLia.map((contato) => [contato.identidade.identidadeId, contato.apelido, contato.favorito]), [[ana.identidadeId, null, false]]);
    assert.deepEqual(await idsDosContatos(ana), [], "o profissional NÃO entra nos contatos do cliente");
  });

  it("segundo agendamento, retry e clique duplo do mesmo cliente não duplicam", async () => {
    await agendado(ana, "10:00");
    const tentativa = randomUUID();
    await Promise.all([confirmar(ana, "11:00", { idCliente: tentativa }), confirmar(ana, "11:00", { idCliente: tentativa })]);
    await agendado(ana, "11:00", { idCliente: tentativa });
    assert.equal(await linhasDeContato(lia, ana), 1);
  });

  it("contato que já existia mantém apelido e favorito", async () => {
    assert.equal((await chamar(lia, "POST", "/contatos", { identidadeId: beto.identidadeId, apelido: "Betão" })).status, 201);
    await ctx.banco.update(contatos).set({ favorito: true }).where(and(eq(contatos.identidadeId, lia.identidadeId), eq(contatos.contatoIdentidadeId, beto.identidadeId)));
    await agendado(beto, "13:00");
    const salvo = (await contatosDe(lia)).find((contato) => contato.identidade.identidadeId === beto.identidadeId);
    assert.deepEqual([salvo?.apelido, salvo?.favorito], ["Betão", true]);
    assert.equal(await linhasDeContato(lia, beto), 1);
  });

  it("clientes diferentes são salvos separadamente; cada profissional recebe só os seus", async () => {
    await agendado(caio, "09:00", { com: rui });
    await agendado(beto, "10:00", { com: rui });
    assert.deepEqual(await idsDosContatos(rui), [beto.identidadeId, caio.identidadeId].sort());
    assert.deepEqual(await idsDosContatos(lia), [ana.identidadeId, beto.identidadeId].sort(), "os clientes do Rui não aparecem para a Lia");
  });

  it("confirmação recusada (horário ocupado) não salva contato", async () => {
    const recusada = await confirmar(caio, "09:00");
    assert.equal(recusada.status, 409);
    assert.equal(await linhasDeContato(lia, caio), 0);
  });

  it("a empresa que a profissional opera não recebe o contato pessoal", async () => {
    const empresa = await chamar(lia, "POST", "/empresas", { nome: "Salão da Lia", nomeUsuario: "ct_salao", slug: "ct-salao" });
    assert.equal(empresa.status, 201);
    assert.deepEqual(await idsDosContatos(como(lia, empresa.corpo.identidadeId as string)), []);
  });
});

describe("contato e agendamento são domínios independentes", () => {
  it("cancelar o agendamento não remove o contato", async () => {
    const agendamento = await agendado(caio, "15:00");
    assert.equal(await linhasDeContato(lia, caio), 1);
    assert.equal((await chamar(caio, "POST", `/agendamentos/${agendamento.id}/cancelar`)).status, 200);
    assert.equal(await linhasDeContato(lia, caio), 1);
  });

  it("excluir o contato não mexe em agendamento, histórico nem conversa (e o card continua lá)", async () => {
    const agendamento = await agendado(caio, "16:00");
    const antes = async () => ({
      agendamento: (await ctx.banco.select({ status: agendamentos.status }).from(agendamentos).where(eq(agendamentos.id, agendamento.id)))[0]?.status,
      historico: (await ctx.banco.select({ total: count() }).from(historicoAgendamento).where(eq(historicoAgendamento.agendamentoId, agendamento.id)))[0]?.total,
      card: (await ctx.banco.select({ conversaId: mensagens.conversaId }).from(mensagens).where(eq(mensagens.agendamentoId, agendamento.id)))[0]?.conversaId,
    });
    const estado = await antes();
    assert.equal((await chamar(lia, "DELETE", `/contatos/${caio.identidadeId}`)).status, 200);
    assert.equal(await linhasDeContato(lia, caio), 0);
    assert.deepEqual(await antes(), estado);
    assert.equal((await chamar(lia, "GET", `/profissional/agendamentos/${agendamento.id}`)).status, 200);
    assert.equal((await chamar(lia, "GET", `/conversas/${estado.card}/mensagens`)).status, 200);
  });
});
