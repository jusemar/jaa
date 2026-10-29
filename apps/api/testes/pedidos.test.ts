import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { itensPedido, mensagens, pedidos, zonasEntrega } from "@jaa/banco/schema";
import {
  EVENTO_CONVERSA_NAO_LIDAS,
  EVENTO_MENSAGEM_NOVA,
  EVENTO_NOTIFICACAO_NOVA_MENSAGEM,
  EVENTO_PEDIDO_NOVO,
  type Empresa,
  type EventoMensagemNova,
  type EventoPedidoNovo,
  type Mensagem,
  type Pedido,
  type Produto,
} from "@jaa/contratos";
import { count, eq } from "drizzle-orm";
import { aguardarAte, coletar, como, criarAmbienteIntegracao, esperar, type Pessoa } from "./apoio/integracao.js";

/*
 * Integração REAL do PEDIDO JAA criado a partir da conversa: recálculo no servidor, snapshot dos itens,
 * pagamento na entrega, idempotência, card na conversa e autorização.
 * A = dona da Pizzaria BH (e da Farmácia); B = cliente; C = terceiro.
 */

const PREFIXO = `ped${randomUUID().slice(0, 4)}`;
const ctx = criarAmbienteIntegracao({
  telefones: ["+5531987651601", "+5531987651602", "+5531987651603"],
  prefixoIp: "198.18.11.",
});

let A: Pessoa;
let B: Pessoa;
let C: Pessoa;
let pizzaria: Empresa;
let farmacia: Empresa;
let comoPizzaria: Pessoa;
let pizza: Produto;
let refrigerante: Produto;
let esgotado: Produto;
let dipirona: Produto;
let conversaBP = "";
let enderecoB = "";

const criarProduto = async (empresa: Empresa, corpo: Record<string, unknown>): Promise<Produto> => {
  const resposta = await ctx.api(A, "POST", `/empresas/${empresa.id}/produtos`, corpo);
  assert.equal(resposta.statusCode, 201, resposta.body);
  return resposta.json();
};
const pedir = (pessoa: Pessoa, corpo: Record<string, unknown>) => ctx.api(pessoa, "POST", "/pedidos", corpo);
const pedidoBase = (extras: Record<string, unknown> = {}) => ({
  idCliente: randomUUID(),
  empresaIdentidadeId: pizzaria.identidadeId,
  conversaId: conversaBP,
  enderecoId: enderecoB,
  itens: [{ produtoId: pizza.id, quantidade: 2 }],
  pagamento: { forma: "cartao" },
  ...extras,
});

before(async () => {
  await ctx.iniciar();
  A = await ctx.criarPessoa(0, `${PREFIXO}_a`, "Junior Rocha");
  B = await ctx.criarPessoa(1, `${PREFIXO}_b`, "Bruna Cliente");
  C = await ctx.criarPessoa(2, `${PREFIXO}_c`, "Carlos Terceiro");
  pizzaria = (await ctx.api(A, "POST", "/empresas", { nome: "Pizzaria BH", nomeUsuario: `${PREFIXO}_pizza`, slug: `${PREFIXO}-pizzaria` })).json();
  farmacia = (await ctx.api(A, "POST", "/empresas", { nome: "Farmácia Central", nomeUsuario: `${PREFIXO}_farma`, slug: `${PREFIXO}-farmacia` })).json();
  comoPizzaria = como(A, pizzaria.identidadeId);
  pizza = await criarProduto(pizzaria, { nome: "Pizza Calabresa", descricao: "Molho e calabresa", precoCentavos: 3990 });
  refrigerante = await criarProduto(pizzaria, { nome: "Refrigerante 2L", precoCentavos: 1200 });
  esgotado = await criarProduto(pizzaria, { nome: "Pizza Esgotada", precoCentavos: 4500, disponibilidade: "indisponivel" });
  dipirona = await criarProduto(farmacia, { nome: "Dipirona", precoCentavos: 890 });
  conversaBP = await ctx.abrirConversa(B, `${PREFIXO}_pizza`);
  enderecoB = await ctx.criarEnderecoConfirmado(B);
});

after(() => ctx.encerrar());

describe("criar pedido a partir da conversa", () => {
  let pedido: Pedido;

  it("cliente envia produto e quantidade; servidor calcula 2×R$39,90 + 1×R$12,00 = R$91,80 e grava snapshot", async () => {
    const [pizzaSocket, clienteSocket] = await Promise.all([ctx.conectar(comoPizzaria), ctx.conectar(B)]);
    const novas = coletar<EventoMensagemNova>(clienteSocket, EVENTO_MENSAGEM_NOVA);
    // EMPRESA: pedido não é conversa — nada de mensagem, notificação ou não lida; só "pedido novo".
    const mensagensDaEmpresa = coletar<EventoMensagemNova>(pizzaSocket, EVENTO_MENSAGEM_NOVA);
    const notificacoes = coletar<unknown>(pizzaSocket, EVENTO_NOTIFICACAO_NOVA_MENSAGEM);
    const naoLidas = coletar<{ naoLidas: number }>(pizzaSocket, EVENTO_CONVERSA_NAO_LIDAS);
    const pedidosNovos = coletar<EventoPedidoNovo>(pizzaSocket, EVENTO_PEDIDO_NOVO);

    const resposta = await pedir(B, {
      ...pedidoBase(),
      itens: [
        { produtoId: pizza.id, quantidade: 2, precoCentavos: 1, subtotalCentavos: 1 },
        { produtoId: refrigerante.id, quantidade: 1 },
      ],
      pagamento: { forma: "dinheiro", trocoParaCentavos: 10000 },
      totalCentavos: 1,
      status: "entregue",
      clienteIdentidadeId: C.identidadeId,
    });
    assert.equal(resposta.statusCode, 201, resposta.body);
    pedido = resposta.json();

    assert.equal(pedido.totalCentavos, 9180, "total recalculado no servidor");
    assert.equal(Number.isInteger(pedido.numero) && pedido.numero > 0, true, "API expõe o número persistente da empresa");
    assert.equal(pedido.status, "recebido");
    assert.equal(pedido.cliente.identidadeId, B.identidadeId, "cliente vem da sessão, não do corpo");
    assert.equal(pedido.empresa.identidadeId, pizzaria.identidadeId);
    assert.equal(pedido.conversaId, conversaBP);
    assert.equal(pedido.formaPagamentoNaEntrega, "dinheiro");
    assert.equal(pedido.trocoParaCentavos, 10000);
    assert.deepEqual(
      pedido.itens.map((item) => [item.nomeProduto, item.quantidade, item.precoUnitarioCentavos, item.subtotalCentavos]),
      [["Pizza Calabresa", 2, 3990, 7980], ["Refrigerante 2L", 1, 1200, 1200]],
    );
    assert.ok(!resposta.body.includes("cartao") && !/cvv|validade|numeroCartao/i.test(resposta.body), "nenhum dado de cartão existe");

    // Card na conversa DO CLIENTE; a empresa recebe "pedido novo" com o id do pedido.
    await aguardarAte(() => novas.length === 1 && pedidosNovos.length === 1);
    assert.deepEqual(pedidosNovos, [{ pedidoId: pedido.id }]);
    const card = novas[0]?.mensagem as Mensagem;
    assert.equal(card.tipo, "pedido");
    assert.equal(card.conteudo, "");
    assert.equal(card.remetenteIdentidadeId, B.identidadeId);
    assert.deepEqual(card.pedido, {
      id: pedido.id,
      numero: pedido.numero,
      status: "recebido",
      modalidade: "entrega",
      formaPagamentoNaEntrega: "dinheiro",
      trocoParaCentavos: 10000,
      // Pizzaria sem zonas: frete 0, total = subtotal.
      subtotalCentavos: 9180,
      freteFinalCentavos: 0,
      totalCentavos: 9180,
      itens: [
        // Produto comum: sem montagem nem observação, mas os campos existem (vazio/null, nunca ausentes).
        { nomeProduto: "Pizza Calabresa", quantidade: 2, subtotalCentavos: 7980, escolhas: [], observacao: null },
        { nomeProduto: "Refrigerante 2L", quantidade: 1, subtotalCentavos: 1200, escolhas: [], observacao: null },
      ],
    });
    assert.deepEqual((await ctx.historico(B, conversaBP)).mensagens.at(-1), card);

    // PEDIDO × CONVERSA do lado da empresa: sem mensagem, sem notificação, sem não lida, sem card no
    // histórico e sem a conversa na lista (só o pedido não é atividade de conversa para ela).
    await esperar(300);
    assert.equal(mensagensDaEmpresa.length, 0, "empresa não recebe mensagem por causa do pedido");
    assert.equal(notificacoes.length, 0, "nem notificação de mensagem");
    assert.equal(naoLidas.filter((evento) => evento.naoLidas > 0).length, 0, "nem não lida");
    assert.equal((await ctx.historico(comoPizzaria, conversaBP)).mensagens.some((mensagem) => mensagem.tipo === "pedido"), false);
    const conversasDaEmpresa = (await ctx.api(comoPizzaria, "GET", "/conversas")).json() as { conversas: Array<{ id: string }> };
    assert.equal(conversasDaEmpresa.conversas.some((conversa) => conversa.id === conversaBP), false);
    const resumo = (await ctx.api(comoPizzaria, "GET", "/conversas/nao-lidas")).json() as { conversas: Array<{ conversaId: string; naoLidas: number }> };
    assert.equal(resumo.conversas.some((item) => item.conversaId === conversaBP && item.naoLidas > 0), false);
    // A empresa enxerga o pedido onde ele vive para ela: em Pedidos.
    const lista = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/pedidos?filtro=recebidos`)).json() as { pedidos: Array<{ id: string }>; total: number };
    assert.ok(lista.pedidos.some((item) => item.id === pedido.id) && lista.total >= 1);

    // MENSAGEM REAL continua sendo conversa: chega à empresa, notifica, conta e aparece na lista.
    const enviada = await ctx.api(B, "POST", `/conversas/${conversaBP}/mensagens`, { idCliente: randomUUID(), conteudo: "Pode mandar sem cebola?" });
    assert.equal(enviada.statusCode, 201, enviada.body);
    await aguardarAte(() => mensagensDaEmpresa.length === 1 && notificacoes.length === 1 && (naoLidas.at(-1)?.naoLidas ?? 0) === 1);
    const depois = (await ctx.api(comoPizzaria, "GET", "/conversas")).json() as { conversas: Array<{ id: string; naoLidas: number }> };
    assert.equal(depois.conversas.find((conversa) => conversa.id === conversaBP)?.naoLidas, 1, "só a mensagem real conta");
    const historicoDaEmpresa = (await ctx.historico(comoPizzaria, conversaBP)).mensagens;
    assert.deepEqual(historicoDaEmpresa.map((mensagem) => mensagem.tipo), ["texto"]);
    pizzaSocket.disconnect();
    clienteSocket.disconnect();
  });

  it("snapshot histórico: mudar nome/preço/disponibilidade do produto depois não altera o pedido", async () => {
    assert.equal((await ctx.api(A, "PATCH", `/empresas/${pizzaria.id}/produtos/${pizza.id}`, { nome: "Pizza Calabresa GG", precoCentavos: 5990 })).statusCode, 200);
    assert.equal((await ctx.api(A, "PATCH", `/empresas/${pizzaria.id}/produtos/${pizza.id}/disponibilidade`, { disponibilidade: "indisponivel" })).statusCode, 200);

    const guardado: Pedido = (await ctx.api(B, "GET", `/pedidos/${pedido.id}`)).json();
    assert.deepEqual(guardado.itens.find((item) => item.produtoId === pizza.id), pedido.itens.find((item) => item.produtoId === pizza.id));
    assert.equal(guardado.totalCentavos, 9180);
    assert.equal(guardado.numero, pedido.numero, "o número do pedido não muda");

    // Volta ao normal, com preço NOVO: o próximo pedido usa o preço atual do banco.
    assert.equal((await ctx.api(A, "PATCH", `/empresas/${pizzaria.id}/produtos/${pizza.id}/disponibilidade`, { disponibilidade: "disponivel" })).statusCode, 200);
    const novoPedido: Pedido = (await pedir(B, pedidoBase({ itens: [{ produtoId: pizza.id, quantidade: 1 }] }))).json();
    assert.equal(novoPedido.itens[0]?.precoUnitarioCentavos, 5990, "preço alterado antes da confirmação é o usado");
    assert.equal(novoPedido.itens[0]?.nomeProduto, "Pizza Calabresa GG");
    assert.equal(novoPedido.totalCentavos, 5990);
    assert.equal((await ctx.api(A, "PATCH", `/empresas/${pizzaria.id}/produtos/${pizza.id}`, { nome: "Pizza Calabresa", precoCentavos: 3990 })).statusCode, 200);
  });

  it("itens inválidos não criam nada: indisponível, de outra empresa, inexistente ou repetido", async () => {
    const pizzaSocket = await ctx.conectar(comoPizzaria);
    const novas = coletar<EventoPedidoNovo>(pizzaSocket, EVENTO_PEDIDO_NOVO);
    // Só os pedidos deste cliente: outros arquivos de teste criam pedidos ao mesmo tempo no mesmo banco.
    const pedidosDoCliente = async () => (await ctx.banco.select({ total: count() }).from(pedidos).where(eq(pedidos.clienteIdentidadeId, B.identidadeId)))[0]?.total ?? 0;
    const pedidosAntes = await pedidosDoCliente();

    for (const itens of [
      [{ produtoId: esgotado.id, quantidade: 1 }],
      [{ produtoId: dipirona.id, quantidade: 1 }],
      [{ produtoId: pizza.id, quantidade: 1 }, { produtoId: dipirona.id, quantidade: 1 }],
      [{ produtoId: randomUUID(), quantidade: 1 }],
      [{ produtoId: pizza.id, quantidade: 1 }, { produtoId: pizza.id, quantidade: 1 }],
    ]) {
      const resposta = await pedir(B, pedidoBase({ itens }));
      assert.equal(resposta.statusCode, 409, JSON.stringify(itens));
      assert.equal(resposta.json().codigo, "ITENS_INVALIDOS");
    }
    assert.equal(await pedidosDoCliente(), pedidosAntes, "nada criado");
    await esperar(200);
    assert.equal(novas.length, 0, "nenhum card na conversa");
    pizzaSocket.disconnect();
  });

  it("pagamento na entrega: dinheiro sem troco, com troco, troco igual ao total normalizado, troco menor recusado; cartão nunca tem troco", async () => {
    const semTroco: Pedido = (await pedir(B, pedidoBase({ pagamento: { forma: "dinheiro" } }))).json();
    assert.equal(semTroco.trocoParaCentavos, null);
    const nulo: Pedido = (await pedir(B, pedidoBase({ pagamento: { forma: "dinheiro", trocoParaCentavos: null } }))).json();
    assert.equal(nulo.trocoParaCentavos, null);
    const comTroco: Pedido = (await pedir(B, pedidoBase({ pagamento: { forma: "dinheiro", trocoParaCentavos: 10000 } }))).json();
    assert.equal(comTroco.trocoParaCentavos, 10000);
    assert.equal(comTroco.totalCentavos, 7980);

    const igualAoTotal: Pedido = (await pedir(B, pedidoBase({ pagamento: { forma: "dinheiro", trocoParaCentavos: 7980 } }))).json();
    assert.equal(igualAoTotal.trocoParaCentavos, null, "pagar exato não é troco");

    const menor = await pedir(B, pedidoBase({ pagamento: { forma: "dinheiro", trocoParaCentavos: 5000 } }));
    assert.equal(menor.statusCode, 400);
    assert.equal(menor.json().codigo, "PAGAMENTO_INVALIDO");

    const cartao: Pedido = (await pedir(B, pedidoBase({ pagamento: { forma: "cartao" } }))).json();
    assert.equal(cartao.formaPagamentoNaEntrega, "cartao");
    assert.equal(cartao.trocoParaCentavos, null);
    const cartaoComTroco = await pedir(B, pedidoBase({ pagamento: { forma: "cartao", trocoParaCentavos: 10000 } }));
    assert.equal(cartaoComTroco.statusCode, 400, "cartão com troco é recusado no servidor");
    for (const pagamento of [{ forma: "pix" }, { forma: "dinheiro", trocoParaCentavos: -1 }, {}]) {
      assert.equal((await pedir(B, pedidoBase({ pagamento }))).statusCode, 400);
    }
    const [linhas] = await ctx.banco.select({ total: count() }).from(pedidos).where(eq(pedidos.trocoParaCentavos, 5000));
    assert.equal(linhas?.total, 0);
  });

  it("idempotência: mesma tentativa devolve o mesmo pedido (um card, um evento); conteúdo diferente é conflito", async () => {
    const pizzaSocket = await ctx.conectar(comoPizzaria);
    const novas = coletar<EventoPedidoNovo>(pizzaSocket, EVENTO_PEDIDO_NOVO);
    const corpo = pedidoBase({ itens: [{ produtoId: refrigerante.id, quantidade: 3 }], pagamento: { forma: "dinheiro", trocoParaCentavos: 5000 } });

    const primeira = await pedir(B, corpo);
    assert.equal(primeira.statusCode, 201);
    const repetidas = await Promise.all(Array.from({ length: 4 }, () => pedir(B, corpo)));
    for (const repetida of repetidas) {
      assert.equal(repetida.statusCode, 200);
      assert.equal(repetida.json().id, primeira.json().id);
    }
    const [total] = await ctx.banco.select({ total: count() }).from(pedidos).where(eq(pedidos.idCliente, corpo.idCliente));
    assert.equal(total?.total, 1);
    const [cards] = await ctx.banco.select({ total: count() }).from(mensagens).where(eq(mensagens.pedidoId, primeira.json().id));
    assert.equal(cards?.total, 1);
    await aguardarAte(() => novas.length === 1);
    await esperar(300);
    assert.equal(novas.length, 1, "retry não reemite card");

    // Mesmo idCliente com itens diferentes (pagamento ainda válido): conflito, não um segundo pedido.
    const conflito = await pedir(B, { ...corpo, itens: [{ produtoId: refrigerante.id, quantidade: 2 }] });
    assert.equal(conflito.statusCode, 409);
    assert.equal(conflito.json().codigo, "ID_CLIENTE_REUTILIZADO");
    pizzaSocket.disconnect();
  });
});

describe("quem pede vira contato da EMPRESA", () => {
  type Contato = { identidadeId: string; apelido: string | null };
  const agenda = async (pessoa: Pessoa): Promise<Contato[]> => {
    const resposta = await ctx.api(pessoa, "GET", "/contatos");
    assert.equal(resposta.statusCode, 200, resposta.body);
    const { contatos } = resposta.json() as { contatos: Array<{ identidade: { identidadeId: string }; apelido: string | null }> };
    return contatos.map((contato) => ({ identidadeId: contato.identidade.identidadeId, apelido: contato.apelido }));
  };
  const daCliente = (lista: Contato[]) => lista.filter((contato) => contato.identidadeId === B.identidadeId);

  it("o cliente entra UMA vez na agenda da identidade empresarial — nunca na pessoal de quem opera, nem na de outra empresa", async () => {
    assert.equal((await pedir(B, pedidoBase())).statusCode, 201);
    assert.equal((await pedir(B, pedidoBase())).statusCode, 201);

    assert.equal(daCliente(await agenda(comoPizzaria)).length, 1, "um contato, mesmo com vários pedidos");
    assert.equal(daCliente(await agenda(A)).length, 0, "a agenda pessoal do proprietário não muda");
    assert.equal(daCliente(await agenda(como(A, farmacia.identidadeId))).length, 0, "outra empresa da mesma conta não ganha o contato");
    // Unilateral: o cliente não passa a ter a empresa na agenda dele por causa do pedido.
    assert.equal((await agenda(B)).filter((contato) => contato.identidadeId === pizzaria.identidadeId).length, 0);
  });

  it("não mexe no contato que a empresa já tinha (apelido preservado) e pedido recusado não cria contato", async () => {
    const salvo = await ctx.api(comoPizzaria, "POST", "/contatos", { identidadeId: B.identidadeId, apelido: "Bruna do bairro" });
    assert.ok(salvo.statusCode < 300, salvo.body);
    assert.equal((await pedir(B, pedidoBase())).statusCode, 201);
    assert.equal(daCliente(await agenda(comoPizzaria))[0]?.apelido, "Bruna do bairro");

    // C nunca conseguiu pedir (produto indisponível): não aparece na agenda da empresa.
    const conversaC = await ctx.abrirConversa(C, `${PREFIXO}_pizza`);
    const enderecoC = await ctx.criarEnderecoConfirmado(C);
    const recusado = await pedir(C, pedidoBase({ conversaId: conversaC, enderecoId: enderecoC, itens: [{ produtoId: esgotado.id, quantidade: 1 }] }));
    assert.equal(recusado.statusCode, 409, recusado.body);
    assert.equal((await agenda(comoPizzaria)).filter((contato) => contato.identidadeId === C.identidadeId).length, 0);
  });
});

describe("autorização do pedido", () => {
  let pedidoDeB: Pedido;

  before(async () => {
    pedidoDeB = (await pedir(B, pedidoBase({ pagamento: { forma: "dinheiro", trocoParaCentavos: 10000 } }))).json();
  });

  it("cliente e empresa do pedido veem; terceiro, dono pessoal e outra empresa não", async () => {
    assert.equal((await ctx.api(B, "GET", `/pedidos/${pedidoDeB.id}`)).statusCode, 200);
    const pelaEmpresa = await ctx.api(comoPizzaria, "GET", `/pedidos/${pedidoDeB.id}`);
    assert.equal(pelaEmpresa.statusCode, 200);
    assert.equal(pelaEmpresa.json().cliente.nomeExibicao, "Bruna Cliente");
    assert.equal(pelaEmpresa.json().trocoParaCentavos, 10000);

    for (const pessoa of [C, A, como(A, farmacia.identidadeId)]) {
      const resposta = await ctx.api(pessoa, "GET", `/pedidos/${pedidoDeB.id}`);
      assert.equal(resposta.statusCode, 404, JSON.stringify(pessoa.identidadeAtuanteId ?? pessoa.identidadeId));
      assert.equal(resposta.json().codigo, "PEDIDO_NAO_ENCONTRADO");
      assert.ok(!resposta.body.includes("Calabresa"));
    }
    assert.equal((await ctx.api(null, "GET", `/pedidos/${pedidoDeB.id}`)).statusCode, 401);
    assert.equal((await ctx.api(B, "GET", `/pedidos/${randomUUID()}`)).statusCode, 404);
  });

  it("pedido exige identidade pessoal e conversa válida entre cliente e a empresa do pedido", async () => {
    const comoEmpresa = await pedir(comoPizzaria, pedidoBase());
    assert.equal(comoEmpresa.statusCode, 403);
    assert.equal(comoEmpresa.json().codigo, "IDENTIDADE_NAO_AUTORIZADA");

    // Conversa de terceiros e conversa que não é com esta empresa.
    const conversaCP = await ctx.abrirConversa(C, `${PREFIXO}_pizza`);
    const conversaBA = await ctx.abrirConversa(B, `${PREFIXO}_a`);
    for (const conversaId of [conversaCP, conversaBA, randomUUID()]) {
      const resposta = await pedir(B, pedidoBase({ conversaId }));
      assert.equal(resposta.statusCode, 404, conversaId);
      assert.equal(resposta.json().codigo, "CONVERSA_NAO_ENCONTRADA");
    }
    // Empresa inexistente ou identidade pessoal no lugar da empresa.
    for (const empresaIdentidadeId of [C.identidadeId, randomUUID(), farmacia.identidadeId]) {
      const resposta = await pedir(B, pedidoBase({ empresaIdentidadeId }));
      assert.equal(resposta.statusCode, 404, empresaIdentidadeId);
    }
    assert.equal((await ctx.api(null, "POST", "/pedidos", pedidoBase())).statusCode, 401);
  });

  it("os itens gravados batem com o pedido e pertencem à empresa dele", async () => {
    const itens = await ctx.banco.select().from(itensPedido).where(eq(itensPedido.pedidoId, pedidoDeB.id));
    assert.equal(itens.length, pedidoDeB.itens.length);
    for (const item of itens) {
      assert.equal(item.empresaId, (await ctx.banco.select().from(pedidos).where(eq(pedidos.id, pedidoDeB.id)))[0]?.empresaId);
      assert.equal(item.subtotalCentavos, item.precoUnitarioCentavos * item.quantidade);
    }
  });
});

/*
 * PEDIDO COM MONTAGEM (produto personalizado). O caminho completo — grupos lidos do banco, preço
 * recalculado com os acréscimos e SNAPSHOT das escolhas no pedido.
 *
 * As regras puras (mínimo, máximo, opção desconhecida, preço unitário, itens repetidos) têm cobertura
 * própria e rápida em calculo-pedido.test.ts; aqui o que se verifica é a persistência e a leitura.
 */
describe("pedido com produto montado pelo cliente", () => {
  let prato: Produto;
  let grandeId = "";
  let arrozId = "";
  let pequenoId = "";

  before(async () => {
    prato = await criarProduto(pizzaria, { nome: "Monte seu prato", precoCentavos: 2490 });
    const rota = `/empresas/${pizzaria.id}/produtos/${prato.id}/grupos-opcoes`;

    const tamanho = (await ctx.api(A, "POST", rota, { nome: "Tamanho", minimoEscolhas: 1, maximoEscolhas: 1 })).json();
    const grupoTamanho = tamanho.grupos[0].id;
    await ctx.api(A, "POST", `${rota}/${grupoTamanho}/opcoes`, { nome: "Pequeno" });
    await ctx.api(A, "POST", `${rota}/${grupoTamanho}/opcoes`, { nome: "Grande", precoAdicionalCentavos: 500 });

    const acompanhamentos = (await ctx.api(A, "POST", rota, { nome: "Acompanhamentos", minimoEscolhas: 0, maximoEscolhas: 2 })).json();
    const grupoAcompanhamentos = acompanhamentos.grupos[1].id;
    await ctx.api(A, "POST", `${rota}/${grupoAcompanhamentos}/opcoes`, { nome: "Arroz" });

    // Os ids vêm da consulta PÚBLICA: é exatamente o que o cliente tem em mãos.
    const detalhe = (await ctx.api(null, "GET", `/publico/empresas/${pizzaria.identidadeId}/catalogo/produtos/${prato.id}`)).json();
    pequenoId = detalhe.grupos[0].opcoes.find((opcao: { nome: string }) => opcao.nome === "Pequeno").id;
    grandeId = detalhe.grupos[0].opcoes.find((opcao: { nome: string }) => opcao.nome === "Grande").id;
    arrozId = detalhe.grupos[1].opcoes.find((opcao: { nome: string }) => opcao.nome === "Arroz").id;
  });

  it("servidor soma os acréscimos e grava o snapshot das escolhas", async () => {
    const resposta = await pedir(B, {
      ...pedidoBase(),
      itens: [{ produtoId: prato.id, quantidade: 2, opcaoIds: [arrozId, grandeId] }],
    });
    assert.equal(resposta.statusCode, 201, resposta.body);
    const pedido: Pedido = resposta.json();

    const item = pedido.itens[0]!;
    // 24,90 + 5,00 (Grande) + 0 (Arroz) = 29,90 por unidade; 2 unidades = 59,80.
    assert.equal(item.precoUnitarioCentavos, 2990);
    assert.equal(item.subtotalCentavos, 5980);
    assert.equal(pedido.totalCentavos, 5980);
    // Na ordem dos grupos, não na ordem em que o cliente enviou.
    assert.deepEqual(
      item.escolhas,
      [
        { grupoNome: "Tamanho", opcaoNome: "Grande", precoAdicionalCentavos: 500 },
        { grupoNome: "Acompanhamentos", opcaoNome: "Arroz", precoAdicionalCentavos: 0 },
      ],
    );
  });

  it("montagens diferentes do MESMO produto convivem no pedido, com preços diferentes", async () => {
    const resposta = await pedir(B, {
      ...pedidoBase(),
      itens: [
        { produtoId: prato.id, quantidade: 1, opcaoIds: [grandeId] },
        { produtoId: prato.id, quantidade: 1, opcaoIds: [pequenoId] },
      ],
    });
    assert.equal(resposta.statusCode, 201, resposta.body);
    const pedido: Pedido = resposta.json();
    assert.equal(pedido.itens.length, 2, "dois itens do mesmo produto");
    assert.deepEqual([...pedido.itens].map((item) => item.precoUnitarioCentavos).sort((a, b) => a - b), [2490, 2990]);
    assert.equal(pedido.totalCentavos, 5480);
  });

  it("grupo obrigatório vazio e opção além do máximo são recusados, sem criar nada", async () => {
    const antes = (await ctx.banco.select({ total: count() }).from(pedidos))[0]!.total;

    const semTamanho = await pedir(B, { ...pedidoBase(), itens: [{ produtoId: prato.id, quantidade: 1, opcaoIds: [arrozId] }] });
    assert.equal(semTamanho.statusCode, 409, semTamanho.body);
    assert.equal(semTamanho.json().codigo, "ESCOLHAS_INVALIDAS");
    assert.ok(semTamanho.json().mensagem.includes("Tamanho"), "a recusa diz qual grupo");

    const opcaoDeOutroProduto = await pedir(B, { ...pedidoBase(), itens: [{ produtoId: refrigerante.id, quantidade: 1, opcaoIds: [grandeId] }] });
    assert.equal(opcaoDeOutroProduto.statusCode, 409, opcaoDeOutroProduto.body);

    const doisTamanhos = await pedir(B, { ...pedidoBase(), itens: [{ produtoId: prato.id, quantidade: 1, opcaoIds: [pequenoId, grandeId] }] });
    assert.equal(doisTamanhos.statusCode, 409, doisTamanhos.body);

    assert.equal((await ctx.banco.select({ total: count() }).from(pedidos))[0]!.total, antes, "nenhum pedido criado");
  });

  it("observação é de CADA unidade: dois pratos iguais com observações diferentes são itens distintos", async () => {
    const resposta = await pedir(B, {
      ...pedidoBase(),
      itens: [
        { produtoId: prato.id, quantidade: 1, opcaoIds: [grandeId], observacao: "  sem   cebola " },
        { produtoId: prato.id, quantidade: 2, opcaoIds: [grandeId] },
      ],
    });
    assert.equal(resposta.statusCode, 201, resposta.body);
    const pedido: Pedido = resposta.json();

    assert.equal(pedido.itens.length, 2, "mesma montagem, observações diferentes = duas linhas");
    const comObservacao = pedido.itens.find((item) => item.observacao !== null);
    const semObservacao = pedido.itens.find((item) => item.observacao === null);
    // Normalizada pelo contrato antes de gravar.
    assert.equal(comObservacao?.observacao, "sem cebola");
    assert.equal(comObservacao?.quantidade, 1);
    assert.equal(semObservacao?.quantidade, 2);
    // Observação é instrução de preparo: não entra na conta.
    assert.equal(pedido.totalCentavos, 3 * 2990);

    // O card na conversa do cliente também carrega a observação.
    const card = (await ctx.historico(B, conversaBP)).mensagens.filter((mensagem) => mensagem.tipo === "pedido").at(-1);
    assert.equal(card?.tipo, "pedido");
    assert.ok(card?.pedido?.itens.some((item) => item.observacao === "sem cebola"));
  });

  it("repetir a MESMA observação na mesma montagem é repetição de item, e é recusada", async () => {
    const resposta = await pedir(B, {
      ...pedidoBase(),
      itens: [
        { produtoId: prato.id, quantidade: 1, opcaoIds: [grandeId], observacao: "sem cebola" },
        { produtoId: prato.id, quantidade: 1, opcaoIds: [grandeId], observacao: "sem cebola" },
      ],
    });
    assert.equal(resposta.statusCode, 409, resposta.body);
    assert.equal(resposta.json().codigo, "ITENS_INVALIDOS");
  });

  it("mudar o cardápio depois NÃO altera o pedido: as escolhas são snapshot", async () => {
    const resposta = await pedir(B, { ...pedidoBase(), itens: [{ produtoId: prato.id, quantidade: 1, opcaoIds: [grandeId] }] });
    assert.equal(resposta.statusCode, 201, resposta.body);
    const pedidoId = resposta.json().id;
    const rota = `/empresas/${pizzaria.id}/produtos/${prato.id}/grupos-opcoes`;

    // A empresa renomeia a opção, muda o acréscimo e depois apaga o grupo inteiro.
    const grupos = (await ctx.api(A, "GET", rota)).json();
    const grupoTamanho = grupos.grupos.find((grupo: { nome: string }) => grupo.nome === "Tamanho");
    const grande = grupoTamanho.opcoes.find((opcao: { nome: string }) => opcao.nome === "Grande");
    await ctx.api(A, "PATCH", `${rota}/${grupoTamanho.id}/opcoes/${grande.id}`, { nome: "Família", precoAdicionalCentavos: 900 });
    await ctx.api(A, "DELETE", `${rota}/${grupoTamanho.id}`);

    const relido: Pedido = (await ctx.api(B, "GET", `/pedidos/${pedidoId}`)).json();
    assert.deepEqual(relido.itens[0]!.escolhas, [{ grupoNome: "Tamanho", opcaoNome: "Grande", precoAdicionalCentavos: 500 }]);
    assert.equal(relido.itens[0]!.precoUnitarioCentavos, 2990, "o preço do pedido não muda");
  });
});

/*
 * FUNDAÇÃO DO FRETE: o pedido já tem subtotal, frete em snapshot e zona, mas a criação AINDA NÃO
 * resolve frete — nasce sem frete (subtotal = total, frete 0, sem zona). O banco é a última linha de
 * defesa das invariantes financeiras.
 */
describe("frete do pedido: modelo e invariantes", () => {
  let pedidoId = "";

  it("pedido criado hoje nasce sem frete: subtotal = total, frete 0 e nenhuma zona", async () => {
    const resposta = await pedir(B, pedidoBase());
    assert.equal(resposta.statusCode, 201, resposta.body);
    const pedido: Pedido = resposta.json();
    pedidoId = pedido.id;
    assert.equal(pedido.subtotalCentavos, 7980);
    assert.equal(pedido.totalCentavos, 7980);
    assert.deepEqual(
      [pedido.freteOriginalCentavos, pedido.descontoFreteCentavos, pedido.freteFinalCentavos, pedido.zonaEntregaId, pedido.zonaEntregaNome],
      [0, 0, 0, null, null],
    );
  });

  it("o banco recusa combinação financeira incoerente", async () => {
    const violacoes: Array<Partial<typeof pedidos.$inferInsert>> = [
      // total ≠ subtotal + frete final
      { freteOriginalCentavos: 500, freteFinalCentavos: 500 },
      // frete final ≠ original − desconto
      { freteOriginalCentavos: 500, descontoFreteCentavos: 100, freteFinalCentavos: 500, totalCentavos: 8480 },
      // desconto maior que o frete
      { freteOriginalCentavos: 500, descontoFreteCentavos: 600, freteFinalCentavos: -100, totalCentavos: 7880 },
      // frete negativo
      { freteOriginalCentavos: -500, freteFinalCentavos: -500, totalCentavos: 7480 },
    ];
    for (const valores of violacoes) {
      await assert.rejects(
        ctx.banco.update(pedidos).set(valores).where(eq(pedidos.id, pedidoId)),
        (erro: unknown) => erro instanceof Error && erro.cause instanceof Error && "constraint" in erro.cause && erro.cause.constraint === "pedidos_valores_entrega_validos",
        JSON.stringify(valores),
      );
    }

    // Coerente: subtotal 79,80 + frete 5,00 − desconto 5,00 = 79,80 (benefício futuro) — aceito.
    await ctx.banco.update(pedidos).set({ freteOriginalCentavos: 500, descontoFreteCentavos: 500, freteFinalCentavos: 0 }).where(eq(pedidos.id, pedidoId));
    const relido: Pedido = (await ctx.api(B, "GET", `/pedidos/${pedidoId}`)).json();
    assert.deepEqual([relido.subtotalCentavos, relido.freteOriginalCentavos, relido.descontoFreteCentavos, relido.freteFinalCentavos, relido.totalCentavos], [7980, 500, 500, 0, 7980]);
  });

  it("o frete da zona recusa negativo no banco", async () => {
    await assert.rejects(
      ctx.banco.insert(zonasEntrega).values({
        empresaId: pizzaria.id,
        nome: `${PREFIXO} negativa`,
        vertices: [{ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 }, { latitude: 1, longitude: 1 }],
        ativa: false,
        freteCentavos: -1,
      }),
      (erro: unknown) => erro instanceof Error && erro.cause instanceof Error && "constraint" in erro.cause && erro.cause.constraint === "zonas_entrega_frete_valido",
    );
  });

  it("zona removida: o pedido perde a referência (SET NULL), mas mantém o nome e o valor do snapshot", async () => {
    // Zona INATIVA: não liga a automação nem altera a cobertura dos outros testes da empresa.
    const [zona] = await ctx.banco
      .insert(zonasEntrega)
      .values({
        empresaId: pizzaria.id,
        nome: `${PREFIXO} Zona C`,
        vertices: [{ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 }, { latitude: 1, longitude: 1 }],
        ativa: false,
        freteCentavos: 500,
      })
      .returning({ id: zonasEntrega.id });
    assert.ok(zona);
    await ctx.banco
      .update(pedidos)
      .set({ zonaEntregaId: zona.id, zonaEntregaNome: "Zona C", freteOriginalCentavos: 500, descontoFreteCentavos: 0, freteFinalCentavos: 500, totalCentavos: 8480 })
      .where(eq(pedidos.id, pedidoId));

    // Mudar o frete da zona depois não altera o pedido (o valor é snapshot, não referência).
    await ctx.banco.update(zonasEntrega).set({ freteCentavos: 900 }).where(eq(zonasEntrega.id, zona.id));
    await ctx.banco.delete(zonasEntrega).where(eq(zonasEntrega.id, zona.id));

    const relido: Pedido = (await ctx.api(B, "GET", `/pedidos/${pedidoId}`)).json();
    assert.equal(relido.zonaEntregaId, null);
    assert.equal(relido.zonaEntregaNome, "Zona C");
    assert.deepEqual([relido.freteFinalCentavos, relido.totalCentavos], [500, 8480]);
  });
});
