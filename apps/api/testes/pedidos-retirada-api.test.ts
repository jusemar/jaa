import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { atribuicoesEntrega, capacidadesEmpresa, destinosPedido, paradasSaida, pedidos } from "@jaa/banco/schema";
import { catalogoPublicoSchema, empresaSchema, ID_TIPO_EMPRESA, pedidoSchema, type Empresa, type Pedido } from "@jaa/contratos";
import { count, eq, inArray } from "drizzle-orm";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * RETIRADA como MODALIDADE do pedido, pela API de verdade. Dona tem três empresas: "Só entrega" (o de
 * sempre), "Só retirada" e "Ambas". Cliente pede em cada uma. Paulo é entregador da "Ambas". A
 * modalidade é decidida no servidor contra as capacidades da empresa, fica gravada no pedido e
 * retirada nunca entra na logística (nem pela API, nem pelo banco).
 */
const PREFIXO = `rt${randomUUID().slice(0, 4)}`;
const ctx = criarAmbienteIntegracao({ telefones: ["+5531987178001", "+5531987178002", "+5531987178003"], prefixoIp: "198.18.178." });

let dona: Pessoa;
let cliente: Pessoa;
let paulo: Pessoa;
let enderecoId: string;
const empresas: Record<"entrega" | "retirada" | "ambas", Empresa & { produtoId: string; conversaId: string }> = {} as never;

async function criarEmpresa(chave: keyof typeof empresas, extra: Record<string, unknown>) {
  const resposta = await ctx.api(dona, "POST", "/empresas", { nome: `Loja ${chave}`, nomeUsuario: `${PREFIXO}_${chave}`, slug: `${PREFIXO}-${chave}`, tipoEmpresaId: ID_TIPO_EMPRESA.pizzaria, ...extra });
  assert.equal(resposta.statusCode, 201, resposta.body);
  const empresa = empresaSchema.parse(resposta.json());
  const produto = await ctx.api(dona, "POST", `/empresas/${empresa.id}/produtos`, { nome: "Pizza", precoCentavos: 4000 });
  assert.equal(produto.statusCode, 201, produto.body);
  const conversaId = await ctx.abrirConversa(cliente, empresa.nomeUsuario);
  empresas[chave] = { ...empresa, produtoId: produto.json().id, conversaId };
}

function corpo(chave: keyof typeof empresas, extra: Record<string, unknown> = {}) {
  const empresa = empresas[chave];
  return { idCliente: randomUUID(), empresaIdentidadeId: empresa.identidadeId, conversaId: empresa.conversaId, itens: [{ produtoId: empresa.produtoId, quantidade: 1 }], pagamento: { forma: "cartao" }, ...extra };
}

async function pedir(chave: keyof typeof empresas, extra: Record<string, unknown>) {
  return ctx.api(cliente, "POST", "/pedidos", corpo(chave, extra));
}

async function avancar(chave: keyof typeof empresas, pedidoId: string, statusAtual: string) {
  return ctx.api(dona, "POST", `/empresas/${empresas[chave].id}/pedidos/${pedidoId}/avancar`, { statusAtual });
}

const contar = async (tabela: typeof destinosPedido | typeof atribuicoesEntrega | typeof paradasSaida, pedidoId: string) =>
  (await ctx.banco.select({ total: count() }).from(tabela).where(eq(tabela.pedidoId, pedidoId)))[0]?.total ?? 0;

before(async () => {
  await ctx.iniciar();
  dona = await ctx.criarPessoa(0, `${PREFIXO}_dona`, "Dona");
  cliente = await ctx.criarPessoa(1, `${PREFIXO}_cli`, "Cliente");
  paulo = await ctx.criarPessoa(2, `${PREFIXO}_paulo`, "Paulo");
  enderecoId = await ctx.criarEnderecoConfirmado(cliente);
  // Sem modalidades = entrega (o de sempre); as outras escolhem na criação.
  await criarEmpresa("entrega", {});
  await criarEmpresa("retirada", { modalidades: ["retirada"] });
  await criarEmpresa("ambas", { modalidades: ["entrega", "retirada"] });
});

after(async () => {
  for (const empresa of Object.values(empresas)) await ctx.banco.delete(capacidadesEmpresa).where(eq(capacidadesEmpresa.empresaId, empresa.id));
  await ctx.encerrar();
});

describe("modalidades da empresa", () => {
  it("a criação grava o que a pessoa escolheu; os tipos não trazem retirada sozinhos", () => {
    assert.deepEqual(empresas.entrega.capacidades, ["catalogo", "pedidos", "opcoes_produto", "entrega"]);
    assert.deepEqual(empresas.retirada.capacidades, ["catalogo", "pedidos", "opcoes_produto", "retirada"]);
    assert.deepEqual(empresas.ambas.capacidades, ["catalogo", "pedidos", "opcoes_produto", "entrega", "retirada"]);
  });

  it("o catálogo público diz como cada empresa entrega (o checkout pergunta só quando há duas)", async () => {
    for (const [chave, esperado] of [["entrega", ["entrega"]], ["retirada", ["retirada"]], ["ambas", ["entrega", "retirada"]]] as const) {
      const resposta = await ctx.api(cliente, "GET", `/publico/empresas/${empresas[chave].identidadeId}/catalogo`);
      assert.equal(resposta.statusCode, 200, resposta.body);
      assert.deepEqual(catalogoPublicoSchema.parse(resposta.json()).modalidades, esperado, chave);
    }
  });
});

describe("pedido de RETIRADA", () => {
  let pedido: Pedido;

  it("sem endereço, sem frete, sem destino; modalidade gravada", async () => {
    const resposta = await pedir("retirada", { modalidade: "retirada" });
    assert.equal(resposta.statusCode, 201, resposta.body);
    pedido = pedidoSchema.parse(resposta.json());
    assert.equal(pedido.modalidade, "retirada");
    assert.equal(pedido.destino, null);
    assert.deepEqual([pedido.freteOriginalCentavos, pedido.freteFinalCentavos, pedido.zonaEntregaNome], [0, 0, null]);
    assert.equal(pedido.totalCentavos, 4000);
    assert.equal(await contar(destinosPedido, pedido.id), 0);
    // O cliente relê e a empresa lista com a mesma modalidade; o card da conversa também a traz.
    assert.equal((await ctx.api(cliente, "GET", `/pedidos/${pedido.id}`)).json().modalidade, "retirada");
    const lista = (await ctx.api(dona, "GET", `/empresas/${empresas.retirada.id}/pedidos`)).json();
    assert.equal(lista.pedidos.find((item: { id: string }) => item.id === pedido.id)?.modalidade, "retirada");
    const mensagens = (await ctx.api(cliente, "GET", `/conversas/${empresas.retirada.conversaId}/mensagens`)).json();
    assert.equal(mensagens.mensagens.find((mensagem: { pedido?: { id: string } }) => mensagem.pedido?.id === pedido.id)?.pedido.modalidade, "retirada");
  });

  it("repetir a mesma tentativa devolve o MESMO pedido", async () => {
    const primeiro = corpo("retirada", { modalidade: "retirada" });
    const a = await ctx.api(cliente, "POST", "/pedidos", primeiro);
    const b = await ctx.api(cliente, "POST", "/pedidos", primeiro);
    assert.deepEqual([a.statusCode, b.statusCode], [201, 200]);
    assert.equal(a.json().id, b.json().id);
  });

  it("a empresa conduz: em preparação → pronto → retirado (sem 'saiu para entrega')", async () => {
    for (const [de, para] of [["recebido", "em_preparacao"], ["em_preparacao", "pronto"], ["pronto", "entregue"]] as const) {
      const resposta = await avancar("retirada", pedido.id, de);
      assert.equal(resposta.statusCode, 200, resposta.body);
      assert.equal(resposta.json().status, para);
    }
    assert.equal(await contar(atribuicoesEntrega, pedido.id), 0);
    assert.equal(await contar(paradasSaida, pedido.id), 0);
  });

  it("payload manipulado: retirada com endereço é recusada; frete do cliente não entra", async () => {
    const comEndereco = await pedir("retirada", { modalidade: "retirada", enderecoId });
    assert.equal(comEndereco.statusCode, 400, comEndereco.body);
    const comFrete = await pedir("retirada", { modalidade: "retirada", freteFinalCentavos: 0 });
    assert.equal(comFrete.statusCode, 400);
    const inventada = await pedir("retirada", { modalidade: "drone", enderecoId });
    assert.equal(inventada.statusCode, 400);
  });
});

describe("a empresa só aceita o que oferece (servidor é a fonte da verdade)", () => {
  it("empresa sem retirada recusa retirada; sem entrega recusa entrega — nada é criado", async () => {
    // Conta só os pedidos destas duas empresas (outros arquivos de teste rodam ao mesmo tempo).
    const contarDestas = async () =>
      (await ctx.banco.select({ total: count() }).from(pedidos).where(inArray(pedidos.empresaId, [empresas.entrega.id, empresas.retirada.id])))[0]?.total ?? 0;
    const antes = await contarDestas();
    const retirada = await pedir("entrega", { modalidade: "retirada" });
    assert.equal(retirada.statusCode, 409);
    assert.equal(retirada.json().codigo, "MODALIDADE_INDISPONIVEL");
    const entrega = await pedir("retirada", { modalidade: "entrega", enderecoId });
    assert.equal(entrega.statusCode, 409);
    assert.match(entrega.json().mensagem, /retirar no local/);
    // Cliente antigo (APK 0.7.0, sem o campo) é entrega: na "Só retirada" recebe a mesma recusa clara.
    assert.equal((await pedir("retirada", { enderecoId })).json().codigo, "MODALIDADE_INDISPONIVEL");
    assert.equal(await contarDestas(), antes);
  });

  it("cliente antigo (sem modalidade) continua pedindo entrega normalmente", async () => {
    const resposta = await pedir("entrega", { enderecoId });
    assert.equal(resposta.statusCode, 201, resposta.body);
    assert.equal(resposta.json().modalidade, "entrega");
    assert.notEqual(resposta.json().destino, null);
  });
});

describe("empresa com AMBAS: entrega segue o fluxo de sempre; retirada fica fora da logística", () => {
  let entrega: Pedido;
  let retirada: Pedido;
  let entregadorId: string;

  before(async () => {
    entregadorId = await ctx.criarEntregadorAtivo(dona, empresas.ambas.id, paulo, `${PREFIXO}_paulo`);
    entrega = pedidoSchema.parse((await pedir("ambas", { modalidade: "entrega", enderecoId })).json());
    retirada = pedidoSchema.parse((await pedir("ambas", { modalidade: "retirada" })).json());
    for (const id of [entrega.id, retirada.id]) {
      for (const de of ["recebido", "em_preparacao"]) assert.equal((await avancar("ambas", id, de)).statusCode, 200);
    }
  });

  it("entrega: tem destino; pronto não 'sai' por clique da empresa e recebe entregador", async () => {
    assert.equal(entrega.modalidade, "entrega");
    assert.equal(await contar(destinosPedido, entrega.id), 1);
    assert.equal((await avancar("ambas", entrega.id, "pronto")).statusCode, 409);
    const atribuir = await ctx.api(dona, "POST", `/empresas/${empresas.ambas.id}/pedidos/${entrega.id}/entrega`, { entregadorId });
    assert.equal(atribuir.statusCode, 200, atribuir.body);
    assert.equal(await contar(atribuicoesEntrega, entrega.id), 1);
  });

  it("retirada: atribuir entregador é recusado e nada entra na logística (nem pelo banco)", async () => {
    const atribuir = await ctx.api(dona, "POST", `/empresas/${empresas.ambas.id}/pedidos/${retirada.id}/entrega`, { entregadorId });
    assert.equal(atribuir.statusCode, 409);
    assert.equal(atribuir.json().codigo, "MODALIDADE_INDISPONIVEL");
    assert.equal(await contar(atribuicoesEntrega, retirada.id), 0);
    assert.equal(await contar(paradasSaida, retirada.id), 0);
    await assert.rejects(ctx.banco.insert(atribuicoesEntrega).values({ pedidoId: retirada.id, empresaId: empresas.ambas.id, entregadorId, atribuidoPorUsuarioId: null } as never));
    // A modalidade é histórico: não muda depois de criado.
    await assert.rejects(ctx.banco.update(pedidos).set({ modalidade: "entrega" }).where(eq(pedidos.id, retirada.id)));
  });

  it("desligar a entrega com pedido de entrega em andamento é recusado; desligar a retirada não", async () => {
    const entregaEmUso = await ctx.api(dona, "PUT", `/empresas/${empresas.ambas.id}/capacidades/entrega`, { ativa: false });
    assert.equal(entregaEmUso.statusCode, 409);
    assert.equal(entregaEmUso.json().codigo, "CAPACIDADE_EM_USO");
    const semRetirada = await ctx.api(dona, "PUT", `/empresas/${empresas.ambas.id}/capacidades/retirada`, { ativa: false });
    assert.equal(semRetirada.statusCode, 200, semRetirada.body);
    assert.deepEqual(semRetirada.json().capacidades, ["catalogo", "pedidos", "opcoes_produto", "entrega"]);
    // O pedido de retirada já feito continua retirada e a empresa ainda o conclui.
    assert.equal((await avancar("ambas", retirada.id, "pronto")).json().status, "entregue");
    assert.equal((await ctx.api(cliente, "GET", `/pedidos/${retirada.id}`)).json().modalidade, "retirada");
  });

  it("na 'Só retirada', desligar a última modalidade leva os pedidos junto — só sem pedido em andamento", async () => {
    const emUso = await ctx.api(dona, "PUT", `/empresas/${empresas.retirada.id}/capacidades/retirada`, { ativa: false });
    assert.equal(emUso.statusCode, 409);
    assert.equal(emUso.json().codigo, "CAPACIDADE_EM_USO");
    // A empresa cancela o pendente (o da tentativa repetida) e aí pode desligar.
    const lista = (await ctx.api(dona, "GET", `/empresas/${empresas.retirada.id}/pedidos`)).json() as { pedidos: { id: string; status: string }[] };
    for (const pendente of lista.pedidos.filter((item) => item.status === "recebido")) {
      const cancelado = await ctx.api(dona, "POST", `/empresas/${empresas.retirada.id}/pedidos/${pendente.id}/cancelar`, { statusAtual: "recebido", motivo: "Pedido duplicado" });
      assert.equal(cancelado.statusCode, 200, cancelado.body);
    }
    const resposta = await ctx.api(dona, "PUT", `/empresas/${empresas.retirada.id}/capacidades/retirada`, { ativa: false });
    assert.equal(resposta.statusCode, 200, resposta.body);
    assert.deepEqual(resposta.json().capacidades, ["catalogo", "opcoes_produto"]);
    // Religar a retirada traz os pedidos de volta, sem a entrega.
    const religar = await ctx.api(dona, "PUT", `/empresas/${empresas.retirada.id}/capacidades/retirada`, { ativa: true });
    assert.deepEqual(religar.json().capacidades, ["catalogo", "pedidos", "opcoes_produto", "retirada"]);
  });
});

describe("consulta leve das modalidades (checkout de carrinho já montado)", () => {
  it("devolve só as modalidades, sem sessão; empresa inexistente = 404", async () => {
    const resposta = await ctx.api(null, "GET", `/publico/empresas/${empresas.entrega.identidadeId}/modalidades`);
    assert.equal(resposta.statusCode, 200, resposta.body);
    assert.deepEqual(resposta.json(), { modalidades: ["entrega"] });
    assert.equal((await ctx.api(null, "GET", `/publico/empresas/${randomUUID()}/modalidades`)).statusCode, 404);
  });
});
