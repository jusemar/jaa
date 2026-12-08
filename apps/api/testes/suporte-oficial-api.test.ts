import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { empresas, identidades, identidadesOficiais, membrosEmpresa } from "@jaa/banco/schema";
import {
  EVENTO_MENSAGEM_NOVA,
  identidadeSuporteSchema,
  listaIdentidadesOperaveisSchema,
  paginaMensagensSchema,
  type Mensagem,
} from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { provisionarSuporte } from "../src/features/oficiais/casos-de-uso/provisionar-suporte.js";
import { aguardarAte, coletar, como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";
import { reservarSuporteOficial } from "./apoio/suporte-oficial-exclusivo.js";

/*
 * SUPORTE OFICIAL: identidade empresarial técnica marcada como oficial, operada pela conta de Junior
 * (vínculo de membro da empresa). Para quem conversa é só "Suporte" (@suporte, foto oficial) — nunca
 * aparece quem opera. Sem comércio nem vitrine, recusados no SERVIDOR. Ana e Caio são usuários comuns;
 * Caio tem a própria empresa (que continua comum).
 */

const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 3 }, (_, i) => `+553198712400${i}`), prefixoIp: "198.18.124." });
let junior: Pessoa;
let ana: Pessoa;
let caio: Pessoa;
let suporteId = "";
let comoSuporte: Pessoa;
let empresaCaio = { id: "", identidadeId: "" };

async function chamar(pessoa: Pessoa | null, metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  let json: Record<string, unknown> = {};
  try {
    json = resposta.json() as Record<string, unknown>;
  } catch {
    // corpo não-JSON (ex.: a imagem)
  }
  return { status: resposta.statusCode, corpo: json, bruto: resposta.body, tipo: resposta.headers["content-type"] };
}
const usuarioDe = async (pessoa: Pessoa) => (await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, pessoa.identidadeId)))[0]?.usuarioId ?? "";
const empresaDoSuporte = async () => (await ctx.banco.select({ empresaId: identidades.empresaId }).from(identidades).where(eq(identidades.id, suporteId)))[0]?.empresaId ?? "";

// @suporte é único no banco: este arquivo e o outro que o provisiona rodam um de cada vez.
let liberarSuporte: (() => Promise<void>) | null = null;

before(async () => {
  liberarSuporte = await reservarSuporteOficial();
  await ctx.iniciar();
  junior = await ctx.criarPessoa(0, "sp_junior", "Junior Rocha");
  ana = await ctx.criarPessoa(1, "sp_ana", "Ana");
  caio = await ctx.criarPessoa(2, "sp_caio", "Caio");
  // O banco descartável não tem o Suporte: o mesmo provisionamento do script local.
  const provisionado = await provisionarSuporte(ctx.banco, await usuarioDe(junior));
  suporteId = provisionado.identidadeId;
  comoSuporte = como(junior, suporteId);
  const criada = await chamar(caio, "POST", "/empresas", { nome: "Loja do Caio", nomeUsuario: "sp_loja_caio", slug: "sp-loja-caio" });
  assert.equal(criada.status, 201, JSON.stringify(criada.corpo));
  empresaCaio = { id: String(criada.corpo.id), identidadeId: String(criada.corpo.identidadeId) };
});

after(async () => {
  try {
    // A empresa técnica do Suporte e a marca são deste teste: saem antes da limpeza comum.
    const empresaId = await empresaDoSuporte();
    await ctx.banco.delete(identidadesOficiais).where(eq(identidadesOficiais.identidadeId, suporteId));
    await ctx.banco.transaction(async (transacao) => {
      await transacao.execute(`delete from mensagens where conversa_id in (select conversa_id from participantes_conversa where identidade_id = '${suporteId}')`);
      await transacao.execute(`delete from conversas where id in (select conversa_id from participantes_conversa where identidade_id = '${suporteId}')`);
    });
    await ctx.banco.delete(membrosEmpresa).where(eq(membrosEmpresa.empresaId, empresaId));
    await ctx.banco.delete(identidades).where(eq(identidades.id, suporteId));
    await ctx.banco.delete(empresas).where(eq(empresas.id, empresaId));
    await ctx.encerrar();
  } finally {
    await liberarSuporte?.();
  }
});

describe("quem é e quem opera o Suporte", () => {
  it("GET /suporte (público): só nome, @usuario e foto oficial — nada da empresa nem de quem opera", async () => {
    const resposta = await chamar(null, "GET", "/suporte");
    assert.equal(resposta.status, 200);
    const suporte = identidadeSuporteSchema.parse(resposta.corpo);
    assert.deepEqual([suporte.identidadeId, suporte.nomeExibicao, suporte.nomeUsuario], [suporteId, "Suporte", "suporte"]);
    assert.match(suporte.fotoUrl ?? "", /\/arquivos-oficiais\/suporte\.png$/);
    assert.deepEqual(Object.keys(resposta.corpo).sort(), ["fotoUrl", "identidadeId", "nomeExibicao", "nomeUsuario"]);
    const avatar = await chamar(null, "GET", "/arquivos-oficiais/suporte.png");
    assert.deepEqual([avatar.status, avatar.tipo], [200, "image/png"]);
    assert.equal((await chamar(null, "GET", "/arquivos-oficiais/../../package.json")).status, 404);
  });

  it("Junior opera o Suporte (identidade empresarial marcada como oficial); usuário comum não", async () => {
    const operaveis = listaIdentidadesOperaveisSchema.parse((await chamar(junior, "GET", "/identidades/operaveis")).corpo).identidades;
    const suporte = operaveis.find((identidade) => identidade.identidadeId === suporteId);
    assert.ok(suporte && suporte.tipo === "empresarial");
    assert.equal(suporte.oficial, "suporte");
    assert.equal(suporte.nomeExibicao, "Suporte");
    // A empresa comum dele (se tivesse) não ganharia a marca: a do Caio não tem.
    const doCaio = listaIdentidadesOperaveisSchema.parse((await chamar(caio, "GET", "/identidades/operaveis")).corpo).identidades;
    assert.ok(doCaio.every((identidade) => identidade.identidadeId !== suporteId));
    const lojaDoCaio = doCaio.find((identidade) => identidade.identidadeId === empresaCaio.identidadeId);
    assert.ok(lojaDoCaio?.tipo === "empresarial" && lojaDoCaio.oficial === undefined, "empresa comum não ganha a marca");
    // Ana pedindo para agir como Suporte: recusado no servidor.
    assert.equal((await chamar(como(ana, suporteId), "GET", "/conversas")).status, 403);
    // "Minhas empresas" do Junior não mostra a empresa técnica.
    const minhas = (await chamar(junior, "GET", "/empresas")).corpo as { empresas: Array<{ identidadeId: string }> };
    assert.ok(minhas.empresas.every((empresa) => empresa.identidadeId !== suporteId));
  });
});

describe("atendimento pelo mensageiro de sempre", () => {
  it("Ana abre conversa com @suporte, escreve; Junior, como Suporte, recebe em tempo real e responde; Junior nunca aparece", async () => {
    const aberta = await chamar(ana, "POST", "/conversas/diretas", { nomeUsuario: "suporte" });
    assert.ok(aberta.status === 200 || aberta.status === 201, JSON.stringify(aberta.corpo));
    const conversaId = String(aberta.corpo.id);
    const socketSuporte = await ctx.conectar(comoSuporte);
    const recebidas = coletar<{ mensagem: Mensagem }>(socketSuporte, EVENTO_MENSAGEM_NOVA);
    assert.equal((await chamar(ana, "POST", `/conversas/${conversaId}/mensagens`, { idCliente: randomUUID(), conteudo: "Não encontrei minha atividade profissional." })).status, 201);
    await aguardarAte(() => recebidas.length === 1);

    const resposta = await chamar(comoSuporte, "POST", `/conversas/${conversaId}/mensagens`, { idCliente: randomUUID(), conteudo: "Oi, Ana! Qual é a sua atividade?" });
    assert.equal(resposta.status, 201);
    assert.equal(resposta.corpo.remetenteIdentidadeId, suporteId);

    // Do lado da Ana: o remetente é o Suporte; em nenhuma resposta aparece Junior (nem nome, nem identidade).
    const pagina = paginaMensagensSchema.parse((await chamar(ana, "GET", `/conversas/${conversaId}/mensagens`)).corpo);
    assert.deepEqual(pagina.mensagens.map((mensagem) => mensagem.remetenteIdentidadeId), [ana.identidadeId, suporteId]);
    const vistas = [JSON.stringify(aberta.corpo), JSON.stringify(pagina), (await chamar(ana, "GET", "/conversas")).bruto, (await chamar(ana, "GET", "/publico/identidades/suporte")).bruto].join(" ");
    assert.ok(vistas.includes("Suporte"));
    assert.ok(!vistas.includes(junior.identidadeId) && !vistas.includes("Junior") && !vistas.includes("sp_junior"), "o operador não é exposto");
    // Internamente, o operador real fica registrado (auditoria), como em toda identidade empresarial.
    const [linha] = await ctx.banco.execute<{ operador: string | null }>(`select operador_usuario_id as operador from mensagens where remetente_identidade_id = '${suporteId}'`).then((r) => r.rows);
    assert.equal(linha?.operador, await usuarioDe(junior));
  });

  it("@suporte é encontrado pelo sistema (perfil público), mas continua reservado para cadastro", async () => {
    const publico = await chamar(null, "GET", "/publico/identidades/suporte");
    assert.equal(publico.status, 200);
    assert.deepEqual([publico.corpo.nomeExibicao, publico.corpo.temCardapio], ["Suporte", false]);
    const tentativa = await chamar(ana, "POST", "/empresas", { nome: "Falso Suporte", nomeUsuario: "suporte", slug: "falso-suporte" });
    assert.equal(tentativa.status, 400);
    const ajuda = await chamar(ana, "POST", "/empresas", { nome: "Ajuda", nomeUsuario: "ajuda", slug: "ajuda-ana" });
    assert.equal(ajuda.status, 400);
  });

  it("visitante (sem conta) conversa com o Suporte, como com qualquer perfil", async () => {
    const anonimo: Pessoa = { cookie: "", identidadeId: "", nomeExibicao: "", ip: "198.18.124.90" };
    const criado = await ctx.api(anonimo, "POST", "/visitantes", {});
    assert.ok(criado.statusCode < 300, criado.body);
    const visitante: Pessoa = { ...anonimo, cookie: String(criado.headers["set-cookie"]).split(";")[0] ?? "", identidadeId: (criado.json() as { identidadeId: string }).identidadeId };
    const aberta = await chamar(visitante, "POST", "/conversas/diretas", { nomeUsuario: "suporte" });
    assert.ok(aberta.status === 200 || aberta.status === 201, JSON.stringify(aberta.corpo));
    const conversaId = String(aberta.corpo.id);
    assert.equal((await chamar(visitante, "POST", `/conversas/${conversaId}/mensagens`, { idCliente: randomUUID(), conteudo: "Sou visitante, preciso de ajuda." })).status, 201);
    const doSuporte = (await chamar(comoSuporte, "GET", "/conversas")).corpo.conversas as Array<{ id: string }>;
    assert.ok(doSuporte.some((conversa) => conversa.id === conversaId));
  });
});

describe("sem comércio nem vitrine (no servidor)", () => {
  it("operando como Suporte: produtos, pedidos, entregadores, zonas e edição da empresa recusados", async () => {
    const empresaId = await empresaDoSuporte();
    for (const [metodo, caminho, corpo] of [
      ["GET", `/empresas/${empresaId}/produtos`, undefined],
      ["POST", `/empresas/${empresaId}/produtos`, { nome: "Item", precoCentavos: 1000 }],
      ["GET", `/empresas/${empresaId}/pedidos`, undefined],
      ["GET", `/empresas/${empresaId}/entregadores`, undefined],
      ["GET", `/empresas/${empresaId}/zonas`, undefined],
      ["PATCH", `/empresas/${empresaId}`, { nome: "Outro nome" }],
    ] as const) {
      const resposta = await chamar(junior, metodo, caminho, corpo);
      assert.equal(resposta.status, 404, `${metodo} ${caminho}: ${resposta.status}`);
    }
    // A aparência oficial também não muda pelo perfil.
    assert.equal((await chamar(comoSuporte, "PATCH", "/perfil", { nomeExibicao: "Junior" })).status, 403);
  });

  it("como cliente: catálogo e pedido do Suporte não existem; ele não aparece na descoberta de empresas", async () => {
    assert.equal((await chamar(ana, "GET", `/publico/empresas/${suporteId}/catalogo`)).status, 404);
    const pedido = await chamar(ana, "POST", "/pedidos", { idCliente: randomUUID(), empresaIdentidadeId: suporteId, itens: [] });
    assert.ok(pedido.status === 400 || pedido.status === 404, String(pedido.status));
    const descoberta = (await chamar(ana, "GET", "/descoberta/empresas?busca=suporte")).corpo as { empresas: Array<{ identidadeId: string }> };
    assert.ok(descoberta.empresas.every((empresa) => empresa.identidadeId !== suporteId));
  });

  it("empresa comum continua igual: o Caio vê os produtos e o catálogo público da loja dele", async () => {
    assert.equal((await chamar(caio, "GET", `/empresas/${empresaCaio.id}/produtos`)).status, 200);
    assert.equal((await chamar(ana, "GET", `/publico/empresas/${empresaCaio.identidadeId}/catalogo`)).status, 200);
    assert.equal((await chamar(como(caio, empresaCaio.identidadeId), "PATCH", "/perfil", { fraseStatus: "Aberto até 22h" })).status, 200);
  });
});

describe("futuro: mais de um operador", () => {
  it("outra conta autorizada passa a operar o MESMO Suporte (provisionamento idempotente, um Suporte só)", async () => {
    const outro = await provisionarSuporte(ctx.banco, await usuarioDe(caio));
    assert.equal(outro.identidadeId, suporteId);
    assert.equal(outro.criado, false);
    const doCaio = listaIdentidadesOperaveisSchema.parse((await chamar(caio, "GET", "/identidades/operaveis")).corpo).identidades;
    assert.ok(doCaio.some((identidade) => identidade.identidadeId === suporteId));
    const oficiais = await ctx.banco.select({ id: identidadesOficiais.identidadeId }).from(identidadesOficiais).where(inArray(identidadesOficiais.papel, ["suporte"]));
    assert.equal(oficiais.length, 1);
    // Ninguém marca a própria empresa como Suporte: um papel, uma identidade (o banco garante).
    await assert.rejects(ctx.banco.insert(identidadesOficiais).values({ identidadeId: empresaCaio.identidadeId, papel: "suporte" }));
  });
});
