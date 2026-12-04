import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { capacidadesEmpresa, empresas, identidades, identidadesOficiais, membrosEmpresa } from "@jaa/banco/schema";
import { EVENTO_MENSAGEM_NOVA, listaIdentidadesOperaveisSchema, type Mensagem } from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { provisionarEmpresaDeAtendimento } from "../src/features/empresas/casos-de-uso/provisionar-empresa-de-atendimento.js";
import { aguardarAte, coletar, como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * PERFIS DE ATENDIMENTO (ex.: suporte de plataformas parceiras): empresas COMUNS só de conversa,
 * provisionadas por script para a conta de Junior. Cada uma é uma identidade empresarial independente
 * — conversas separadas entre si —, sem a marca oficial (exclusiva do @suporte, coberto pelo próprio
 * teste: aqui ele não é provisionado, porque é único e os arquivos rodam em paralelo), visitante pode
 * escrever e ninguém além do proprietário opera. Ana é usuária comum.
 */

const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 2 }, (_, i) => `+553198712600${i}`), prefixoIp: "198.18.126." });
let junior: Pessoa;
let ana: Pessoa;
let usuarioJunior = "";
const perfis = { a: { nome: "Suporte Alfa", nomeUsuario: "pa_suporte_alfa", identidadeId: "", empresaId: "" }, b: { nome: "Suporte Beta", nomeUsuario: "pa_suporte_beta", identidadeId: "", empresaId: "" } };

const chamar = async (pessoa: Pessoa | null, metodo: "GET" | "POST", caminho: string, corpo?: unknown) => {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as Record<string, unknown> };
};
const abrir = async (pessoa: Pessoa, nomeUsuario: string) => {
  const aberta = await chamar(pessoa, "POST", "/conversas/diretas", { nomeUsuario });
  assert.ok(aberta.status === 200 || aberta.status === 201, JSON.stringify(aberta.corpo));
  return String(aberta.corpo.id);
};
const enviar = (pessoa: Pessoa, conversaId: string, conteudo: string) => chamar(pessoa, "POST", `/conversas/${conversaId}/mensagens`, { idCliente: randomUUID(), conteudo });
const idsConversas = async (pessoa: Pessoa) => ((await chamar(pessoa, "GET", "/conversas")).corpo.conversas as Array<{ id: string }>).map((conversa) => conversa.id);

before(async () => {
  await ctx.iniciar();
  junior = await ctx.criarPessoa(0, "pa_junior", "Junior Rocha");
  ana = await ctx.criarPessoa(1, "pa_ana", "Ana");
  usuarioJunior = (await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, junior.identidadeId)))[0]?.usuarioId ?? "";
  for (const perfil of Object.values(perfis)) {
    const resultado = await provisionarEmpresaDeAtendimento(ctx.banco, usuarioJunior, perfil);
    assert.equal(resultado.tipo, "criada");
    if (resultado.tipo === "criada") Object.assign(perfil, { identidadeId: resultado.identidadeId, empresaId: resultado.empresaId });
  }
});

after(async () => {
  const ids = [perfis.a.identidadeId, perfis.b.identidadeId];
  const empresasIds = [perfis.a.empresaId, perfis.b.empresaId];
  await ctx.banco.transaction(async (transacao) => {
    const lista = ids.map((id) => `'${id}'`).join(",");
    await transacao.execute(`delete from mensagens where conversa_id in (select conversa_id from participantes_conversa where identidade_id in (${lista}))`);
    await transacao.execute(`delete from conversas where id in (select conversa_id from participantes_conversa where identidade_id in (${lista}))`);
  });
  await ctx.banco.delete(membrosEmpresa).where(inArray(membrosEmpresa.empresaId, empresasIds));
  await ctx.banco.delete(identidades).where(inArray(identidades.id, ids));
  await ctx.banco.delete(empresas).where(inArray(empresas.id, empresasIds));
  await ctx.encerrar();
});

describe("provisionamento", () => {
  it("idempotente: repetir devolve a mesma empresa; @usuario de outro nunca é tomado; reservado e ponto recusados", async () => {
    const repetido = await provisionarEmpresaDeAtendimento(ctx.banco, usuarioJunior, perfis.a);
    assert.deepEqual(repetido, { tipo: "existente", identidadeId: perfis.a.identidadeId, empresaId: perfis.a.empresaId });
    const usuarioAna = (await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, ana.identidadeId)))[0]?.usuarioId ?? "";
    assert.equal((await provisionarEmpresaDeAtendimento(ctx.banco, usuarioAna, perfis.a)).tipo, "nome-usuario-indisponivel");
    assert.equal((await provisionarEmpresaDeAtendimento(ctx.banco, usuarioJunior, { nome: "X", nomeUsuario: "pa_ana" })).tipo, "nome-usuario-indisponivel");
    assert.equal((await provisionarEmpresaDeAtendimento(ctx.banco, usuarioJunior, { nome: "X", nomeUsuario: "suporte" })).tipo, "nome-usuario-invalido");
    assert.equal((await provisionarEmpresaDeAtendimento(ctx.banco, usuarioJunior, { nome: "X", nomeUsuario: "suporte.alfa" })).tipo, "nome-usuario-invalido");
  });

  it("empresa comum, sem capacidades nem marca oficial", async () => {
    assert.equal((await ctx.banco.select().from(capacidadesEmpresa).where(inArray(capacidadesEmpresa.empresaId, [perfis.a.empresaId, perfis.b.empresaId]))).length, 0);
    assert.equal((await ctx.banco.select().from(identidadesOficiais).where(inArray(identidadesOficiais.identidadeId, [perfis.a.identidadeId, perfis.b.identidadeId]))).length, 0);
    // Sem capacidade, as áreas de comércio respondem 404 (o tipo sugere; a capacidade decide).
    assert.equal((await chamar(como(junior, perfis.a.identidadeId), "GET", `/empresas/${perfis.a.empresaId}/produtos`)).status, 404);
  });
});

describe("quem opera", () => {
  it("Junior vê os dois perfis entre as identidades operáveis; Ana não vê nem assume", async () => {
    const operaveis = listaIdentidadesOperaveisSchema.parse((await chamar(junior, "GET", "/identidades/operaveis")).corpo).identidades;
    for (const perfil of Object.values(perfis)) {
      const achada = operaveis.find((identidade) => identidade.identidadeId === perfil.identidadeId);
      assert.ok(achada?.tipo === "empresarial" && achada.nomeExibicao === perfil.nome && achada.oficial === undefined, perfil.nome);
    }
    const daAna = listaIdentidadesOperaveisSchema.parse((await chamar(ana, "GET", "/identidades/operaveis")).corpo).identidades;
    assert.ok(daAna.every((identidade) => ![perfis.a.identidadeId, perfis.b.identidadeId].includes(identidade.identidadeId)));
    assert.equal((await chamar(como(ana, perfis.a.identidadeId), "GET", "/conversas")).status, 403);
    assert.equal((await chamar(como(ana, perfis.a.identidadeId), "POST", "/conversas/diretas", { nomeUsuario: "pa_junior" })).status, 403);
  });
});

describe("atendimento separado por identidade", () => {
  it("Ana escreve a Alfa e Beta: cada perfil recebe só a sua e responde como ele mesmo", async () => {
    const comoA = como(junior, perfis.a.identidadeId);
    const comoB = como(junior, perfis.b.identidadeId);
    const socketA = await ctx.conectar(comoA);
    const recebidasA = coletar<{ mensagem: Mensagem }>(socketA, EVENTO_MENSAGEM_NOVA);
    const conversaA = await abrir(ana, perfis.a.nomeUsuario);
    const conversaB = await abrir(ana, perfis.b.nomeUsuario);
    assert.notEqual(conversaA, conversaB);
    assert.equal((await enviar(ana, conversaA, "Dúvida sobre a Alfa")).status, 201);
    assert.equal((await enviar(ana, conversaB, "Dúvida sobre a Beta")).status, 201);
    await aguardarAte(() => recebidasA.length >= 1);
    assert.deepEqual(recebidasA.map((evento) => evento.mensagem.conversaId), [conversaA]);

    const resposta = await enviar(comoA, conversaA, "Oi, aqui é o suporte Alfa.");
    assert.equal(resposta.status, 201);
    assert.equal(resposta.corpo.remetenteIdentidadeId, perfis.a.identidadeId);
    // Responder pela identidade errada é recusado (não é participante).
    assert.notEqual((await enviar(comoB, conversaA, "invasão")).status, 201);

    assert.deepEqual(await idsConversas(comoA), [conversaA]);
    assert.deepEqual(await idsConversas(comoB), [conversaB]);
  });

  it("visitante sem conta conversa com o perfil (regras de visitante de sempre)", async () => {
    const anonimo: Pessoa = { cookie: "", identidadeId: "", nomeExibicao: "", ip: "198.18.126.90" };
    const criado = await ctx.api(anonimo, "POST", "/visitantes", {});
    assert.ok(criado.statusCode < 300, criado.body);
    const visitante: Pessoa = { ...anonimo, cookie: String(criado.headers["set-cookie"]).split(";")[0] ?? "", identidadeId: (criado.json() as { identidadeId: string }).identidadeId };
    const conversa = await abrir(visitante, perfis.b.nomeUsuario);
    assert.equal((await enviar(visitante, conversa, "Sou visitante")).status, 201);
    assert.ok((await idsConversas(como(junior, perfis.b.identidadeId))).includes(conversa));
    assert.ok(!(await idsConversas(como(junior, perfis.a.identidadeId))).includes(conversa));
  });

  it("página pública /@usuario encontra o perfil", async () => {
    const publico = await chamar(null, "GET", `/publico/identidades/${perfis.a.nomeUsuario}`);
    assert.equal(publico.status, 200, JSON.stringify(publico.corpo));
    assert.equal(publico.corpo.nomeExibicao, perfis.a.nome);
  });
});
