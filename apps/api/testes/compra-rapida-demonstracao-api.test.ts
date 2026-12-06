import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { capacidadesEmpresa, cobrancasPix, identidades, pedidos, users } from "@jaa/banco/schema";
import { ID_TIPO_EMPRESA, compraRapidaPublicaSchema, empresaSchema, listaPedidosEmpresaSchema, pedidoCompraRapidaSchema, type Empresa, type VisitanteAtual } from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { consumirLimiteDeUso } from "../src/lib/limite-de-uso.js";
import { comDemonstracoes, pixDiretoIndisponivel, type PixDireto } from "../src/features/pedidos/lib/pix-direto.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * MODO DEMONSTRAÇÃO da Compra Rápida (`COMPRA_RAPIDA_DEMONSTRACOES`): com o Pix direto INDISPONÍVEL (o
 * estado de produção), só a empresa listada abre a Compra Rápida, sem chave Pix e sem cobrança; a
 * outra, com a mesma capacidade, continua fechada. Fluxo completo: visitante → pedido → confirmação
 * manual pela empresa → entrega, tudo marcado como demonstração.
 */
const PREFIXO = `dm${randomUUID().slice(0, 4)}`;
const IP = "198.18.251.";
// A lista de demonstrações só é conhecida depois de criar a empresa: a fronteira delega à atual.
let atual: PixDireto = pixDiretoIndisponivel;
const pixDireto: PixDireto = {
  empresaRecebe: (empresaId) => atual.empresaRecebe(empresaId),
  cobranca: (pedido) => atual.cobranca(pedido),
  demonstracao: (empresaId) => atual.demonstracao(empresaId),
};
const ctx = criarAmbienteIntegracao({ telefones: ["+5531987251001", "+5531987251002"], prefixoIp: IP, pixDireto });

let dona: Pessoa;
let demonstracao: Empresa;
let real: Empresa;
const produtoDe: Record<string, string> = {};
const usuariosVisitantes = new Set<string>();
let proximoIp = 10;

async function criarVisitante(empresa: Empresa): Promise<Pessoa | number> {
  const semSessao: Pessoa = { cookie: "", identidadeId: "", nomeExibicao: "Visitante", ip: `${IP}${proximoIp++}` };
  const resposta = await ctx.api(semSessao, "POST", "/visitantes", { compraRapidaEmpresaIdentidadeId: empresa.identidadeId });
  if (resposta.statusCode !== 201) return resposta.statusCode;
  const cookie = resposta.cookies.find((c) => c.name === "better-auth.session_token");
  assert.ok(cookie);
  const visitante: VisitanteAtual = resposta.json();
  const [linha] = await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, visitante.identidadeId));
  if (linha?.usuarioId) usuariosVisitantes.add(linha.usuarioId);
  return { ...semSessao, cookie: `${cookie.name}=${cookie.value}`, identidadeId: visitante.identidadeId, nomeExibicao: visitante.nomeExibicao };
}

const comprar = (quem: Pessoa, empresa: Empresa) =>
  ctx.api(quem, "POST", "/pedidos/compra-rapida", { idCliente: randomUUID(), empresaIdentidadeId: empresa.identidadeId, itens: [{ produtoId: produtoDe[empresa.id] ?? "", quantidade: 2 }] });

before(async () => {
  await ctx.iniciar();
  dona = await ctx.criarPessoa(0, `${PREFIXO}_dona`, "Dona");
  const criar = async (nome: string, sufixo: string) => {
    const criada = await ctx.api(dona, "POST", "/empresas", { nome, nomeUsuario: `${PREFIXO}_${sufixo}`, slug: `${PREFIXO}-${sufixo}`, tipoEmpresaId: ID_TIPO_EMPRESA.lanchonete });
    assert.equal(criada.statusCode, 201, criada.body);
    const empresa = empresaSchema.parse(criada.json());
    const ligada = await ctx.api(dona, "PUT", `/empresas/${empresa.id}/capacidades/compra_rapida`, { ativa: true });
    assert.equal(ligada.statusCode, 200, ligada.body);
    const novo = await ctx.api(dona, "POST", `/empresas/${empresa.id}/produtos`, { nome: "Pastel", precoCentavos: 1000 });
    assert.equal(novo.statusCode, 201, novo.body);
    produtoDe[empresa.id] = novo.json().id;
    const marcado = await ctx.api(dona, "PUT", `/empresas/${empresa.id}/produtos/${produtoDe[empresa.id]}/compra-rapida`, { ativa: true });
    assert.equal(marcado.statusCode, 200, marcado.body);
    return empresa;
  };
  demonstracao = await criar("Lanchonete Demo", "demo");
  real = await criar("Lanchonete Real", "real");
  atual = comDemonstracoes(pixDiretoIndisponivel, [demonstracao.id]);
});

after(async () => {
  const ids = [...usuariosVisitantes];
  if (ids.length > 0) {
    const doVisitante = ctx.banco.select({ id: identidades.id }).from(identidades).where(inArray(identidades.usuarioId, ids));
    await ctx.banco.delete(pedidos).where(inArray(pedidos.clienteIdentidadeId, doVisitante));
    await ctx.banco.delete(identidades).where(inArray(identidades.usuarioId, ids));
    await ctx.banco.delete(users).where(inArray(users.id, ids));
  }
  for (const empresa of [demonstracao, real]) if (empresa) await ctx.banco.delete(capacidadesEmpresa).where(eq(capacidadesEmpresa.empresaId, empresa.id));
  await ctx.encerrar();
});

describe("só as empresas listadas abrem, sem Pix", () => {
  it("a demonstração abre marcada; a outra empresa, com a mesma capacidade, continua fechada", async () => {
    const pagina = await ctx.api(dona, "GET", `/publico/empresas/${demonstracao.identidadeId}/compra-rapida`);
    assert.equal(pagina.statusCode, 200, pagina.body);
    const publica = compraRapidaPublicaSchema.parse(pagina.json());
    assert.equal(publica.demonstracao, true);
    assert.equal(publica.produtos.length, 1);

    const fechada = await ctx.api(dona, "GET", `/publico/empresas/${real.identidadeId}/compra-rapida`);
    assert.equal(fechada.statusCode, 404);
    assert.equal(fechada.json().codigo, "COMPRA_RAPIDA_INDISPONIVEL");
  });

  it("a fronteira nunca dá cobrança à demonstração", async () => {
    const pix = comDemonstracoes({ empresaRecebe: async () => true, cobranca: async () => ({ copiaECola: "PIX-REAL" }), demonstracao: () => false }, ["e1"]);
    assert.equal(await pix.cobranca({ empresaId: "e1", pedidoId: "p", numero: 1, totalCentavos: 100 }), null);
    assert.deepEqual(await pix.cobranca({ empresaId: "e2", pedidoId: "p", numero: 1, totalCentavos: 100 }), { copiaECola: "PIX-REAL" });
    assert.equal(pix.demonstracao("e1"), true);
    assert.equal(pix.demonstracao("e2"), false);
  });
});

describe("fluxo completo, sem conta", () => {
  it("visitante pede, a empresa confirma o pagamento simulado e entrega; tudo marcado, nenhum Pix gerado", async () => {
    const visitante = await criarVisitante(demonstracao);
    assert.ok(typeof visitante !== "number", `visitante recusado: ${String(visitante)}`);

    const criado = await comprar(visitante, demonstracao);
    assert.equal(criado.statusCode, 201, criado.body);
    const pedido = pedidoCompraRapidaSchema.parse(criado.json());
    assert.equal(pedido.demonstracao, true);
    assert.equal(pedido.cobrancaPix, null);
    assert.equal((await ctx.banco.select().from(cobrancasPix).where(eq(cobrancasPix.pedidoId, pedido.id))).length, 0);

    const lido = pedidoCompraRapidaSchema.parse((await ctx.api(visitante, "GET", `/pedidos/compra-rapida/${pedido.id}`)).json());
    assert.equal(lido.demonstracao, true);

    const lista = listaPedidosEmpresaSchema.parse((await ctx.api(dona, "GET", `/empresas/${demonstracao.id}/pedidos?limite=10&compraRapida=sim`)).json());
    assert.equal(lista.demonstracao, true);
    assert.ok(lista.pedidos.some((p) => p.id === pedido.id));
    const listaReal = listaPedidosEmpresaSchema.parse((await ctx.api(dona, "GET", `/empresas/${real.id}/pedidos?limite=10`)).json());
    assert.equal(listaReal.demonstracao, undefined);

    const confirmado = await ctx.api(dona, "POST", `/empresas/${demonstracao.id}/pedidos/${pedido.id}/confirmar-pagamento`);
    assert.equal(confirmado.statusCode, 200, confirmado.body);
    const entregue = await ctx.api(dona, "POST", `/empresas/${demonstracao.id}/pedidos/${pedido.id}/avancar`, { statusAtual: "recebido" });
    assert.equal(entregue.statusCode, 200, entregue.body);
    const final = pedidoCompraRapidaSchema.parse((await ctx.api(visitante, "GET", `/pedidos/compra-rapida/${pedido.id}`)).json());
    assert.equal(final.status, "entregue");
    assert.ok(final.pagamentoConfirmadoEm);
    assert.equal(final.numero, pedido.numero);
  });

  it("um IP que já criou muitos pedidos de demonstração leva 429", async () => {
    const visitante = await criarVisitante(demonstracao);
    assert.ok(typeof visitante !== "number");
    for (let i = 0; i < 40; i++) await consumirLimiteDeUso(ctx.banco, `compra-rapida-demonstracao:${demonstracao.id}:${visitante.ip}`, { janelaSegundos: 3600, maximo: 40 });
    const recusado = await comprar(visitante, demonstracao);
    assert.equal(recusado.statusCode, 429, recusado.body);
  });
});
