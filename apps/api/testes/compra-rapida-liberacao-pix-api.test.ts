import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { alteracoesRecebimentoPix, capacidadesEmpresa, cobrancasPix, identidades, pedidos, recebimentosPixEmpresa, users } from "@jaa/banco/schema";
import { ID_TIPO_EMPRESA, compraRapidaPublicaSchema, empresaSchema, listaPedidosEmpresaSchema, pedidoCompraRapidaSchema, situacaoRecebimentoPixSchema, type Empresa, type VisitanteAtual } from "@jaa/contratos";
import { asc, eq, inArray } from "drizzle-orm";
import { consumirLimiteDeUso } from "../src/lib/limite-de-uso.js";
import { criarPixDireto } from "../src/features/pix/lib/pix-direto-banco.js";
import { pixDiretoIndisponivel, somenteParaEmpresas, type PixDireto } from "../src/features/pedidos/lib/pix-direto.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * LIBERAÇÃO GRADUAL do Pix direto (`COMPRA_RAPIDA_PIX_EMPRESAS`), FIM do modo demonstração e HISTÓRICO da
 * chave Pix, pela API real no banco descartável. Só a empresa liberada abre (com Pix REAL, nada de
 * demonstração); pedido simulado antigo continua marcado e nunca ganha cobrança; toda gravação e remoção
 * da chave deixa rastro só com o final da chave. Nenhuma chave real, nenhum pagamento.
 */
const PREFIXO = `lb${randomUUID().slice(0, 4)}`;
const IP = "198.18.252.";
let atual: PixDireto = pixDiretoIndisponivel;
const pixDireto: PixDireto = {
  empresaRecebe: (empresaId) => atual.empresaRecebe(empresaId),
  cobranca: (pedido) => atual.cobranca(pedido),
  liberadoPara: (empresaId) => atual.liberadoPara(empresaId),
};
const ctx = criarAmbienteIntegracao({ telefones: ["+5531987252001", "+5531987252002"], prefixoIp: IP, pixDireto });

let dona: Pessoa;
let estranho: Pessoa;
let liberada: Empresa;
let fechada: Empresa;
const produtoDe: Record<string, string> = {};
const usuariosVisitantes = new Set<string>();
let proximoIp = 10;
const CPF = "52998224725";

async function criarVisitante(empresa: Empresa): Promise<Pessoa> {
  const semSessao: Pessoa = { cookie: "", identidadeId: "", nomeExibicao: "Visitante", ip: `${IP}${proximoIp++}` };
  const resposta = await ctx.api(semSessao, "POST", "/visitantes", { compraRapidaEmpresaIdentidadeId: empresa.identidadeId });
  assert.equal(resposta.statusCode, 201, resposta.body);
  const cookie = resposta.cookies.find((c) => c.name === "better-auth.session_token");
  assert.ok(cookie);
  const visitante: VisitanteAtual = resposta.json();
  const [linha] = await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, visitante.identidadeId));
  if (linha?.usuarioId) usuariosVisitantes.add(linha.usuarioId);
  return { ...semSessao, cookie: `${cookie.name}=${cookie.value}`, identidadeId: visitante.identidadeId, nomeExibicao: visitante.nomeExibicao };
}

const comprar = (quem: Pessoa, empresa: Empresa) =>
  ctx.api(quem, "POST", "/pedidos/compra-rapida", { idCliente: randomUUID(), empresaIdentidadeId: empresa.identidadeId, itens: [{ produtoId: produtoDe[empresa.id] ?? "", quantidade: 2 }] });
const cadastrarPix = (quem: Pessoa, empresa: Empresa, chave = CPF) =>
  ctx.api(quem, "PUT", `/empresas/${empresa.id}/recebimento-pix`, { tipoChave: "cpf", chave, nomeRecebedor: "Lanchonete Teste", cidade: "Belo Horizonte" });

before(async () => {
  await ctx.iniciar();
  dona = await ctx.criarPessoa(0, `${PREFIXO}_dona`, "Dona");
  estranho = await ctx.criarPessoa(1, `${PREFIXO}_outro`, "Outra conta");
  const criar = async (nome: string, sufixo: string) => {
    const criada = await ctx.api(dona, "POST", "/empresas", { nome, nomeUsuario: `${PREFIXO}_${sufixo}`, slug: `${PREFIXO}-${sufixo}`, tipoEmpresaId: ID_TIPO_EMPRESA.lanchonete });
    assert.equal(criada.statusCode, 201, criada.body);
    const empresa = empresaSchema.parse(criada.json());
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${empresa.id}/capacidades/compra_rapida`, { ativa: true })).statusCode, 200);
    const novo = await ctx.api(dona, "POST", `/empresas/${empresa.id}/produtos`, { nome: "Pastel", precoCentavos: 1000 });
    assert.equal(novo.statusCode, 201, novo.body);
    produtoDe[empresa.id] = novo.json().id;
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${empresa.id}/produtos/${produtoDe[empresa.id]}/compra-rapida`, { ativa: true })).statusCode, 200);
    return empresa;
  };
  liberada = await criar("Lanchonete Liberada", "lib");
  fechada = await criar("Lanchonete Fechada", "fec");
  atual = somenteParaEmpresas(criarPixDireto(ctx.banco), [liberada.id]);
});

after(async () => {
  const ids = [...usuariosVisitantes];
  if (ids.length > 0) {
    const doVisitante = ctx.banco.select({ id: identidades.id }).from(identidades).where(inArray(identidades.usuarioId, ids));
    await ctx.banco.delete(pedidos).where(inArray(pedidos.clienteIdentidadeId, doVisitante));
    await ctx.banco.delete(identidades).where(inArray(identidades.usuarioId, ids));
    await ctx.banco.delete(users).where(inArray(users.id, ids));
  }
  for (const empresa of [liberada, fechada]) {
    if (!empresa) continue;
    await ctx.banco.delete(recebimentosPixEmpresa).where(eq(recebimentosPixEmpresa.empresaId, empresa.id));
    await ctx.banco.delete(capacidadesEmpresa).where(eq(capacidadesEmpresa.empresaId, empresa.id));
  }
  await ctx.encerrar();
});

describe("liberação gradual: só a empresa liberada, e só com a chave cadastrada", () => {
  it("sem chave: fechada, e a configuração diz quem já está liberado", async () => {
    assert.equal((await ctx.api(dona, "GET", `/publico/empresas/${liberada.identidadeId}/compra-rapida`)).statusCode, 404);
    const situacao = situacaoRecebimentoPixSchema.parse((await ctx.api(dona, "GET", `/empresas/${liberada.id}/recebimento-pix`)).json());
    assert.equal(situacao.liberado, true);
    const outra = situacaoRecebimentoPixSchema.parse((await ctx.api(dona, "GET", `/empresas/${fechada.id}/recebimento-pix`)).json());
    assert.equal(outra.liberado, false);
  });

  it("com chave: a liberada abre sem nenhuma marca de demonstração; a outra, com chave, continua fechada", async () => {
    assert.equal((await cadastrarPix(dona, liberada)).statusCode, 200);
    assert.equal((await cadastrarPix(dona, fechada)).statusCode, 200);
    const pagina = await ctx.api(dona, "GET", `/publico/empresas/${liberada.identidadeId}/compra-rapida`);
    assert.equal(pagina.statusCode, 200, pagina.body);
    assert.ok(!("demonstracao" in pagina.json()));
    compraRapidaPublicaSchema.parse(pagina.json());
    const outra = await ctx.api(dona, "GET", `/publico/empresas/${fechada.identidadeId}/compra-rapida`);
    assert.equal(outra.json().codigo, "COMPRA_RAPIDA_INDISPONIVEL");
    const visitante = await criarVisitante(liberada);
    assert.equal((await comprar(visitante, fechada)).statusCode, 409);
  });

  it("lista vazia = liberação geral; nada liberado com o Pix indisponível", () => {
    const base = criarPixDireto(ctx.banco);
    assert.equal(somenteParaEmpresas(base, []), base);
    assert.equal(somenteParaEmpresas(pixDiretoIndisponivel, [liberada.id]).liberadoPara(liberada.id), false);
  });
});

describe("pedido real: Pix de verdade, confirmação manual, nada simulado", () => {
  it("visitante pede e recebe o BR Code; a empresa confirma e entrega", async () => {
    const visitante = await criarVisitante(liberada);
    const criado = await comprar(visitante, liberada);
    assert.equal(criado.statusCode, 201, criado.body);
    const pedido = pedidoCompraRapidaSchema.parse(criado.json());
    assert.equal(pedido.simulado, undefined);
    assert.ok(pedido.cobrancaPix?.copiaECola.includes(CPF));
    assert.ok(pedido.cobrancaPix?.copiaECola.includes("540520.00"), "valor exato do pedido (2 × R$ 10,00)");
    const lista = listaPedidosEmpresaSchema.parse((await ctx.api(dona, "GET", `/empresas/${liberada.id}/pedidos?limite=10&compraRapida=sim`)).json());
    assert.equal(lista.pedidos.find((p) => p.id === pedido.id)?.simulado, undefined);
    assert.equal((await ctx.api(dona, "POST", `/empresas/${liberada.id}/pedidos/${pedido.id}/confirmar-pagamento`)).statusCode, 200);
    assert.equal((await ctx.api(dona, "POST", `/empresas/${liberada.id}/pedidos/${pedido.id}/avancar`, { statusAtual: "recebido" })).statusCode, 200);
    const final = pedidoCompraRapidaSchema.parse((await ctx.api(visitante, "GET", `/pedidos/compra-rapida/${pedido.id}`)).json());
    assert.equal(final.status, "entregue");
    assert.equal(final.cobrancaPix, null);
  });
});

describe("pedido simulado histórico (antigo modo demonstração)", () => {
  it("continua marcado, nunca ganha Pix, mesmo com a chave cadastrada, e pode ser concluído", async () => {
    const visitante = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(visitante, liberada)).json());
    // Como a migration 0085 deixou os da demonstração: sem cobrança congelada e marcados.
    await ctx.banco.delete(cobrancasPix).where(eq(cobrancasPix.pedidoId, pedido.id));
    await ctx.banco.update(pedidos).set({ simulado: true }).where(eq(pedidos.id, pedido.id));

    const lido = pedidoCompraRapidaSchema.parse((await ctx.api(visitante, "GET", `/pedidos/compra-rapida/${pedido.id}`)).json());
    assert.equal(lido.simulado, true);
    assert.equal(lido.cobrancaPix, null);
    assert.equal((await ctx.banco.select().from(cobrancasPix).where(eq(cobrancasPix.pedidoId, pedido.id))).length, 0);
    const lista = listaPedidosEmpresaSchema.parse((await ctx.api(dona, "GET", `/empresas/${liberada.id}/pedidos?limite=10&compraRapida=sim`)).json());
    assert.equal(lista.pedidos.find((p) => p.id === pedido.id)?.simulado, true);
    assert.equal((await ctx.api(dona, "POST", `/empresas/${liberada.id}/pedidos/${pedido.id}/confirmar-pagamento`)).statusCode, 200);
  });
});

describe("histórico da chave Pix (só o final) e permissões", () => {
  it("cadastrar, alterar e remover deixam rastro, sem a chave inteira; estranho não altera", async () => {
    assert.equal((await cadastrarPix(estranho, liberada, "11144477735")).statusCode, 404);
    assert.equal((await cadastrarPix(dona, liberada, "11144477735")).statusCode, 200);
    assert.equal((await ctx.api(estranho, "DELETE", `/empresas/${liberada.id}/recebimento-pix`)).statusCode, 404);
    assert.equal((await ctx.api(dona, "DELETE", `/empresas/${liberada.id}/recebimento-pix`)).statusCode, 200);
    const historico = await ctx.banco.select().from(alteracoesRecebimentoPix).where(eq(alteracoesRecebimentoPix.empresaId, liberada.id)).orderBy(asc(alteracoesRecebimentoPix.criadoEm), asc(alteracoesRecebimentoPix.id));
    assert.deepEqual(historico.map((h) => [h.acao, h.finalChave]), [["cadastrada", "4725"], ["alterada", "7735"], ["removida", "7735"]]);
    assert.ok(historico.every((h) => h.usuarioId === historico[0]?.usuarioId && h.usuarioId !== null));
  });
});

describe("contra abuso", () => {
  it("um IP que já criou muitos pedidos na empresa leva 429", async () => {
    assert.equal((await cadastrarPix(dona, liberada)).statusCode, 200);
    const visitante = await criarVisitante(liberada);
    for (let i = 0; i < 120; i++) await consumirLimiteDeUso(ctx.banco, `compra-rapida-ip:${liberada.id}:${visitante.ip}`, { janelaSegundos: 3600, maximo: 120 });
    assert.equal((await comprar(visitante, liberada)).statusCode, 429);
  });
});
