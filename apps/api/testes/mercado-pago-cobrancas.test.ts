import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import {
  capacidadesEmpresa,
  cobrancasProvedorPagamento,
  conexoesProvedorPagamento,
  eventosProvedorPagamento,
  identidades,
  notificacoesProvedorPagamento,
  participantesConversa,
  pedidos,
  users,
  ativacoesProvedorPagamento,
} from "@jaa/banco/schema";
import {
  EVENTO_PEDIDO_STATUS_ATUALIZADO,
  ID_TIPO_EMPRESA,
  centralPagamentosSchema,
  compraRapidaPublicaSchema,
  empresaSchema,
  listaPedidosEmpresaSchema,
  pedidoCompraRapidaSchema,
  pedidoSchema,
  type Empresa,
  type EventoPedidoStatusAtualizado,
  type VisitanteAtual,
} from "@jaa/contratos";
import { and, eq, inArray } from "drizzle-orm";
import { obterAcessoMercadoPago } from "../src/features/pagamentos/casos-de-uso/acesso-mercado-pago.js";
import { criarCifragem } from "../src/features/pagamentos/lib/cifragem.js";
import { congelarCobrancaPix } from "../src/features/pix/repositorios/repositorio-pix.js";
import { executarVoltaPagamentos } from "../src/features/pagamentos/lib/rotina-pagamentos.js";
import { ErroOauthMercadoPago } from "../src/features/pagamentos/provedores/mercado-pago/cliente-oauth-mercado-pago.js";
import { ErroApiMercadoPago, type ClienteOrdersMercadoPago, type OrderMercadoPago } from "../src/features/pagamentos/provedores/mercado-pago/cliente-orders-mercado-pago.js";
import type { MercadoPagoNoServidor } from "../src/features/pagamentos/provedores/mercado-pago/mercado-pago-no-servidor.js";
import type { CredenciaisOauth } from "../src/features/pagamentos/provedores/provedor.js";
import type { PixDireto } from "../src/features/pedidos/lib/pix-direto.js";
import { aguardarAte, coletar, como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * MERCADO PAGO — COBRANÇA PIX, WEBHOOK E CONFIRMAÇÃO AUTOMÁTICA (E4/E5), pela API real no banco
 * descartável com o Mercado Pago FALSO (nenhuma chamada sai do processo). Isto NÃO comprova a
 * compatibilidade real com o Mercado Pago (Orders API com token OAuth de vendedor, formato real dos
 * webhooks): comprova as regras do Jaaa em torno dela. A validação real é o roteiro de R$ 1,00.
 */
const PREFIXO = `mq${randomUUID().slice(0, 4)}`;
const SEGREDO = "segredo-de-teste-do-webhook-123";
const CONTA = "5550001";
const TOKEN = "TEST-token-da-empresa-a";
const REFRESH = "TG-refresh-da-empresa-a";

/* ---------- Mercado Pago falso ---------- */

type OrderFalsa = OrderMercadoPago & { chave: string; token: string };
const orders = new Map<string, OrderFalsa>();
const criacoes: { chave: string; token: string; valorCentavos: number; referencia: string; email: string }[] = [];
const EMAIL_CLIENTE = "cliente.verdadeiro@exemplo.test";
let recusarCriacao = false;
// Resposta INCERTA na criação (queda de rede/5xx): o provedor pode ou não ter criado a order.
let criacaoIncerta = false;
let recusarTokenUmaVez: string | null = null;
let valorAdulterado: string | null = null;

function definirOrder(id: string, status: string, detalhe: string) {
  const order = orders.get(id);
  assert.ok(order, "order inexistente no falso");
  order.status = status;
  order.statusDetalhe = detalhe;
}
const ordersFalsas: ClienteOrdersMercadoPago = {
  async criarOrderPix(token, { chaveIdempotencia, referenciaExterna, valorCentavos, emailPagador }) {
    if (recusarTokenUmaVez === token) {
      recusarTokenUmaVez = null;
      throw new ErroApiMercadoPago(401);
    }
    if (recusarCriacao) throw new ErroApiMercadoPago(400);
    if (criacaoIncerta) throw new ErroApiMercadoPago(503);
    criacoes.push({ chave: chaveIdempotencia, token, valorCentavos, referencia: referenciaExterna, email: emailPagador });
    // Idempotência como a do provedor: a mesma chave devolve a mesma order.
    const existente = [...orders.values()].find((order) => order.chave === chaveIdempotencia);
    if (existente) return { ...existente };
    const id = `ORD${orders.size + 1}${randomUUID().slice(0, 6).toUpperCase()}`;
    const valor = `${Math.trunc(valorCentavos / 100)}.${String(valorCentavos % 100).padStart(2, "0")}`;
    const order: OrderFalsa = {
      id,
      status: "action_required",
      statusDetalhe: "waiting_transfer",
      referenciaExterna,
      valorTotal: valor,
      moeda: null,
      contaRecebedora: null,
      copiaECola: `MP-PIX-${id}`,
      chave: chaveIdempotencia,
      token,
    };
    orders.set(id, order);
    return { ...order };
  },
  async consultarOrder(token, id) {
    if (recusarTokenUmaVez === token) {
      recusarTokenUmaVez = null;
      throw new ErroApiMercadoPago(401);
    }
    const order = orders.get(id);
    // Order de outra conta: o provedor não mostra.
    if (!order || order.token !== token) throw new ErroApiMercadoPago(404);
    return { ...order, ...(valorAdulterado ? { valorTotal: valorAdulterado } : {}) };
  },
  // Como o provedor: só cancela pagamento ainda pendente; pago ou encerrado é recusado (409).
  async cancelarOrder(token, id, chaveIdempotencia) {
    const order = orders.get(id);
    if (!order || order.token !== token) throw new ErroApiMercadoPago(404);
    cancelamentos.push({ id, chave: chaveIdempotencia });
    if (falharCancelamento) throw new ErroApiMercadoPago(500);
    if (order.status !== "action_required") throw new ErroApiMercadoPago(409);
    order.status = "canceled";
    order.statusDetalhe = "canceled";
    return { ...order };
  },
};
const cancelamentos: { id: string; chave: string }[] = [];
let falharCancelamento = false;

let renovacoes = 0;
let renovarComo: "ok" | "revogada" = "ok";
const oauthFalso: MercadoPagoNoServidor["oauth"] = {
  urlAutorizacao: () => "https://auth.mercadopago.test/authorization",
  trocarCodigo: async () => {
    throw new Error("não usado aqui");
  },
  async renovar(refreshToken): Promise<CredenciaisOauth> {
    renovacoes += 1;
    // Demora um pouco: duas requisições simultâneas se cruzam aqui se não houver trava.
    await new Promise((resolver) => setTimeout(resolver, 50));
    if (renovarComo === "revogada") throw new ErroOauthMercadoPago(400, true);
    return { contaExternaId: CONTA, accessToken: `${TOKEN}-r${renovacoes}`, refreshToken: `${refreshToken}-r${renovacoes}`, escopo: "read write offline_access", modoTeste: true, expiraEm: new Date(Date.now() + 180 * 86_400_000) };
  },
};

const empresasLiberadas = new Set<string>();
const mercadoPago: MercadoPagoNoServidor = {
  oauth: oauthFalso,
  orders: ordersFalsas,
  modoTeste: true,
  liberacaoGeral: false,
  empresasLiberadas,
  empresasBloqueadas: new Set<string>(),
  novasCobrancas: true,
  segredoWebhook: SEGREDO,
};

let pixLigado = false;
const pixDireto: PixDireto = {
  empresaRecebe: async () => pixLigado,
  // Como o módulo real: o Pix direto emitido fica CONGELADO em `cobrancas_pix` (é o que prende o pedido a ele).
  cobranca: async ({ empresaId, pedidoId, numero, totalCentavos }) => {
    if (!pixLigado) return null;
    const copiaECola = `PIX-DIRETO-${numero}-${totalCentavos}`;
    await congelarCobrancaPix(ctx.banco, { pedidoId, empresaId, txid: `JAATESTE${numero}`, valorCentavos: totalCentavos, copiaECola });
    return { copiaECola };
  },
  liberadoPara: () => true,
};

const cifragem = criarCifragem(randomBytes(32));
const ctx = criarAmbienteIntegracao({ telefones: ["+5531987260005", "+5531987260006"], prefixoIp: "198.18.251.", pixDireto, cifragemPagamentos: cifragem, mercadoPago });
const dependencias = () => ({ banco: ctx.banco, cifragem, mercadoPago, eventosPedidos: ctx.eventosPedidos });

let dona: Pessoa;
let liberada: Empresa;
let foraDaLista: Empresa;
let produtoId = "";
let produtoForaId = "";
const usuariosVisitantes = new Set<string>();
let ip = 20;

async function criarVisitante(empresa: Empresa): Promise<Pessoa> {
  const semSessao: Pessoa = { cookie: "", identidadeId: "", nomeExibicao: "Visitante", ip: `198.18.251.${ip++}` };
  const resposta = await ctx.api(semSessao, "POST", "/visitantes", { compraRapidaEmpresaIdentidadeId: empresa.identidadeId });
  assert.equal(resposta.statusCode, 201, resposta.body);
  const cookie = resposta.cookies.find((c) => c.name === "better-auth.session_token");
  assert.ok(cookie);
  const visitante: VisitanteAtual = resposta.json();
  const [linha] = await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, visitante.identidadeId));
  if (linha?.usuarioId) usuariosVisitantes.add(linha.usuarioId);
  return { cookie: `${cookie.name}=${cookie.value}`, identidadeId: visitante.identidadeId, nomeExibicao: visitante.nomeExibicao, ip: semSessao.ip };
}

// O visitante não tem e-mail na conta: informa o dele na compra (a regra do e-mail tem testes próprios abaixo).
const comprar = (quem: Pessoa, extra: Record<string, unknown> = {}, empresa = liberada, produto = produtoId) =>
  ctx.api(quem, "POST", "/pedidos/compra-rapida", { idCliente: randomUUID(), empresaIdentidadeId: empresa.identidadeId, itens: [{ produtoId: produto, quantidade: 1 }], emailPagador: EMAIL_CLIENTE, ...extra });

async function conectar(empresa: Empresa, opcoes: { expiraEm?: Date; conta?: string; token?: string } = {}) {
  const valores = {
    contaExternaId: opcoes.conta ?? CONTA,
    accessTokenCifrado: cifragem.cifrar(opcoes.token ?? TOKEN),
    refreshTokenCifrado: cifragem.cifrar(REFRESH),
    escopo: "read write offline_access",
    modoTeste: true,
    expiraEm: opcoes.expiraEm ?? new Date(Date.now() + 100 * 86_400_000),
    revogadaEm: null,
  };
  await ctx.banco
    .insert(conexoesProvedorPagamento)
    .values({ empresaId: empresa.id, provedor: "mercado_pago", ...valores })
    .onConflictDoUpdate({ target: [conexoesProvedorPagamento.empresaId, conexoesProvedorPagamento.provedor], set: valores });
}

function assinar(dataId: string, idRequisicao: string, ts = String(Date.now()), segredo = SEGREDO) {
  const v1 = createHmac("sha256", segredo).update(`id:${dataId};request-id:${idRequisicao};ts:${ts};`).digest("hex");
  return { "x-signature": `ts=${ts},v1=${v1}`, "x-request-id": idRequisicao };
}

async function webhookOrder(orderId: string, opcoes: { segredo?: string; acao?: string } = {}) {
  const idRequisicao = randomUUID();
  return ctx.api(
    null,
    "POST",
    `/pagamentos/webhooks/mercado_pago?data.id=${orderId}&type=order`,
    { type: "order", action: opcoes.acao ?? "order.processed", api_version: "v1", live_mode: false, user_id: Number(CONTA), data: { id: orderId } },
    assinar(orderId, idRequisicao, undefined, opcoes.segredo),
  );
}

const cobrancaDoPedido = async (pedidoId: string) => {
  const linhas = await ctx.banco.select().from(cobrancasProvedorPagamento).where(eq(cobrancasProvedorPagamento.pedidoId, pedidoId));
  return linhas.sort((a, b) => a.id.localeCompare(b.id));
};
const pedidoNoBanco = async (pedidoId: string) => (await ctx.banco.select().from(pedidos).where(eq(pedidos.id, pedidoId)))[0];
const provedoresNaCentral = async (empresa: Empresa) => centralPagamentosSchema.parse((await ctx.api(dona, "GET", `/empresas/${empresa.id}/pagamentos/provedores`)).json()).provedores;

before(async () => {
  await ctx.iniciar();
  dona = await ctx.criarPessoa(0, `${PREFIXO}_dona`, "Dona");
  const criar = async (nome: string, sufixo: string) => {
    const criada = await ctx.api(dona, "POST", "/empresas", { nome, nomeUsuario: `${PREFIXO}_${sufixo}`, slug: `${PREFIXO}-${sufixo}`, tipoEmpresaId: ID_TIPO_EMPRESA.lanchonete });
    assert.equal(criada.statusCode, 201, criada.body);
    const empresa = empresaSchema.parse(criada.json());
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${empresa.id}/capacidades/compra_rapida`, { ativa: true })).statusCode, 200);
    const produto = await ctx.api(dona, "POST", `/empresas/${empresa.id}/produtos`, { nome: "Pastel", precoCentavos: 1500 });
    assert.equal(produto.statusCode, 201, produto.body);
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${empresa.id}/produtos/${produto.json().id}/compra-rapida`, { ativa: true })).statusCode, 200);
    return { empresa, produtoId: produto.json().id as string };
  };
  ({ empresa: liberada, produtoId } = await criar("Lanchonete Liberada", "a"));
  ({ empresa: foraDaLista, produtoId: produtoForaId } = await criar("Lanchonete Fora", "b"));
  empresasLiberadas.add(liberada.id);
  await conectar(liberada);
  // A empresa fora da lista até tem conexão gravada: mesmo assim nada do Mercado Pago vale para ela.
  await conectar(foraDaLista);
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
  for (const empresa of [liberada, foraDaLista]) {
    if (!empresa) continue;
    await ctx.banco.delete(eventosProvedorPagamento).where(eq(eventosProvedorPagamento.empresaId, empresa.id));
    await ctx.banco.delete(conexoesProvedorPagamento).where(eq(conexoesProvedorPagamento.empresaId, empresa.id));
    await ctx.banco.delete(ativacoesProvedorPagamento).where(eq(ativacoesProvedorPagamento.empresaId, empresa.id));
    await ctx.banco.delete(capacidadesEmpresa).where(eq(capacidadesEmpresa.empresaId, empresa.id));
  }
  await ctx.banco.delete(notificacoesProvedorPagamento).where(eq(notificacoesProvedorPagamento.contaExternaId, CONTA));
  await ctx.encerrar();
});

describe("liberação controlada", () => {
  it("empresa fora da lista: Mercado Pago invisível na Central, conexão e conciliação recusadas (404), Compra Rápida segue fechada sem Pix direto", async () => {
    assert.deepEqual(
      (await provedoresNaCentral(foraDaLista)).map((provedor) => provedor.id),
      ["pix_direto"],
    );
    assert.equal((await ctx.api(dona, "POST", `/empresas/${foraDaLista.id}/pagamentos/provedores/mercado_pago/conexao`)).statusCode, 404);
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${foraDaLista.id}/pagamentos/provedores/mercado_pago/ativacao`, { ativo: true })).statusCode, 404);
    assert.equal((await ctx.api(dona, "POST", `/empresas/${foraDaLista.id}/pagamentos/conciliar`)).statusCode, 404);
    assert.equal((await ctx.api(null, "GET", `/publico/empresas/${foraDaLista.identidadeId}/compra-rapida`)).statusCode, 404);
    // Chamada direta de compra também é recusada (a loja está fechada para quem não tem provedor pronto).
    const visitante = await criarVisitante(liberada);
    const compra = await comprar(visitante, {}, foraDaLista, produtoForaId);
    assert.equal(compra.statusCode, 409, compra.body);
    assert.equal(compra.json().codigo, "COMPRA_RAPIDA_INDISPONIVEL");
  });

  it("empresa liberada: aparece configurado, com confirmação automática e liberado para cobrar", async () => {
    const mp = (await provedoresNaCentral(liberada)).find((provedor) => provedor.id === "mercado_pago");
    assert.equal(mp?.conexao.situacao, "configurada");
    assert.equal(mp?.liberadoParaUso, true);
    assert.equal(mp?.ativo, true);
    assert.ok(mp?.capacidades.includes("confirmacao_automatica"));
  });
});

describe("provedor escolhido pelo SERVIDOR (o cliente só toca Pagar)", () => {
  const publica = async () => ctx.api(null, "GET", `/publico/empresas/${liberada.identidadeId}/compra-rapida`);
  const provedorNaGestao = async (pedidoId: string) => {
    const lista = (await ctx.api(dona, "GET", `/empresas/${liberada.id}/pedidos?limite=50&compraRapida=sim`)).json();
    const daLista = lista.pedidos.find((item: { id: string }) => item.id === pedidoId)?.provedorPagamento;
    const doDetalhe = (await ctx.api(dona, "GET", `/empresas/${liberada.id}/pedidos/${pedidoId}`)).json().provedorPagamento;
    assert.equal(daLista, doDetalhe);
    return daLista;
  };

  it("a página pública não oferece provedor nenhum (nada de escolha de instituição)", async () => {
    pixLigado = true;
    const resposta = await publica();
    assert.equal(resposta.statusCode, 200, resposta.body);
    assert.equal("formasPagamento" in resposta.json(), false);
    compraRapidaPublicaSchema.parse(resposta.json());
  });

  it("só o Mercado Pago pronto: aberta e cobra pelo Mercado Pago", async () => {
    pixLigado = false;
    assert.equal((await publica()).statusCode, 200);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(await criarVisitante(liberada))).json());
    assert.equal(pedido.cobrancaPix?.confirmacaoAutomatica, true);
    assert.equal(await provedorNaGestao(pedido.id), "mercado_pago");
  });

  it("os dois prontos: o AUTOMÁTICO ganha, mesmo que uma aba antiga peça o Pix direto", async () => {
    pixLigado = true;
    try {
      const criado = await comprar(await criarVisitante(liberada), { provedorPagamento: "pix_direto" });
      assert.equal(criado.statusCode, 201, criado.body);
      const pedido = pedidoCompraRapidaSchema.parse(criado.json());
      assert.match(pedido.cobrancaPix?.copiaECola ?? "", /^MP-PIX-/);
      assert.equal(pedido.cobrancaPix?.confirmacaoAutomatica, true);
      assert.equal(await provedorNaGestao(pedido.id), "mercado_pago");
    } finally {
      pixLigado = false;
    }
  });

  it("automático indisponível (desativado na Central): Pix direto, confirmação manual, e o gestor vê 'pix_direto'", async () => {
    pixLigado = true;
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${liberada.id}/pagamentos/provedores/mercado_pago/ativacao`, { ativo: false })).statusCode, 200);
    try {
      const criado = await comprar(await criarVisitante(liberada), { emailPagador: undefined });
      assert.equal(criado.statusCode, 201, criado.body);
      const pedido = pedidoCompraRapidaSchema.parse(criado.json());
      assert.match(pedido.cobrancaPix?.copiaECola ?? "", /^PIX-DIRETO-/);
      assert.equal(pedido.cobrancaPix?.confirmacaoAutomatica, undefined);
      assert.equal((await cobrancaDoPedido(pedido.id)).length, 0);
      assert.equal(await provedorNaGestao(pedido.id), "pix_direto");
      // Pago ≠ concluído: confirmar o pagamento não conclui o pedido.
      const confirmado = await ctx.api(dona, "POST", `/empresas/${liberada.id}/pedidos/${pedido.id}/confirmar-pagamento`);
      assert.equal(confirmado.statusCode, 200, confirmado.body);
      assert.equal((await pedidoNoBanco(pedido.id))?.status, "recebido");
    } finally {
      assert.equal((await ctx.api(dona, "PUT", `/empresas/${liberada.id}/pagamentos/provedores/mercado_pago/ativacao`, { ativo: true })).statusCode, 200);
      pixLigado = false;
    }
  });

  it("Pix direto DESATIVADO pela empresa: nunca usado, mesmo com o Mercado Pago fora; sem provedor, a loja fecha", async () => {
    pixLigado = true;
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${liberada.id}/pagamentos/provedores/pix_direto/ativacao`, { ativo: false })).statusCode, 200);
    try {
      const criado = await comprar(await criarVisitante(liberada));
      assert.match(pedidoCompraRapidaSchema.parse(criado.json()).cobrancaPix?.copiaECola ?? "", /^MP-PIX-/);
      assert.equal((await ctx.api(dona, "PUT", `/empresas/${liberada.id}/pagamentos/provedores/mercado_pago/ativacao`, { ativo: false })).statusCode, 200);
      assert.equal((await publica()).statusCode, 404);
      assert.equal((await comprar(await criarVisitante(liberada))).statusCode, 409);
    } finally {
      assert.equal((await ctx.api(dona, "PUT", `/empresas/${liberada.id}/pagamentos/provedores/mercado_pago/ativacao`, { ativo: true })).statusCode, 200);
      // Reativar o Pix direto pela rota exige a chave real cadastrada (o Pix deste teste é falso): volta pelo banco.
      await ctx.banco.delete(ativacoesProvedorPagamento).where(and(eq(ativacoesProvedorPagamento.empresaId, liberada.id), eq(ativacoesProvedorPagamento.provedor, "pix_direto")));
      pixLigado = false;
    }
  });

  it("resultado INCERTO na criação: nada de Pix direto nem segunda order; a nova tentativa usa a MESMA chave", async () => {
    pixLigado = true;
    criacaoIncerta = true;
    try {
      const cliente = await criarVisitante(liberada);
      const criado = await comprar(cliente);
      assert.equal(criado.statusCode, 201, criado.body);
      const pedido = pedidoCompraRapidaSchema.parse(criado.json());
      assert.doesNotMatch(pedido.cobrancaPix?.copiaECola ?? "", /^PIX-DIRETO-/);
      const [reserva] = await cobrancaDoPedido(pedido.id);
      assert.equal(reserva?.situacao, "criando");
      // Ler de novo enquanto incerto: continua preso à mesma reserva, sem Pix direto.
      const relido = pedidoCompraRapidaSchema.parse((await ctx.api(cliente, "GET", `/pedidos/compra-rapida/${pedido.id}`)).json());
      assert.doesNotMatch(relido.cobrancaPix?.copiaECola ?? "", /^PIX-DIRETO-/);
      criacaoIncerta = false;
      const recuperado = pedidoCompraRapidaSchema.parse((await ctx.api(cliente, "GET", `/pedidos/compra-rapida/${pedido.id}`)).json());
      const todas = await cobrancaDoPedido(pedido.id);
      assert.equal(todas.length, 1);
      assert.equal(todas[0]?.id, reserva.id);
      assert.equal(recuperado.cobrancaPix?.copiaECola, `MP-PIX-${todas[0]?.idExterno}`);
      assert.equal(new Set(criacoes.filter((criacao) => criacao.referencia === reserva.id).map((criacao) => criacao.chave)).size, 1);
    } finally {
      criacaoIncerta = false;
      pixLigado = false;
    }
  });
});

describe("cobrança pelo Mercado Pago e confirmação automática", () => {
  let cliente: Pessoa;
  let pedidoId = "";
  let orderId = "";

  before(async () => {
    pixLigado = false;
    cliente = await criarVisitante(liberada);
  });

  it("cria a order na conta DA EMPRESA (token dela), com chave de idempotência = referência = id da cobrança", async () => {
    const criado = await comprar(cliente);
    assert.equal(criado.statusCode, 201, criado.body);
    const pedido = pedidoCompraRapidaSchema.parse(criado.json());
    pedidoId = pedido.id;
    assert.equal(pedido.cobrancaPix?.confirmacaoAutomatica, true);
    assert.ok(pedido.cobrancaPix?.expiraEm);
    const [cobranca] = await cobrancaDoPedido(pedidoId);
    assert.ok(cobranca);
    orderId = cobranca.idExterno ?? "";
    assert.equal(pedido.cobrancaPix?.copiaECola, `MP-PIX-${orderId}`);
    assert.equal(cobranca.situacao, "pendente");
    assert.equal(cobranca.contaExternaId, CONTA);
    const criacao = criacoes.at(-1);
    assert.deepEqual(criacao, { chave: cobranca.id, token: TOKEN, valorCentavos: 1500, referencia: cobranca.id, email: EMAIL_CLIENTE });
  });

  it("ler o pedido de novo não cria outra order; a empresa vê 'confirmação automática' e NÃO pode confirmar à mão", async () => {
    const antes = criacoes.length;
    const visto = pedidoCompraRapidaSchema.parse((await ctx.api(cliente, "GET", `/pedidos/compra-rapida/${pedidoId}`)).json());
    assert.equal(visto.cobrancaPix?.copiaECola, `MP-PIX-${orderId}`);
    assert.equal(criacoes.length, antes);
    const lista = (await ctx.api(dona, "GET", `/empresas/${liberada.id}/pedidos?limite=50&compraRapida=sim`)).json();
    assert.equal(lista.pedidos.find((item: { id: string }) => item.id === pedidoId)?.confirmacaoAutomatica, true, JSON.stringify(lista).slice(0, 600));
    const detalhe = await ctx.api(dona, "GET", `/empresas/${liberada.id}/pedidos/${pedidoId}`);
    assert.equal(detalhe.json().confirmacaoAutomatica, true, detalhe.body.slice(0, 300));
    for (const rota of ["confirmar-pagamento", "confirmar-pagamento-e-concluir"]) {
      const manual = await ctx.api(dona, "POST", `/empresas/${liberada.id}/pedidos/${pedidoId}/${rota}`);
      assert.equal(manual.statusCode, 409, `${rota}: ${manual.body}`);
    }
    assert.equal((await pedidoNoBanco(pedidoId))?.pagamentoConfirmadoEm, null);
  });

  it("webhook sem assinatura válida: 401 e nada gravado", async () => {
    const antes = (await ctx.banco.select().from(notificacoesProvedorPagamento)).length;
    assert.equal((await webhookOrder(orderId, { segredo: "outro-segredo-qualquer-123" })).statusCode, 401);
    const semCabecalho = await ctx.api(null, "POST", `/pagamentos/webhooks/mercado_pago?data.id=${orderId}&type=order`, { type: "order", data: { id: orderId } });
    assert.equal(semCabecalho.statusCode, 401);
    const velho = await ctx.api(null, "POST", `/pagamentos/webhooks/mercado_pago?data.id=${orderId}&type=order`, { type: "order", data: { id: orderId } }, assinar(orderId, "req-1", String(Date.now() - 2 * 3600_000)));
    assert.equal(velho.statusCode, 401, "assinatura antiga (reenvio capturado)");
    assert.equal((await ctx.banco.select().from(notificacoesProvedorPagamento)).length, antes);
  });

  it("webhook válido com a order ainda aguardando: grava, responde 200 e não confirma nada (a verdade vem da consulta)", async () => {
    const resposta = await webhookOrder(orderId);
    assert.equal(resposta.statusCode, 200, resposta.body);
    await aguardarAte(async () => (await ctx.banco.select().from(notificacoesProvedorPagamento).where(eq(notificacoesProvedorPagamento.recursoId, orderId)))[0]?.processadaEm != null);
    assert.equal((await pedidoNoBanco(pedidoId))?.pagamentoConfirmadoEm, null);
    assert.equal((await cobrancaDoPedido(pedidoId))[0]?.situacao, "pendente");
  });

  it("valor divergente na consulta: nunca confirma", async () => {
    definirOrder(orderId, "processed", "accredited");
    valorAdulterado = "1.50";
    try {
      await webhookOrder(orderId);
      await aguardarAte(async () => (await cobrancaDoPedido(pedidoId))[0]?.detalheExterno === "divergencia_valor");
      assert.equal((await pedidoNoBanco(pedidoId))?.pagamentoConfirmadoEm, null);
      assert.equal((await cobrancaDoPedido(pedidoId))[0]?.situacao, "pendente");
    } finally {
      valorAdulterado = null;
    }
  });

  it("pago no Mercado Pago: confirmado sozinho e o CLIENTE e o BALCÃO recebem na hora; repetir o aviso não muda nada", async () => {
    const socketCliente = await ctx.conectar(cliente);
    const socketDona = await ctx.conectar(como(dona, liberada.identidadeId));
    const doCliente = coletar<EventoPedidoStatusAtualizado>(socketCliente, EVENTO_PEDIDO_STATUS_ATUALIZADO);
    const doBalcao = coletar<EventoPedidoStatusAtualizado>(socketDona, EVENTO_PEDIDO_STATUS_ATUALIZADO);

    assert.equal((await webhookOrder(orderId)).statusCode, 200);
    await aguardarAte(() => doCliente.some((evento) => evento.pedido.id === pedidoId && evento.pedido.pagamentoConfirmadoEm));
    await aguardarAte(() => doBalcao.some((evento) => evento.pedido.id === pedidoId && evento.pedido.pagamentoConfirmadoEm));
    const pedido = await pedidoNoBanco(pedidoId);
    assert.ok(pedido?.pagamentoConfirmadoEm);
    assert.equal(pedido?.pagamentoConfirmadoPorUsuarioId, null, "confirmação automática: nenhuma conta de operador");
    assert.equal((await cobrancaDoPedido(pedidoId))[0]?.situacao, "paga");

    const quando = pedido?.pagamentoConfirmadoEm?.toISOString();
    assert.equal((await webhookOrder(orderId)).statusCode, 200);
    await new Promise((resolver) => setTimeout(resolver, 200));
    assert.equal((await pedidoNoBanco(pedidoId))?.pagamentoConfirmadoEm?.toISOString(), quando);
    const visto = pedidoCompraRapidaSchema.parse((await ctx.api(cliente, "GET", `/pedidos/compra-rapida/${pedidoId}`)).json());
    assert.ok(visto.pagamentoConfirmadoEm);
    assert.equal(visto.cobrancaPix, null);
    // Pago: o balcão só conclui.
    const concluido = await ctx.api(dona, "POST", `/empresas/${liberada.id}/pedidos/${pedidoId}/avancar`, { statusAtual: "recebido" });
    assert.equal(concluido.statusCode, 200, concluido.body);
  });

  it("aviso fora de ordem (o provedor volta a dizer 'aguardando'): a cobrança paga nunca regride", async () => {
    definirOrder(orderId, "action_required", "waiting_transfer");
    await webhookOrder(orderId, { acao: "order.action_required" });
    await new Promise((resolver) => setTimeout(resolver, 200));
    assert.equal((await cobrancaDoPedido(pedidoId))[0]?.situacao, "paga");
    definirOrder(orderId, "processed", "accredited");
  });
});

describe("expiração, cancelamento, recusa e pagamento tardio", () => {
  it("Pix expirado no provedor: o pedido ganha OUTRA cobrança (chave nova); a vencida nunca volta a cobrar", async () => {
    pixLigado = false;
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    const [primeira] = await cobrancaDoPedido(pedido.id);
    assert.ok(primeira?.idExterno);
    definirOrder(primeira.idExterno, "canceled", "expired");
    await ctx.banco.update(cobrancasProvedorPagamento).set({ expiraEm: new Date(Date.now() - 1000) }).where(eq(cobrancasProvedorPagamento.id, primeira.id));
    const visto = pedidoCompraRapidaSchema.parse((await ctx.api(cliente, "GET", `/pedidos/compra-rapida/${pedido.id}`)).json());
    const todas = await cobrancaDoPedido(pedido.id);
    assert.deepEqual(
      todas.map((cobranca) => cobranca.situacao),
      ["expirada", "pendente"],
    );
    assert.notEqual(todas[1]?.id, primeira.id);
    assert.equal(visto.cobrancaPix?.copiaECola, `MP-PIX-${todas[1]?.idExterno}`);
    // O Pix novo vai para o MESMO comprador sem perguntar de novo (e-mail guardado cifrado na anterior).
    assert.equal(criacoes.at(-1)?.email, EMAIL_CLIENTE);
  });

  it("pago DEPOIS de o pedido ser cancelado: registrado como excedente, o pedido continua cancelado e o GESTOR vê o valor a devolver", async () => {
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    const [cobranca] = await cobrancaDoPedido(pedido.id);
    assert.ok(cobranca?.idExterno);
    const cancelado = await ctx.api(dona, "POST", `/empresas/${liberada.id}/pedidos/${pedido.id}/cancelar`, { statusAtual: "recebido", motivo: "Cliente desistiu" });
    assert.equal(cancelado.statusCode, 200, cancelado.body);
    assert.equal(pedidoSchema.parse(cancelado.json()).pagamentosExcedentes, undefined);
    // O dinheiro chega mesmo assim (a order já cancelada no provedor): nunca ignorado.
    definirOrder(cobranca.idExterno, "processed", "accredited");
    await webhookOrder(cobranca.idExterno);
    await aguardarAte(async () => (await cobrancaDoPedido(pedido.id))[0]?.pagamentoExcedente === true);
    const linha = await pedidoNoBanco(pedido.id);
    assert.equal(linha?.status, "cancelado");
    assert.equal(linha?.pagamentoConfirmadoEm, null);

    // Detalhe e lista da EMPRESA: o excedente aparece separado do pagamento do pedido (que continua sem confirmação).
    const detalhe = pedidoSchema.parse((await ctx.api(dona, "GET", `/empresas/${liberada.id}/pedidos/${pedido.id}`)).json());
    assert.equal(detalhe.status, "cancelado");
    assert.equal(detalhe.pagamentoConfirmadoEm, null);
    assert.equal(detalhe.pagamentosExcedentes?.length, 1);
    assert.equal(detalhe.pagamentosExcedentes?.[0]?.provedor, "mercado_pago");
    assert.equal(detalhe.pagamentosExcedentes?.[0]?.valorCentavos, pedido.totalCentavos);
    assert.ok(detalhe.pagamentosExcedentes?.[0]?.recebidoEm);
    const lista = listaPedidosEmpresaSchema.parse((await ctx.api(dona, "GET", `/empresas/${liberada.id}/pedidos?compraRapida=sim&filtro=todos`)).json());
    const naLista = lista.pedidos.find((item) => item.id === pedido.id);
    assert.equal(naLista?.pagamentosExcedentes?.[0]?.valorCentavos, pedido.totalCentavos);
    // Pedido normal na mesma lista: nenhum excedente.
    assert.ok(lista.pedidos.filter((item) => item.id !== pedido.id).every((item) => item.pagamentosExcedentes === undefined || item.pagamentosExcedentes.length > 0));
    // O CLIENTE nunca vê o excedente.
    const doCliente = (await ctx.api(cliente, "GET", `/pedidos/compra-rapida/${pedido.id}`)).json();
    assert.ok(!JSON.stringify(doCliente).includes("pagamentosExcedentes"));
  });

  it("recusa definitiva na criação: nada existe no provedor, a reserva é encerrada e cai no Pix direto se pronto", async () => {
    pixLigado = true;
    recusarCriacao = true;
    try {
      const cliente = await criarVisitante(liberada);
      const criado = await comprar(cliente);
      assert.equal(criado.statusCode, 201, criado.body);
      const pedido = pedidoCompraRapidaSchema.parse(criado.json());
      assert.match(pedido.cobrancaPix?.copiaECola ?? "", /^PIX-DIRETO-/);
      assert.deepEqual(
        (await cobrancaDoPedido(pedido.id)).map((cobranca) => [cobranca.situacao, cobranca.detalheExterno]),
        [["falhou", "recusada_na_criacao"]],
      );
    } finally {
      recusarCriacao = false;
      pixLigado = false;
    }
  });
});

describe("cancelamento pelo CLIENTE com cobrança do Mercado Pago", () => {
  it("aguardando: a order é cancelada NO PROVEDOR antes, e só então o pedido; repetir não chama o provedor de novo", async () => {
    pixLigado = false;
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    const [cobranca] = await cobrancaDoPedido(pedido.id);
    assert.ok(cobranca?.idExterno);

    const resposta = await ctx.api(cliente, "POST", `/pedidos/compra-rapida/${pedido.id}/cancelar`);
    assert.equal(resposta.statusCode, 200, resposta.body);
    assert.equal(resposta.json().status, "cancelado");
    assert.deepEqual(cancelamentos.at(-1), { id: cobranca.idExterno, chave: `cancelar-${cobranca.id}` });
    assert.equal((await cobrancaDoPedido(pedido.id))[0]?.situacao, "cancelada");
    assert.equal((await pedidoNoBanco(pedido.id))?.status, "cancelado");

    const antes = cancelamentos.length;
    assert.equal((await ctx.api(cliente, "POST", `/pedidos/compra-rapida/${pedido.id}/cancelar`)).statusCode, 200);
    assert.equal(cancelamentos.length, antes);
  });

  it("pago no provedor sem o aviso ter chegado: a consulta vem antes, o pedido é CONFIRMADO e não cancelado (409)", async () => {
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    const [cobranca] = await cobrancaDoPedido(pedido.id);
    assert.ok(cobranca?.idExterno);
    definirOrder(cobranca.idExterno, "processed", "accredited");
    const antes = cancelamentos.length;

    const resposta = await ctx.api(cliente, "POST", `/pedidos/compra-rapida/${pedido.id}/cancelar`);
    assert.equal(resposta.statusCode, 409, resposta.body);
    assert.equal(resposta.json().codigo, "PAGAMENTO_JA_CONFIRMADO");
    assert.equal(cancelamentos.length, antes);
    const linha = await pedidoNoBanco(pedido.id);
    assert.equal(linha?.status, "recebido");
    assert.ok(linha?.pagamentoConfirmadoEm);
  });

  it("provedor fora do ar ao cancelar: nada é cancelado (503) e o Pix continua o mesmo", async () => {
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    falharCancelamento = true;
    try {
      const resposta = await ctx.api(cliente, "POST", `/pedidos/compra-rapida/${pedido.id}/cancelar`);
      assert.equal(resposta.statusCode, 503, resposta.body);
      assert.equal(resposta.json().codigo, "CANCELAMENTO_INDISPONIVEL");
    } finally {
      falharCancelamento = false;
    }
    assert.equal((await pedidoNoBanco(pedido.id))?.status, "recebido");
    assert.equal((await cobrancaDoPedido(pedido.id))[0]?.situacao, "pendente");
  });
});

describe("cancelamento pela EMPRESA com cobrança do Mercado Pago", () => {
  const cancelarPelaEmpresa = (pedidoId: string, quem = dona, empresa = liberada) =>
    ctx.api(quem, "POST", `/empresas/${empresa.id}/pedidos/${pedidoId}/cancelar`, { statusAtual: "recebido", motivo: "Produto acabou" });

  it("aguardando: a order é encerrada NO PROVEDOR antes de o pedido ser cancelado; repetir não chama o provedor de novo", async () => {
    pixLigado = false;
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    const [cobranca] = await cobrancaDoPedido(pedido.id);
    assert.ok(cobranca?.idExterno);

    const resposta = await cancelarPelaEmpresa(pedido.id);
    assert.equal(resposta.statusCode, 200, resposta.body);
    assert.equal(pedidoSchema.parse(resposta.json()).status, "cancelado");
    assert.deepEqual(cancelamentos.at(-1), { id: cobranca.idExterno, chave: `cancelar-${cobranca.id}` });
    assert.equal((await cobrancaDoPedido(pedido.id))[0]?.situacao, "cancelada");

    // Toque duplo / outro operador: o pedido já não está "recebido"; o provedor não é chamado de novo.
    const antes = cancelamentos.length;
    assert.equal((await cancelarPelaEmpresa(pedido.id)).statusCode, 409);
    assert.equal(cancelamentos.length, antes);
  });

  it("pago no provedor sem o aviso ter chegado: o pedido é CONFIRMADO, não cancelado, e o gestor é avisado (409)", async () => {
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    const [cobranca] = await cobrancaDoPedido(pedido.id);
    assert.ok(cobranca?.idExterno);
    definirOrder(cobranca.idExterno, "processed", "accredited");
    const antes = cancelamentos.length;

    const resposta = await cancelarPelaEmpresa(pedido.id);
    assert.equal(resposta.statusCode, 409, resposta.body);
    assert.equal(resposta.json().codigo, "PAGAMENTO_JA_CONFIRMADO");
    assert.match(resposta.json().mensagem, /NÃO foi cancelado/);
    assert.equal(cancelamentos.length, antes);
    const linha = await pedidoNoBanco(pedido.id);
    assert.equal(linha?.status, "recebido");
    assert.ok(linha?.pagamentoConfirmadoEm);
    assert.equal((await cobrancaDoPedido(pedido.id))[0]?.pagamentoExcedente, false);
  });

  it("provedor fora do ar: o cancelamento é IMPEDIDO (503), o pedido e o Pix continuam como estavam", async () => {
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    falharCancelamento = true;
    try {
      const resposta = await cancelarPelaEmpresa(pedido.id);
      assert.equal(resposta.statusCode, 503, resposta.body);
      assert.equal(resposta.json().codigo, "CANCELAMENTO_INDISPONIVEL");
    } finally {
      falharCancelamento = false;
    }
    assert.equal((await pedidoNoBanco(pedido.id))?.status, "recebido");
    assert.equal((await cobrancaDoPedido(pedido.id))[0]?.situacao, "pendente");
    // Com o provedor de volta, o mesmo pedido cancela normalmente.
    assert.equal((await cancelarPelaEmpresa(pedido.id)).statusCode, 200);
  });

  it("guarda no banco: cobrança viva que a consulta ao provedor não enxerga impede o cancelamento (nunca cancela às cegas)", async () => {
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    // A ÚLTIMA cobrança (a que o encerramento olha) já está encerrada; uma anterior ficou PAGA sem a
    // confirmação do pedido ter sido gravada. Só a guarda do UPDATE enxerga isso — e recusa.
    const [cobranca] = await cobrancaDoPedido(pedido.id);
    assert.ok(cobranca);
    await ctx.banco.update(cobrancasProvedorPagamento).set({ situacao: "cancelada" }).where(eq(cobrancasProvedorPagamento.id, cobranca.id));
    const { id: _id, ...resto } = cobranca;
    await ctx.banco.insert(cobrancasProvedorPagamento).values({
      ...resto,
      // Id MENOR que o da cobrança do pedido: a "última" (por id, UUIDv7) continua sendo a encerrada.
      id: `00000000-0000-7000-8000-${randomBytes(6).toString("hex")}`,
      situacao: "paga",
      pagaEm: new Date(),
      idExterno: null,
      criadoEm: new Date(cobranca.criadoEm.getTime() - 60_000),
    });
    const antes = cancelamentos.length;
    const resposta = await cancelarPelaEmpresa(pedido.id);
    assert.equal(resposta.statusCode, 503, resposta.body);
    assert.equal(cancelamentos.length, antes);
    assert.equal((await pedidoNoBanco(pedido.id))?.status, "recebido");
  });

  it("isolamento: quem não opera a empresa não cancela e o provedor nem é consultado", async () => {
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    const antes = cancelamentos.length;
    // Visitante não opera empresa nenhuma (CONTA_NECESSARIA); a dona, pela empresa errada: 404.
    assert.equal((await cancelarPelaEmpresa(pedido.id, cliente)).statusCode, 403);
    assert.equal((await cancelarPelaEmpresa(pedido.id, dona, foraDaLista)).statusCode, 404);
    assert.equal(cancelamentos.length, antes);
    assert.equal((await pedidoNoBanco(pedido.id))?.status, "recebido");
  });
});

describe("conciliação sob demanda e recuperação", () => {
  it("sem webhook: a rotina consulta a cobrança em aberto e confirma o pedido", async () => {
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    const [cobranca] = await cobrancaDoPedido(pedido.id);
    assert.ok(cobranca?.idExterno);
    definirOrder(cobranca.idExterno, "processed", "accredited");
    await ctx.banco.update(cobrancasProvedorPagamento).set({ consultadaEm: new Date(Date.now() - 60_000) }).where(eq(cobrancasProvedorPagamento.id, cobranca.id));
    await executarVoltaPagamentos(dependencias());
    assert.ok((await pedidoNoBanco(pedido.id))?.pagamentoConfirmadoEm);
  });

  it("conciliação pedida pela empresa (botão): consulta agora as cobranças em aberto dela", async () => {
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    const [cobranca] = await cobrancaDoPedido(pedido.id);
    assert.ok(cobranca?.idExterno);
    definirOrder(cobranca.idExterno, "processed", "accredited");
    const resposta = await ctx.api(dona, "POST", `/empresas/${liberada.id}/pagamentos/conciliar`);
    assert.equal(resposta.statusCode, 200, resposta.body);
    assert.ok(resposta.json().atualizadas >= 1);
    assert.ok((await pedidoNoBanco(pedido.id))?.pagamentoConfirmadoEm);
  });

  it("notificação gravada e não processada (API caiu): retomada na volta seguinte", async () => {
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    const [cobranca] = await cobrancaDoPedido(pedido.id);
    assert.ok(cobranca?.idExterno);
    definirOrder(cobranca.idExterno, "processed", "accredited");
    await ctx.banco.insert(notificacoesProvedorPagamento).values({ provedor: "mercado_pago", chave: `order:order.processed:${cobranca.idExterno}`, tipo: "order", acao: "order.processed", recursoId: cobranca.idExterno, contaExternaId: CONTA });
    // Consultada agora: só a notificação (não a conciliação periódica) pode confirmar nesta volta.
    await ctx.banco.update(cobrancasProvedorPagamento).set({ consultadaEm: new Date() }).where(eq(cobrancasProvedorPagamento.id, cobranca.id));
    await executarVoltaPagamentos(dependencias());
    assert.ok((await pedidoNoBanco(pedido.id))?.pagamentoConfirmadoEm);
  });

  it("cobrança marcada paga sem a confirmação do pedido (queda entre as gravações): a rotina termina", async () => {
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    const [cobranca] = await cobrancaDoPedido(pedido.id);
    assert.ok(cobranca);
    await ctx.banco.update(cobrancasProvedorPagamento).set({ situacao: "paga", pagaEm: new Date() }).where(eq(cobrancasProvedorPagamento.id, cobranca.id));
    await executarVoltaPagamentos(dependencias());
    assert.ok((await pedidoNoBanco(pedido.id))?.pagamentoConfirmadoEm);
  });
});

describe("interruptor de cobranças novas", () => {
  it("suspensas: o Mercado Pago sai das opções (cobrança nova não nasce), mas o aviso de uma antiga ainda confirma", async () => {
    pixLigado = false;
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente)).json());
    const [cobranca] = await cobrancaDoPedido(pedido.id);
    assert.ok(cobranca?.idExterno);
    mercadoPago.novasCobrancas = false;
    try {
      assert.equal((await ctx.api(null, "GET", `/publico/empresas/${liberada.identidadeId}/compra-rapida`)).statusCode, 404);
      definirOrder(cobranca.idExterno, "processed", "accredited");
      await webhookOrder(cobranca.idExterno);
      await aguardarAte(async () => (await pedidoNoBanco(pedido.id))?.pagamentoConfirmadoEm != null);
    } finally {
      mercadoPago.novasCobrancas = true;
    }
  });
});

describe("e-mail do comprador (payer.email exigido pela Orders API)", () => {
  const pedidosDe = async (quem: Pessoa) => ctx.banco.select({ id: pedidos.id }).from(pedidos).where(eq(pedidos.clienteIdentidadeId, quem.identidadeId));
  const usuarioDe = async (quem: Pessoa) => (await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, quem.identidadeId)))[0]?.usuarioId ?? "";

  it("sem e-mail verdadeiro e só o Mercado Pago: pede o e-mail (422) ANTES de criar o pedido", async () => {
    pixLigado = false;
    const cliente = await criarVisitante(liberada);
    const resposta = await comprar(cliente, { emailPagador: undefined });
    assert.equal(resposta.statusCode, 422, resposta.body);
    assert.equal(resposta.json().codigo, "EMAIL_PAGADOR_NECESSARIO");
    assert.equal((await pedidosDe(cliente)).length, 0);
    assert.equal((await comprar(cliente, { emailPagador: "nao-e-email" })).statusCode, 400);
  });

  it("e-mail informado: vai como payer.email, guardado só cifrado e apagado quando a cobrança é paga", async () => {
    pixLigado = false;
    const cliente = await criarVisitante(liberada);
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(cliente, { emailPagador: "  Comprador.Real@Exemplo.test " })).json());
    assert.equal(criacoes.at(-1)?.email, "comprador.real@exemplo.test");
    const [cobranca] = await cobrancaDoPedido(pedido.id);
    assert.ok(cobranca?.emailPagadorCifrado && !cobranca.emailPagadorCifrado.includes("exemplo"));
    assert.equal(cifragem.decifrar(cobranca.emailPagadorCifrado), "comprador.real@exemplo.test");
    assert.ok(cobranca.idExterno);
    definirOrder(cobranca.idExterno, "processed", "accredited");
    assert.equal((await webhookOrder(cobranca.idExterno)).statusCode, 200);
    await aguardarAte(async () => (await cobrancaDoPedido(pedido.id))[0]?.situacao === "paga");
    assert.equal((await cobrancaDoPedido(pedido.id))[0]?.emailPagadorCifrado, null);
  });

  it("conta com e-mail VERIFICADO: reaproveitado sem perguntar (e prevalece sobre o informado); não verificado não vale", async () => {
    pixLigado = false;
    const cliente = await criarVisitante(liberada);
    const usuarioId = await usuarioDe(cliente);
    await ctx.banco.update(users).set({ email: `conta.${PREFIXO}@exemplo.test`, emailVerified: false }).where(eq(users.id, usuarioId));
    assert.equal((await comprar(cliente, { emailPagador: undefined })).statusCode, 422);
    await ctx.banco.update(users).set({ emailVerified: true }).where(eq(users.id, usuarioId));
    const criado = await comprar(cliente, { emailPagador: undefined });
    assert.equal(criado.statusCode, 201, criado.body);
    assert.equal(criacoes.at(-1)?.email, `conta.${PREFIXO}@exemplo.test`);
    await comprar(cliente, { emailPagador: "outro@exemplo.test" });
    assert.equal(criacoes.at(-1)?.email, `conta.${PREFIXO}@exemplo.test`);
    // O cadastro da conta não foi alterado pela compra.
    assert.equal((await ctx.banco.select({ email: users.email }).from(users).where(eq(users.id, usuarioId)))[0]?.email, `conta.${PREFIXO}@exemplo.test`);
  });

  it("os dois provedores e sem e-mail: NÃO rebaixa para o Pix direto, pede o e-mail; o Pix direto sozinho nunca pede", async () => {
    pixLigado = true;
    try {
      const cliente = await criarVisitante(liberada);
      const semEmail = await comprar(cliente, { emailPagador: undefined });
      assert.equal(semEmail.statusCode, 422, semEmail.body);
      assert.equal(semEmail.json().codigo, "EMAIL_PAGADOR_NECESSARIO");
      assert.equal((await pedidosDe(cliente)).length, 0);
      assert.equal((await ctx.api(dona, "PUT", `/empresas/${liberada.id}/pagamentos/provedores/mercado_pago/ativacao`, { ativo: false })).statusCode, 200);
      assert.equal((await comprar(cliente, { emailPagador: undefined })).statusCode, 201);
    } finally {
      assert.equal((await ctx.api(dona, "PUT", `/empresas/${liberada.id}/pagamentos/provedores/mercado_pago/ativacao`, { ativo: true })).statusCode, 200);
      pixLigado = false;
    }
  });
});

describe("token da empresa: renovação e revogação", () => {
  it("perto de vencer: renova UMA vez mesmo com chamadas simultâneas e troca o refresh token (rotação)", async () => {
    await conectar(liberada, { expiraEm: new Date(Date.now() + 86_400_000) });
    renovacoes = 0;
    const [a, b, c] = await Promise.all([1, 2, 3].map(() => obterAcessoMercadoPago(dependencias(), liberada.id)));
    assert.equal(renovacoes, 1);
    assert.equal(a?.accessToken, `${TOKEN}-r1`);
    assert.equal(b?.accessToken, `${TOKEN}-r1`);
    assert.equal(c?.accessToken, `${TOKEN}-r1`);
    const [conexao] = await ctx.banco.select().from(conexoesProvedorPagamento).where(eq(conexoesProvedorPagamento.empresaId, liberada.id));
    assert.equal(conexao && cifragem.decifrar(conexao.refreshTokenCifrado ?? ""), `${REFRESH}-r1`);
    assert.ok(conexao && conexao.expiraEm && conexao.expiraEm.getTime() > Date.now() + 170 * 86_400_000);
  });

  it("token recusado (401) pelo provedor: renova e repete a chamada", async () => {
    await conectar(liberada);
    renovacoes = 0;
    recusarTokenUmaVez = TOKEN;
    const cliente = await criarVisitante(liberada);
    const criado = await comprar(cliente);
    assert.equal(criado.statusCode, 201, criado.body);
    assert.equal(pedidoCompraRapidaSchema.parse(criado.json()).cobrancaPix?.confirmacaoAutomatica, true);
    assert.equal(renovacoes, 1);
    assert.equal(criacoes.at(-1)?.token, `${TOKEN}-r1`);
  });

  it("renovação recusada (invalid_grant): conexão revogada, Central pede reconexão e nada é cobrado por ela", async () => {
    await conectar(liberada, { expiraEm: new Date(Date.now() + 86_400_000) });
    renovarComo = "revogada";
    try {
      assert.equal(await obterAcessoMercadoPago(dependencias(), liberada.id), null);
    } finally {
      renovarComo = "ok";
    }
    const mp = (await provedoresNaCentral(liberada)).find((provedor) => provedor.id === "mercado_pago");
    assert.equal(mp?.conexao.situacao, "revogada");
    assert.ok(mp?.aviso);
    assert.equal((await ctx.api(null, "GET", `/publico/empresas/${liberada.identidadeId}/compra-rapida`)).statusCode, 404);
    await conectar(liberada);
  });

  it("aviso 'mp-connect' de desvinculação: revoga as conexões daquela conta", async () => {
    const corpo = { type: "mp-connect", action: "application.deauthorized", api_version: "v1", live_mode: false, user_id: Number(CONTA), id: 123456789, data: { id: "123456789" } };
    const idRequisicao = randomUUID();
    const resposta = await ctx.api(null, "POST", "/pagamentos/webhooks/mercado_pago?data.id=123456789&type=mp-connect", corpo, assinar("123456789", idRequisicao));
    assert.equal(resposta.statusCode, 200, resposta.body);
    await aguardarAte(async () => (await ctx.banco.select().from(conexoesProvedorPagamento).where(eq(conexoesProvedorPagamento.empresaId, liberada.id)))[0]?.revogadaEm != null);
    // A empresa fora da lista com a mesma conta também para (a revogação é da conta no provedor).
    assert.ok((await ctx.banco.select().from(conexoesProvedorPagamento).where(eq(conexoesProvedorPagamento.empresaId, foraDaLista.id)))[0]?.revogadaEm);
  });
});
