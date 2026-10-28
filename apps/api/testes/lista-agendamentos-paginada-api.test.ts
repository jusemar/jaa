import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { perfisProfissionais } from "@jaa/banco/schema";
import { dataLocalDoInstante, listaAgendamentosPaginadaSchema, listaAgendamentosSchema, respostaPerfilProfissionalSchema, somarDias, type PerfilProfissionalDoDono } from "@jaa/contratos";
import { inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { apagarAgendamentosDosPerfis, gravarAgendamentoDireto } from "./apoio/agendamentos.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * LISTA DE AGENDAMENTOS — ordem e paginação com total (Agenda). A ordem é do BANCO (quem pagina é quem
 * ordena), com o id desempatando na mesma direção; `porPagina` (10/20/50) traz total e páginas; sem
 * ele, a resposta continua exatamente a de sempre (apps já instalados).
 *
 * Lia e Rui: profissionais (Cabeleireiro). Ana: cliente. Os agendamentos são gravados direto, em dias
 * futuros distintos às 10:00 (o horário da grade não importa para a lista).
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const FUSO = "America/Sao_Paulo";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 3 }, (_, i) => `+553198713100${i}`), prefixoIp: "198.18.131." });
let lia: Pessoa;
let rui: Pessoa;
let ana: Pessoa;
const perfis = { lia: { id: "", corte: "" }, rui: { id: "", corte: "" } };
const base = () => somarDias(dataLocalDoInstante(new Date(), FUSO), 2);
const as10h = (diasDepois: number) => new Date(`${somarDias(base(), diasDepois)}T10:00:00-03:00`);

async function exigir(pessoa: Pessoa, metodo: "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown): Promise<PerfilProfissionalDoDono> {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  assert.ok(resposta.statusCode < 300, `${caminho}: ${resposta.body}`);
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.json()).perfil;
  assert.ok(perfil);
  return perfil;
}

async function profissional(pessoa: Pessoa) {
  await exigir(pessoa, "POST", "/profissional/perfil");
  let perfil = await exigir(pessoa, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  const atividade = perfil.atividades[0]?.id ?? "";
  perfil = await exigir(pessoa, "POST", `/profissional/perfil/atividades/${atividade}/servicos`, { nome: "Corte", duracaoMinutos: 60, precoCentavos: 4000 });
  return { id: perfil.id, corte: perfil.atividades[0]?.servicosOferecidos[0]?.id ?? "" };
}

function gravar(dono: { id: string; corte: string }, donoPessoa: Pessoa, inicio: Date) {
  return gravarAgendamentoDireto(
    ctx.banco,
    { perfilId: dono.id, servicoOferecidoId: dono.corte, clienteIdentidadeId: ana.identidadeId, inicio, fim: new Date(inicio.getTime() + 3_600_000), servicoNome: "Corte", atividadeNome: "Cabeleireiro", precoCentavos: 4000, duracaoMinutos: 60, fusoHorario: FUSO, idCliente: randomUUID() },
    donoPessoa.identidadeId,
  );
}

async function listar(pessoa: Pessoa, caminho: string) {
  const resposta = await ctx.api(pessoa, "GET", caminho);
  assert.equal(resposta.statusCode, 200, resposta.body);
  return resposta.json() as unknown;
}
const paginada = async (pessoa: Pessoa, caminho: string) => listaAgendamentosPaginadaSchema.parse(await listar(pessoa, caminho));

// 25 agendamentos da Lia em dias distintos (dia 0 … dia 24), cada um às 10:00.
const daLia: Array<{ id: string; inicio: string }> = [];

before(async () => {
  await ctx.iniciar();
  [lia, rui, ana] = await Promise.all([ctx.criarPessoa(0, "lp_lia", "Lia"), ctx.criarPessoa(1, "lp_rui", "Rui"), ctx.criarPessoa(2, "lp_ana", "Ana")]);
  perfis.lia = await profissional(lia);
  perfis.rui = await profissional(rui);
  for (let dia = 0; dia < 25; dia += 1) {
    const inicio = as10h(dia);
    daLia.push({ id: await gravar(perfis.lia, lia, inicio), inicio: inicio.toISOString() });
  }
  // Rui: o MESMO início do primeiro da Lia (empate para a Ana, que é cliente dos dois).
  await gravar(perfis.rui, rui, as10h(0));
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, [perfis.lia.id, perfis.rui.id].filter(Boolean));
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [lia, rui, ana].filter(Boolean).map((p) => p.identidadeId)));
  await ctx.encerrar();
});

describe("ordem decrescente (do mais tarde ao mais cedo)", () => {
  it("A 21/10, B 22/10, C 23/10 → C, B, A (ordem=desc)", async () => {
    const lista = await paginada(lia, "/profissional/agendamentos?situacao=proximos&porPagina=10&ordem=desc");
    const esperado = [...daLia].reverse().slice(0, 3).map((item) => item.inicio);
    assert.deepEqual(
      lista.itens.slice(0, 3).map((item) => item.inicio),
      esperado,
    );
    for (let i = 1; i < lista.itens.length; i += 1) assert.ok((lista.itens[i - 1]?.inicio ?? "") > (lista.itens[i]?.inicio ?? ""), "sempre decrescente");
  });

  it("sem `ordem`, Próximos continuam do mais cedo ao mais tarde (o de sempre)", async () => {
    const lista = await paginada(lia, "/profissional/agendamentos?situacao=proximos&porPagina=10");
    assert.equal(lista.itens[0]?.inicio, daLia[0]?.inicio);
  });

  it("empate no mesmo início (Ana com a Lia e com o Rui às 10:00 do dia 0): desempate pelo id, estável entre chamadas", async () => {
    const primeira = await paginada(ana, "/agendamentos?situacao=proximos&porPagina=50&ordem=desc");
    const segunda = await paginada(ana, "/agendamentos?situacao=proximos&porPagina=50&ordem=desc");
    const empatados = primeira.itens.filter((item) => item.inicio === daLia[0]?.inicio);
    assert.equal(empatados.length, 2);
    assert.ok(empatados[0] && empatados[1] && empatados[0].id > empatados[1].id, "id maior primeiro (mesma direção)");
    assert.deepEqual(primeira.itens.map((item) => item.id), segunda.itens.map((item) => item.id));
  });
});

describe("paginação com total", () => {
  it("25 com 10 por página: 10 + 10 + 5, total 25, 3 páginas, sem repetir nem pular, sempre decrescente", async () => {
    const paginas = [];
    for (const pagina of [0, 1, 2]) paginas.push(await paginada(lia, `/profissional/agendamentos?situacao=proximos&porPagina=10&ordem=desc&pagina=${pagina}`));
    assert.deepEqual(paginas.map((pagina) => pagina.itens.length), [10, 10, 5]);
    for (const pagina of paginas) {
      assert.equal(pagina.total, 25);
      assert.equal(pagina.totalPaginas, 3);
      assert.equal(pagina.porPagina, 10);
    }
    assert.deepEqual(paginas.map((pagina) => pagina.temMais), [true, true, false]);
    const ids = paginas.flatMap((pagina) => pagina.itens.map((item) => item.id));
    assert.equal(new Set(ids).size, 25, "nenhum repetido");
    assert.deepEqual(ids, [...daLia].reverse().map((item) => item.id), "nenhum pulado e na ordem decrescente");
  });

  it("de 10 para 20 por página: 2 páginas (20 + 5)", async () => {
    const primeira = await paginada(lia, "/profissional/agendamentos?situacao=proximos&porPagina=20&ordem=desc");
    const segunda = await paginada(lia, "/profissional/agendamentos?situacao=proximos&porPagina=20&ordem=desc&pagina=1");
    assert.deepEqual([primeira.itens.length, segunda.itens.length, primeira.totalPaginas], [20, 5, 2]);
  });

  it("50 por página: tudo numa página; página além do fim volta vazia com o total certo (a tela volta para uma válida)", async () => {
    const tudo = await paginada(lia, "/profissional/agendamentos?situacao=proximos&porPagina=50&ordem=desc");
    assert.deepEqual([tudo.itens.length, tudo.totalPaginas, tudo.temMais], [25, 1, false]);
    const alem = await paginada(lia, "/profissional/agendamentos?situacao=proximos&porPagina=50&ordem=desc&pagina=3");
    assert.deepEqual([alem.itens.length, alem.total, alem.totalPaginas], [0, 25, 1]);
  });

  it("o filtro (situação) muda o conjunto e o total: Anteriores da Lia = 0", async () => {
    const anteriores = await paginada(lia, "/profissional/agendamentos?situacao=anteriores&porPagina=10&ordem=desc");
    assert.deepEqual([anteriores.total, anteriores.totalPaginas, anteriores.itens.length], [0, 0, 0]);
  });

  it("cada lado só conta os seus: o Rui tem 1", async () => {
    const doRui = await paginada(rui, "/profissional/agendamentos?situacao=proximos&porPagina=10");
    assert.equal(doRui.total, 1);
  });

  it("sem `porPagina`, a resposta é EXATAMENTE a de sempre (20 por página, sem total) — apps já instalados", async () => {
    const antiga = listaAgendamentosSchema.parse(await listar(lia, "/profissional/agendamentos?situacao=proximos"));
    assert.equal(antiga.itens.length, 20);
    assert.equal(antiga.temMais, true);
    assert.ok(!("total" in antiga));
  });

  it("itens por página fora de 10/20/50 e ordem inválida: 400", async () => {
    for (const consulta of ["porPagina=15", "porPagina=0", "ordem=aleatoria"]) assert.equal((await ctx.api(lia, "GET", `/profissional/agendamentos?${consulta}`)).statusCode, 400, consulta);
  });
});
