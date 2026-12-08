import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { capacidadesEmpresa, gruposOpcoesProduto, identidades, identidadesVisitantes, participantesConversa, pedidos, users } from "@jaa/banco/schema";
import {
  EVENTO_PEDIDO_STATUS_ATUALIZADO,
  ID_TIPO_EMPRESA,
  compraRapidaPublicaSchema,
  empresaSchema,
  listaPedidosCompraRapidaSchema,
  pedidoCompraRapidaSchema,
  type Empresa,
  type EventoPedidoStatusAtualizado,
  type VisitanteAtual,
} from "@jaa/contratos";
import { and, eq, inArray, sql } from "drizzle-orm";
import { expirarVisitantes } from "../src/features/visitantes/casos-de-uso/expirar-visitantes.js";
import type { PixDireto } from "../src/features/pedidos/lib/pix-direto.js";
import { aguardarAte, coletar, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * COMPRA RÁPIDA — RETIRADA NO LOCAL, pela API de verdade (banco descartável, Pix direto FAKE).
 * Dona tem a "Pastelaria" (Lanchonete que LIGOU a capacidade e desligou a entrega: vende só pelo balcão) e a
 * "Pizzaria" (sem a capacidade). Visitantes compram sem
 * conta; a empresa confirma o pagamento e entrega. O pedido da conversa continua exigindo conta.
 */
const PREFIXO = `cr${randomUUID().slice(0, 4)}`;
const TELEFONES = ["+5531987191001", "+5531987191002", "+5531987191003"];

// Pix FAKE controlado pelo teste: "ligado" = a empresa recebe Pix direto e a cobrança tem um código.
let pixLigado = false;
const pixDireto: PixDireto = {
  empresaRecebe: async () => pixLigado,
  cobranca: async ({ numero, totalCentavos }) => (pixLigado ? { copiaECola: `PIX-FAKE-${numero}-${totalCentavos}` } : null),
  liberadoPara: () => true,
};
const ctx = criarAmbienteIntegracao({ telefones: TELEFONES, prefixoIp: "198.18.191.", pixDireto });

let dona: Pessoa;
let contaExistente: Pessoa;
let pastelaria: Empresa;
let pizzaria: Empresa;
const produto: Record<"carne" | "queijo" | "caldo" | "montado" | "adicionais" | "fora", string> = {} as never;
let capacidadesNaCriacao: string[] = [];
const usuariosVisitantes = new Set<string>();
let ipVisitante = 10;

async function criarVisitante(opcoes: { ip?: string; compraRapida?: boolean } = {}): Promise<Pessoa> {
  const ip = opcoes.ip ?? `198.18.191.${ipVisitante++}`;
  const semSessao: Pessoa = { cookie: "", identidadeId: "", nomeExibicao: "Visitante", ip };
  const resposta = await ctx.api(semSessao, "POST", "/visitantes", opcoes.compraRapida === false ? {} : { compraRapidaEmpresaIdentidadeId: pastelaria.identidadeId });
  if (resposta.statusCode !== 201) return { ...semSessao, identidadeId: `falhou:${resposta.statusCode}` };
  const cookie = resposta.cookies.find((c) => c.name === "better-auth.session_token");
  assert.ok(cookie);
  const visitante: VisitanteAtual = resposta.json();
  const [linha] = await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, visitante.identidadeId));
  if (linha?.usuarioId) usuariosVisitantes.add(linha.usuarioId);
  return { cookie: `${cookie.name}=${cookie.value}`, identidadeId: visitante.identidadeId, nomeExibicao: visitante.nomeExibicao, ip };
}

const comprar = (quem: Pessoa, itens: Array<{ produtoId: string; quantidade: number }>, idCliente = randomUUID(), empresa = pastelaria) =>
  ctx.api(quem, "POST", "/pedidos/compra-rapida", { idCliente, empresaIdentidadeId: empresa.identidadeId, itens });

// O Drizzle embrulha o erro do PostgreSQL: a constraint que recusou vem em `cause`.
const porConstraint = (nome: string) => (erro: { cause?: { constraint?: string } }) => erro.cause?.constraint === nome;

const listaDaEmpresa = async (extra = "") => (await ctx.api(dona, "GET", `/empresas/${pastelaria.id}/pedidos?limite=50${extra}`)).json();

before(async () => {
  await ctx.iniciar();
  dona = await ctx.criarPessoa(0, `${PREFIXO}_dona`, "Dona");
  contaExistente = await ctx.criarPessoa(1, `${PREFIXO}_cliente`, "Cliente com conta");

  const criada = await ctx.api(dona, "POST", "/empresas", { nome: "Pastelaria", nomeUsuario: `${PREFIXO}_pastel`, slug: `${PREFIXO}-pastel`, tipoEmpresaId: ID_TIPO_EMPRESA.lanchonete });
  assert.equal(criada.statusCode, 201, criada.body);
  pastelaria = empresaSchema.parse(criada.json());
  capacidadesNaCriacao = [...pastelaria.capacidades];
  // Recurso desligado por padrão: a empresa liga em Perfil → Recursos e pode deixar só ela.
  const ligada = await ctx.api(dona, "PUT", `/empresas/${pastelaria.id}/capacidades/compra_rapida`, { ativa: true });
  assert.equal(ligada.statusCode, 200, ligada.body);
  const semEntrega = await ctx.api(dona, "PUT", `/empresas/${pastelaria.id}/capacidades/entrega`, { ativa: false });
  assert.equal(semEntrega.statusCode, 200, semEntrega.body);
  pastelaria = empresaSchema.parse(semEntrega.json());
  const outra = await ctx.api(dona, "POST", "/empresas", { nome: "Pizzaria", nomeUsuario: `${PREFIXO}_pizza`, slug: `${PREFIXO}-pizza`, tipoEmpresaId: ID_TIPO_EMPRESA.pizzaria });
  assert.equal(outra.statusCode, 201, outra.body);
  pizzaria = empresaSchema.parse(outra.json());

  const novo = async (empresa: Empresa, nome: string, precoCentavos: number) => {
    const resposta = await ctx.api(dona, "POST", `/empresas/${empresa.id}/produtos`, { nome, precoCentavos });
    assert.equal(resposta.statusCode, 201, resposta.body);
    return resposta.json().id as string;
  };
  produto.carne = await novo(pastelaria, "Pastel de carne", 1000);
  produto.queijo = await novo(pastelaria, "Pastel de queijo", 1000);
  produto.caldo = await novo(pastelaria, "Caldo de cana", 500);
  produto.montado = await novo(pastelaria, "Pastel montado", 1500);
  produto.adicionais = await novo(pastelaria, "Pastel com adicionais", 1300);
  produto.fora = await novo(pastelaria, "Pastel do dia", 1200);
  // "Monte o seu": escolha OBRIGATÓRIA de opções — não cabe na Compra Rápida.
  await ctx.banco.insert(gruposOpcoesProduto).values({ empresaId: pastelaria.id, produtoId: produto.montado, nome: "Recheio", minimoEscolhas: 1, maximoEscolhas: 1 });
  // Montagem OPCIONAL (adicionais) também não cabe: na Compra Rápida comprar é só a quantidade.
  await ctx.banco.insert(gruposOpcoesProduto).values({ empresaId: pastelaria.id, produtoId: produto.adicionais, nome: "Adicionais", minimoEscolhas: 0, maximoEscolhas: 3 });
});

after(async () => {
  const ids = [...usuariosVisitantes];
  if (ids.length > 0) {
    const doVisitante = ctx.banco.select({ id: identidades.id }).from(identidades).where(inArray(identidades.usuarioId, ids));
    await ctx.banco.delete(pedidos).where(inArray(pedidos.clienteIdentidadeId, doVisitante));
    await ctx.banco.delete(participantesConversa).where(inArray(participantesConversa.identidadeId, doVisitante));
    await ctx.banco.delete(identidades).where(inArray(identidades.usuarioId, ids));
    await ctx.banco.delete(users).where(inArray(users.id, ids));
  }
  for (const empresa of [pastelaria, pizzaria]) if (empresa) await ctx.banco.delete(capacidadesEmpresa).where(eq(capacidadesEmpresa.empresaId, empresa.id));
  await ctx.encerrar();
});

describe("capacidade (nunca tipo de empresa)", () => {
  it("nasce desligada; ligada, a empresa pode vender SÓ por ela, sem entrega nem retirada tradicional", () => {
    assert.ok(!capacidadesNaCriacao.includes("compra_rapida"));
    assert.ok(pastelaria.capacidades.includes("compra_rapida") && pastelaria.capacidades.includes("pedidos"));
    assert.ok(!pastelaria.capacidades.includes("retirada") && !pastelaria.capacidades.includes("entrega"));
  });

  it("a conversa não oferece carrinho a quem vende só pelo balcão", async () => {
    const recursos = await ctx.api(contaExistente, "GET", `/publico/empresas/${pastelaria.identidadeId}/recursos`);
    assert.equal(recursos.statusCode, 200, recursos.body);
    assert.equal(recursos.json().pedidos, false);
  });

  it("combina com retirada e entrega; desligar a retirada não esbarra na Compra Rápida", async () => {
    const pizzariaRetirada = await ctx.api(dona, "PUT", `/empresas/${pizzaria.id}/capacidades/retirada`, { ativa: true });
    assert.equal(pizzariaRetirada.statusCode, 200, pizzariaRetirada.body);
    const comCompra = await ctx.api(dona, "PUT", `/empresas/${pizzaria.id}/capacidades/compra_rapida`, { ativa: true });
    assert.equal(comCompra.statusCode, 200, comCompra.body);
    assert.ok(["entrega", "retirada", "compra_rapida"].every((canal) => empresaSchema.parse(comCompra.json()).capacidades.includes(canal as never)));
    const semRetirada = await ctx.api(dona, "PUT", `/empresas/${pizzaria.id}/capacidades/retirada`, { ativa: false });
    assert.equal(semRetirada.statusCode, 200, semRetirada.body);
    const desfeita = await ctx.api(dona, "PUT", `/empresas/${pizzaria.id}/capacidades/compra_rapida`, { ativa: false });
    assert.equal(desfeita.statusCode, 200, desfeita.body);
    pizzaria = empresaSchema.parse(desfeita.json());
    assert.ok(!pizzaria.capacidades.includes("compra_rapida") && pizzaria.capacidades.includes("entrega"));
  });

  it("o banco recusa pedidos sem canal: a Compra Rápida é o único canal da Pastelaria", async () => {
    await assert.rejects(
      ctx.banco.delete(capacidadesEmpresa).where(and(eq(capacidadesEmpresa.empresaId, pastelaria.id), eq(capacidadesEmpresa.capacidade, "compra_rapida"))),
      porConstraint("capacidades_empresa_dependencias"),
    );
  });
});

describe("produtos da Compra Rápida (escolha da empresa)", () => {
  it("nenhum produto entra sozinho; a empresa marca; produto com montagem (obrigatória ou não) é recusado", async () => {
    const lista = await ctx.api(dona, "GET", `/empresas/${pastelaria.id}/produtos?limite=50`);
    assert.equal(lista.statusCode, 200, lista.body);
    assert.ok((lista.json().produtos as Array<{ compraRapida?: boolean }>).every((item) => item.compraRapida === false));
    for (const id of [produto.carne, produto.queijo, produto.caldo, produto.fora]) {
      const resposta = await ctx.api(dona, "PUT", `/empresas/${pastelaria.id}/produtos/${id}/compra-rapida`, { ativa: true });
      assert.equal(resposta.statusCode, 200, resposta.body);
      assert.equal(resposta.json().compraRapida, true);
    }
    for (const id of [produto.montado, produto.adicionais]) {
      const recusado = await ctx.api(dona, "PUT", `/empresas/${pastelaria.id}/produtos/${id}/compra-rapida`, { ativa: true });
      assert.equal(recusado.statusCode, 409, recusado.body);
      assert.equal(recusado.json().codigo, "PRODUTO_COM_MONTAGEM");
    }
    // Fora do balcão: marcado e depois desmarcado.
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${pastelaria.id}/produtos/${produto.fora}/compra-rapida`, { ativa: false })).json().compraRapida, false);
  });

  it("empresa sem a capacidade não tem a operação (404)", async () => {
    const pizza = await ctx.api(dona, "POST", `/empresas/${pizzaria.id}/produtos`, { nome: "Pizza", precoCentavos: 4000 });
    const resposta = await ctx.api(dona, "PUT", `/empresas/${pizzaria.id}/produtos/${pizza.json().id}/compra-rapida`, { ativa: true });
    assert.equal(resposta.statusCode, 404, resposta.body);
  });
});

describe("sem Pix direto a Compra Rápida fica fechada", () => {
  it("a página pública responde 404 e a criação é recusada", async () => {
    pixLigado = false;
    assert.equal((await ctx.api(null, "GET", `/publico/empresas/${pastelaria.identidadeId}/compra-rapida`)).statusCode, 404);
    const resposta = await comprar(contaExistente, [{ produtoId: produto.carne, quantidade: 1 }]);
    assert.equal(resposta.statusCode, 409, resposta.body);
    assert.equal(resposta.json().codigo, "COMPRA_RAPIDA_INDISPONIVEL");
  });
});

describe("compra como visitante", () => {
  let visitante: Pessoa;
  let outroVisitante: Pessoa;
  let pedidoId = "";

  before(async () => {
    pixLigado = true;
    visitante = await criarVisitante();
    outroVisitante = await criarVisitante();
  });

  it("a página pública mostra só os produtos marcados, à venda e sem montagem", async () => {
    const resposta = await ctx.api(null, "GET", `/publico/empresas/${pastelaria.identidadeId}/compra-rapida`);
    assert.equal(resposta.statusCode, 200, resposta.body);
    const publica = compraRapidaPublicaSchema.parse(resposta.json());
    assert.deepEqual(publica.produtos.map((item) => item.nome).sort(), ["Caldo de cana", "Pastel de carne", "Pastel de queijo"]);
    assert.equal(publica.empresa.nomeUsuario, `${PREFIXO}_pastel`);
    // A Pizzaria não tem a modalidade: indistinguível de inexistente.
    assert.equal((await ctx.api(null, "GET", `/publico/empresas/${pizzaria.identidadeId}/compra-rapida`)).statusCode, 404);
  });

  it("cria o pedido com número, total do SERVIDOR, aguardando pagamento e o Pix da cobrança", async () => {
    const idCliente = randomUUID();
    const resposta = await comprar(visitante, [{ produtoId: produto.carne, quantidade: 1 }, { produtoId: produto.caldo, quantidade: 1 }], idCliente);
    assert.equal(resposta.statusCode, 201, resposta.body);
    const pedido = pedidoCompraRapidaSchema.parse(resposta.json());
    pedidoId = pedido.id;
    assert.equal(pedido.totalCentavos, 1500);
    assert.equal(pedido.status, "recebido");
    assert.equal(pedido.pagamentoConfirmadoEm, null);
    assert.equal(pedido.cobrancaPix?.copiaECola, `PIX-FAKE-${pedido.numero}-1500`);

    const [linha] = await ctx.banco.select().from(pedidos).where(eq(pedidos.id, pedido.id));
    assert.deepEqual([linha?.origem, linha?.modalidade, linha?.formaPagamentoNaEntrega, linha?.conversaId], ["compra_rapida", "retirada", "pix", null]);

    // Repetir a MESMA tentativa devolve o mesmo pedido; a mesma chave com outro conteúdo é recusada.
    const repetida = await comprar(visitante, [{ produtoId: produto.caldo, quantidade: 1 }, { produtoId: produto.carne, quantidade: 1 }], idCliente);
    assert.equal(repetida.statusCode, 200, repetida.body);
    assert.equal(repetida.json().id, pedido.id);
    const outra = await comprar(visitante, [{ produtoId: produto.carne, quantidade: 2 }], idCliente);
    assert.equal(outra.statusCode, 409, outra.body);
    assert.equal(outra.json().codigo, "ID_CLIENTE_REUTILIZADO");
  });

  it("recusa produto não marcado, com montagem, de outra empresa ou repetido", async () => {
    for (const itens of [[{ produtoId: produto.fora, quantidade: 1 }], [{ produtoId: produto.montado, quantidade: 1 }]]) {
      const resposta = await comprar(visitante, itens);
      assert.equal(resposta.statusCode, 409, resposta.body);
      assert.equal(resposta.json().codigo, "ITENS_INVALIDOS");
    }
    const repetido = await comprar(visitante, [{ produtoId: produto.carne, quantidade: 1 }, { produtoId: produto.carne, quantidade: 1 }]);
    assert.equal(repetido.statusCode, 400, repetido.body);
  });

  it("a exceção é SÓ da Compra Rápida: o pedido da conversa continua exigindo conta", async () => {
    const resposta = await ctx.api(visitante, "POST", "/pedidos", {
      idCliente: randomUUID(),
      empresaIdentidadeId: pastelaria.identidadeId,
      conversaId: randomUUID(),
      modalidade: "retirada",
      itens: [{ produtoId: produto.carne, quantidade: 1 }],
      pagamento: { forma: "cartao" },
    });
    assert.equal(resposta.statusCode, 403, resposta.body);
    assert.equal(resposta.json().codigo, "CONTA_NECESSARIA");
  });

  it("só o próprio cliente vê o pedido", async () => {
    assert.equal((await ctx.api(visitante, "GET", `/pedidos/compra-rapida/${pedidoId}`)).statusCode, 200);
    assert.equal((await ctx.api(outroVisitante, "GET", `/pedidos/compra-rapida/${pedidoId}`)).statusCode, 404);
    assert.equal((await ctx.api(contaExistente, "GET", `/pedidos/compra-rapida/${pedidoId}`)).statusCode, 404);
    const minha = listaPedidosCompraRapidaSchema.parse((await ctx.api(visitante, "GET", `/pedidos/compra-rapida?empresaIdentidadeId=${pastelaria.identidadeId}`)).json());
    assert.deepEqual(
      minha.pedidos.map((item) => item.id),
      [pedidoId],
    );
    const doOutro = listaPedidosCompraRapidaSchema.parse((await ctx.api(outroVisitante, "GET", `/pedidos/compra-rapida?empresaIdentidadeId=${pastelaria.identidadeId}`)).json());
    assert.equal(doOutro.pedidos.length, 0);
  });

  it("a lista da empresa só traz a Compra Rápida para quem a pede (o APK em uso não a conhece)", async () => {
    assert.equal(
      (await listaDaEmpresa()).pedidos.some((item: { id: string }) => item.id === pedidoId),
      false,
    );
    const nova = await listaDaEmpresa("&compraRapida=sim");
    const linha = nova.pedidos.find((item: { id: string }) => item.id === pedidoId);
    assert.deepEqual([linha?.origem, linha?.formaPagamentoNaEntrega, linha?.pagamentoConfirmadoEm], ["compra_rapida", "pix", null]);
  });

  it("entregar antes de confirmar o pagamento é recusado (API e banco)", async () => {
    const resposta = await ctx.api(dona, "POST", `/empresas/${pastelaria.id}/pedidos/${pedidoId}/avancar`, { statusAtual: "recebido" });
    assert.equal(resposta.statusCode, 409, resposta.body);
    assert.equal(resposta.json().codigo, "PAGAMENTO_NAO_CONFIRMADO");
    await assert.rejects(ctx.banco.update(pedidos).set({ status: "entregue" }).where(eq(pedidos.id, pedidoId)), porConstraint("pedidos_compra_rapida_entregue_pago"));
  });

  it("a empresa confirma o pagamento: o cliente recebe em tempo real; confirmar de novo não muda nada", async () => {
    const socket = await ctx.conectar(visitante);
    const recebidos = coletar<EventoPedidoStatusAtualizado>(socket, EVENTO_PEDIDO_STATUS_ATUALIZADO);

    const confirmado = await ctx.api(dona, "POST", `/empresas/${pastelaria.id}/pedidos/${pedidoId}/confirmar-pagamento`);
    assert.equal(confirmado.statusCode, 200, confirmado.body);
    const quando = confirmado.json().pagamentoConfirmadoEm;
    assert.ok(quando);
    await aguardarAte(() => recebidos.some((evento) => evento.pedido.id === pedidoId && evento.pedido.pagamentoConfirmadoEm));

    const [auditoria] = await ctx.banco.select({ por: pedidos.pagamentoConfirmadoPorUsuarioId }).from(pedidos).where(eq(pedidos.id, pedidoId));
    assert.ok(auditoria?.por, "quem confirmou fica registrado");
    // O cliente nunca vê quem confirmou; vê só que foi confirmado, sem cobrança Pix pendente.
    const visto = pedidoCompraRapidaSchema.parse((await ctx.api(visitante, "GET", `/pedidos/compra-rapida/${pedidoId}`)).json());
    assert.equal(visto.pagamentoConfirmadoEm, quando);
    assert.equal(visto.cobrancaPix, null);

    const denovo = await ctx.api(dona, "POST", `/empresas/${pastelaria.id}/pedidos/${pedidoId}/confirmar-pagamento`);
    assert.equal(denovo.statusCode, 200, denovo.body);
    assert.equal(denovo.json().pagamentoConfirmadoEm, quando);
    await assert.rejects(ctx.banco.update(pedidos).set({ pagamentoConfirmadoEm: null }).where(eq(pedidos.id, pedidoId)), porConstraint("pedidos_pagamento_confirmado_imutavel"));
  });

  it("entregar: recebido → entregue, sem preparação nem 'pronto'", async () => {
    const resposta = await ctx.api(dona, "POST", `/empresas/${pastelaria.id}/pedidos/${pedidoId}/avancar`, { statusAtual: "recebido" });
    assert.equal(resposta.statusCode, 200, resposta.body);
    assert.equal(resposta.json().status, "entregue");
    assert.deepEqual(
      resposta.json().historico.map((evento: { status: string }) => evento.status),
      ["recebido", "entregue"],
    );
  });

  it("abandonado: a empresa cancela com motivo; pedido cancelado não recebe confirmação", async () => {
    const criado = await comprar(outroVisitante, [{ produtoId: produto.queijo, quantidade: 2 }]);
    assert.equal(criado.statusCode, 201, criado.body);
    const id = criado.json().id;
    const cancelado = await ctx.api(dona, "POST", `/empresas/${pastelaria.id}/pedidos/${id}/cancelar`, { statusAtual: "recebido", motivo: "Pagamento não identificado" });
    assert.equal(cancelado.statusCode, 200, cancelado.body);
    const tarde = await ctx.api(dona, "POST", `/empresas/${pastelaria.id}/pedidos/${id}/confirmar-pagamento`);
    assert.equal(tarde.statusCode, 409, tarde.body);
  });

  it("limite de pedidos aguardando pagamento por identidade", async () => {
    const apressado = await criarVisitante();
    for (let vez = 0; vez < 3; vez++) assert.equal((await comprar(apressado, [{ produtoId: produto.caldo, quantidade: 1 }])).statusCode, 201);
    const quarto = await comprar(apressado, [{ produtoId: produto.caldo, quantidade: 1 }]);
    assert.equal(quarto.statusCode, 409, quarto.body);
    assert.equal(quarto.json().codigo, "LIMITE_DE_PEDIDOS_ATINGIDO");
  });

  it("a confirmação de outra empresa não alcança o pedido (404)", async () => {
    const resposta = await ctx.api(dona, "POST", `/empresas/${pizzaria.id}/pedidos/${pedidoId}/confirmar-pagamento`);
    assert.equal(resposta.statusCode, 404, resposta.body);
  });

  it("balcão: confirmar pagamento e concluir num toque — entregue, quem confirmou registrado, cliente avisado; repetir não muda nada", async () => {
    const cliente = await criarVisitante();
    const criado = await comprar(cliente, [{ produtoId: produto.carne, quantidade: 1 }]);
    assert.equal(criado.statusCode, 201, criado.body);
    const id = criado.json().id;
    const socket = await ctx.conectar(cliente);
    const recebidos = coletar<EventoPedidoStatusAtualizado>(socket, EVENTO_PEDIDO_STATUS_ATUALIZADO);

    const concluido = await ctx.api(dona, "POST", `/empresas/${pastelaria.id}/pedidos/${id}/confirmar-pagamento-e-concluir`);
    assert.equal(concluido.statusCode, 200, concluido.body);
    const corpo = concluido.json();
    assert.equal(corpo.status, "entregue");
    assert.ok(corpo.pagamentoConfirmadoEm);
    assert.deepEqual(
      corpo.historico.map((evento: { status: string }) => evento.status),
      ["recebido", "entregue"],
    );
    const [auditoria] = await ctx.banco.select({ por: pedidos.pagamentoConfirmadoPorUsuarioId }).from(pedidos).where(eq(pedidos.id, id));
    assert.ok(auditoria?.por, "quem confirmou fica registrado");
    await aguardarAte(() => recebidos.some((evento) => evento.pedido.id === id && evento.pedido.status === "entregue" && evento.pedido.pagamentoConfirmadoEm));
    const visto = pedidoCompraRapidaSchema.parse((await ctx.api(cliente, "GET", `/pedidos/compra-rapida/${id}`)).json());
    assert.equal(visto.status, "entregue");

    // Toque duplo ou outro operador: devolve como está, sem histórico novo nem outra confirmação.
    const denovo = await ctx.api(dona, "POST", `/empresas/${pastelaria.id}/pedidos/${id}/confirmar-pagamento-e-concluir`);
    assert.equal(denovo.statusCode, 200, denovo.body);
    assert.equal(denovo.json().pagamentoConfirmadoEm, corpo.pagamentoConfirmadoEm);
    assert.equal(denovo.json().historico.length, 2);
    const linha = (await listaDaEmpresa("&compraRapida=sim&filtro=entregues")).pedidos.find((item: { id: string }) => item.id === id);
    assert.ok(linha, "vai para Entregues");
    socket.disconnect();
  });

  it("toques simultâneos: um conclui, o outro recebe o pedido como ficou (uma confirmação, um histórico)", async () => {
    const cliente = await criarVisitante();
    const id = (await comprar(cliente, [{ produtoId: produto.queijo, quantidade: 1 }])).json().id;
    const [a, b] = await Promise.all([
      ctx.api(dona, "POST", `/empresas/${pastelaria.id}/pedidos/${id}/confirmar-pagamento-e-concluir`),
      ctx.api(dona, "POST", `/empresas/${pastelaria.id}/pedidos/${id}/confirmar-pagamento-e-concluir`),
    ]);
    assert.deepEqual([a.statusCode, b.statusCode], [200, 200], `${a.body} ${b.body}`);
    assert.equal(a.json().pagamentoConfirmadoEm, b.json().pagamentoConfirmadoEm);
    assert.deepEqual(
      b.json().historico.map((evento: { status: string }) => evento.status),
      ["recebido", "entregue"],
    );
  });

  it("já pago e ainda pendente: a mesma operação só conclui, sem trocar quem nem quando confirmou", async () => {
    const cliente = await criarVisitante();
    const id = (await comprar(cliente, [{ produtoId: produto.caldo, quantidade: 1 }])).json().id;
    const quando = (await ctx.api(dona, "POST", `/empresas/${pastelaria.id}/pedidos/${id}/confirmar-pagamento`)).json().pagamentoConfirmadoEm;
    const concluido = await ctx.api(dona, "POST", `/empresas/${pastelaria.id}/pedidos/${id}/confirmar-pagamento-e-concluir`);
    assert.equal(concluido.statusCode, 200, concluido.body);
    assert.equal(concluido.json().status, "entregue");
    assert.equal(concluido.json().pagamentoConfirmadoEm, quando);
  });

  it("cancelado não confirma nem conclui (409); outra empresa ou conta sem acesso: 404", async () => {
    const cliente = await criarVisitante();
    const id = (await comprar(cliente, [{ produtoId: produto.carne, quantidade: 1 }])).json().id;
    assert.equal((await ctx.api(dona, "POST", `/empresas/${pastelaria.id}/pedidos/${id}/cancelar`, { statusAtual: "recebido", motivo: "Desistiu" })).statusCode, 200);
    const tarde = await ctx.api(dona, "POST", `/empresas/${pastelaria.id}/pedidos/${id}/confirmar-pagamento-e-concluir`);
    assert.equal(tarde.statusCode, 409, tarde.body);
    const [linha] = await ctx.banco.select({ quando: pedidos.pagamentoConfirmadoEm, status: pedidos.status }).from(pedidos).where(eq(pedidos.id, id));
    assert.deepEqual(linha, { quando: null, status: "cancelado" });
    assert.equal((await ctx.api(dona, "POST", `/empresas/${pizzaria.id}/pedidos/${id}/confirmar-pagamento-e-concluir`)).statusCode, 404);
    assert.equal((await ctx.api(contaExistente, "POST", `/empresas/${pastelaria.id}/pedidos/${id}/confirmar-pagamento-e-concluir`)).statusCode, 404);
  });
});

describe("visitante: rede compartilhada, expiração e conta", () => {
  it("no balcão, a mesma rede abre mais visitantes para comprar do que o limite geral do link", async () => {
    pixLigado = true;
    const ip = "198.18.191.200";
    const paraComprar = [];
    for (let vez = 0; vez < 12; vez++) paraComprar.push(await criarVisitante({ ip }));
    assert.ok(paraComprar.every((pessoa) => !pessoa.identidadeId.startsWith("falhou")), "12 compradores pela mesma rede");
    // O limite geral (sem Compra Rápida) continua valendo para o mesmo IP.
    const geral = [];
    for (let vez = 0; vez < 11; vez++) geral.push(await criarVisitante({ ip: "198.18.191.201", compraRapida: false }));
    assert.equal(geral.at(-1)?.identidadeId, "falhou:429");
  });

  it("visitante que só comprou expira sem perder o pedido (a identidade fica como cliente dele)", async () => {
    const comprador = await criarVisitante();
    const criado = await comprar(comprador, [{ produtoId: produto.carne, quantidade: 1 }]);
    assert.equal(criado.statusCode, 201, criado.body);
    await ctx.banco
      .update(identidadesVisitantes)
      .set({ ultimaAtividadeEm: sql`now() - interval '25 hours'` })
      .where(eq(identidadesVisitantes.identidadeId, comprador.identidadeId));
    await expirarVisitantes(ctx.banco);
    const [marca] = await ctx.banco.select({ encerradaEm: identidadesVisitantes.encerradaEm }).from(identidadesVisitantes).where(eq(identidadesVisitantes.identidadeId, comprador.identidadeId));
    assert.ok(marca?.encerradaEm, "encerrada, não apagada");
    const [pedido] = await ctx.banco.select({ id: pedidos.id }).from(pedidos).where(eq(pedidos.id, criado.json().id));
    assert.ok(pedido, "o pedido continua com a empresa");
  });

  it("ao entrar numa conta existente, os pedidos do visitante passam para o histórico dela", async () => {
    const comprador = await criarVisitante();
    const criado = await comprar(comprador, [{ produtoId: produto.queijo, quantidade: 1 }]);
    assert.equal(criado.statusCode, 201, criado.body);

    assert.equal((await ctx.api(comprador, "POST", "/api/auth/phone-number/send-otp", { phoneNumber: TELEFONES[1] })).statusCode, 200);
    const codigo = await ctx.obterCodigo(TELEFONES[1] as string);
    const entrada = await ctx.api(comprador, "POST", "/api/auth/phone-number/verify", { phoneNumber: TELEFONES[1], code: codigo });
    assert.equal(entrada.statusCode, 200, entrada.body);

    const [pedido] = await ctx.banco.select({ cliente: pedidos.clienteIdentidadeId }).from(pedidos).where(eq(pedidos.id, criado.json().id));
    assert.equal(pedido?.cliente, contaExistente.identidadeId);
    const lista = listaPedidosCompraRapidaSchema.parse((await ctx.api(contaExistente, "GET", `/pedidos/compra-rapida?empresaIdentidadeId=${pastelaria.identidadeId}`)).json());
    assert.ok(lista.pedidos.some((item) => item.id === criado.json().id));
  });
});
