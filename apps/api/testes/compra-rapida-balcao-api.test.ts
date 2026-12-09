import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { capacidadesEmpresa, cobrancasPix, identidades, pedidos, users } from "@jaa/banco/schema";
import { ID_TIPO_EMPRESA, aparenciaCompraRapidaSchema, compraRapidaPublicaSchema, empresaSchema, pedidoCompraRapidaSchema, type Empresa, type VisitanteAtual } from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { criarPixDireto } from "../src/features/pix/lib/pix-direto-banco.js";
import type { PixDireto } from "../src/features/pedidos/lib/pix-direto.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * COMPRA RÁPIDA NO BALCÃO E NO TABLET: o que a página `/@usuario/balcao` lê (abas = categorias reais),
 * a convivência com os pedidos tradicionais, o isolamento entre clientes consecutivos do autoatendimento
 * (cada um com sua sessão de visitante, encerrada ao terminar) e o TxId com duas empresas na MESMA chave.
 * Pix direto de verdade (BR Code gerado no servidor); nenhuma chave real, nenhum pagamento.
 */
const PREFIXO = `bc${randomUUID().slice(0, 4)}`;
let real: PixDireto | null = null;
const pixDireto: PixDireto = {
  empresaRecebe: (empresaId) => (real ? real.empresaRecebe(empresaId) : Promise.resolve(false)),
  cobranca: (pedido) => (real ? real.cobranca(pedido) : Promise.resolve(null)),
  liberadoPara: () => true,
};
const ctx = criarAmbienteIntegracao({ telefones: ["+5531987241001", "+5531987241002"], prefixoIp: "198.18.241.", pixDireto });
const CHAVE_DE_TESTE = { tipoChave: "aleatoria", chave: "123e4567-e12b-12d1-a456-426655440000", nomeRecebedor: "Loja de Teste", cidade: "Belo Horizonte" };

let dona: Pessoa;
let outraConta: Pessoa;
let restaurante: Empresa;
let segundaLoja: Empresa;
const produto: Record<string, string> = {};
const categoria: Record<string, string> = {};
const usuariosVisitantes = new Set<string>();
let ipVisitante = 10;

async function criarVisitante(empresa: Empresa): Promise<Pessoa> {
  const ip = `198.18.241.${ipVisitante++}`;
  const resposta = await ctx.api({ cookie: "", identidadeId: "", nomeExibicao: "Visitante", ip }, "POST", "/visitantes", { compraRapidaEmpresaIdentidadeId: empresa.identidadeId });
  assert.equal(resposta.statusCode, 201, resposta.body);
  const cookie = resposta.cookies.find((c) => c.name === "better-auth.session_token");
  assert.ok(cookie);
  const visitante: VisitanteAtual = resposta.json();
  const [linha] = await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, visitante.identidadeId));
  if (linha?.usuarioId) usuariosVisitantes.add(linha.usuarioId);
  return { cookie: `${cookie.name}=${cookie.value}`, identidadeId: visitante.identidadeId, nomeExibicao: visitante.nomeExibicao, ip };
}

const comprar = (quem: Pessoa, empresa: Empresa, itens: Array<{ produtoId: string; quantidade: number }>, idCliente = randomUUID()) =>
  ctx.api(quem, "POST", "/pedidos/compra-rapida", { idCliente, empresaIdentidadeId: empresa.identidadeId, itens });

async function criarEmpresa(nome: string, sufixo: string): Promise<Empresa> {
  const criada = await ctx.api(dona, "POST", "/empresas", { nome, nomeUsuario: `${PREFIXO}_${sufixo}`, slug: `${PREFIXO}-${sufixo}`, tipoEmpresaId: ID_TIPO_EMPRESA.restaurante });
  assert.equal(criada.statusCode, 201, criada.body);
  return empresaSchema.parse(criada.json());
}

async function criarProduto(empresa: Empresa, nome: string, precoCentavos: number, categoriaId?: string, compraRapida = true): Promise<string> {
  const criado = await ctx.api(dona, "POST", `/empresas/${empresa.id}/produtos`, { nome, precoCentavos, ...(categoriaId ? { categoriaId } : {}) });
  assert.equal(criado.statusCode, 201, criado.body);
  const id: string = criado.json().id;
  if (compraRapida) assert.equal((await ctx.api(dona, "PUT", `/empresas/${empresa.id}/produtos/${id}/compra-rapida`, { ativa: true })).statusCode, 200);
  return id;
}

before(async () => {
  await ctx.iniciar();
  real = criarPixDireto(ctx.banco);
  dona = await ctx.criarPessoa(0, `${PREFIXO}_dona`, "Dona");
  outraConta = await ctx.criarPessoa(1, `${PREFIXO}_outra`, "Outra conta");

  // Restaurante que vende SÓ pela Compra Rápida (a entrega que o tipo traz é desligada).
  restaurante = await criarEmpresa("Restaurante Sabor de Teste", "sabor");
  assert.equal((await ctx.api(dona, "PUT", `/empresas/${restaurante.id}/capacidades/compra_rapida`, { ativa: true })).statusCode, 200);
  assert.equal((await ctx.api(dona, "PUT", `/empresas/${restaurante.id}/capacidades/entrega`, { ativa: false })).statusCode, 200);
  for (const [nome, posicao] of [["Bebidas", 1], ["Pratos", 0], ["Sobremesas", 2]] as const) {
    const criada = await ctx.api(dona, "POST", `/empresas/${restaurante.id}/categorias`, { nome, posicao });
    assert.equal(criada.statusCode, 201, criada.body);
    categoria[nome] = criada.json().id;
  }
  produto.refri = await criarProduto(restaurante, "Refrigerante", 500, categoria.Bebidas);
  produto.prato = await criarProduto(restaurante, "Prato feito", 1000, categoria.Pratos);
  produto.suco = await criarProduto(restaurante, "Suco", 600, categoria.Bebidas);
  produto.bala = await criarProduto(restaurante, "Bala", 100);
  // Fora da Compra Rápida e indisponível: não aparecem; a categoria dele não vira aba vazia.
  produto.pudim = await criarProduto(restaurante, "Pudim", 800, categoria.Sobremesas, false);
  produto.agua = await criarProduto(restaurante, "Água", 300, categoria.Bebidas);
  assert.equal((await ctx.api(dona, "PATCH", `/empresas/${restaurante.id}/produtos/${produto.agua}`, { disponibilidade: "indisponivel" })).statusCode, 200);
});

after(async () => {
  const ids = [...usuariosVisitantes];
  if (ids.length > 0) {
    const doVisitante = ctx.banco.select({ id: identidades.id }).from(identidades).where(inArray(identidades.usuarioId, ids));
    await ctx.banco.delete(pedidos).where(inArray(pedidos.clienteIdentidadeId, doVisitante));
    await ctx.banco.delete(identidades).where(inArray(identidades.usuarioId, ids));
    await ctx.banco.delete(users).where(inArray(users.id, ids));
  }
  for (const empresa of [restaurante, segundaLoja]) if (empresa) await ctx.banco.delete(capacidadesEmpresa).where(eq(capacidadesEmpresa.empresaId, empresa.id));
  await ctx.encerrar();
});

describe("página do balcão: abas = categorias reais do catálogo", () => {
  it("sem chave Pix a compra rápida segue fechada (o link de sempre não depende dela)", async () => {
    assert.equal((await ctx.api(outraConta, "GET", `/publico/empresas/${restaurante.identidadeId}/compra-rapida`)).statusCode, 404);
    assert.equal((await ctx.api(outraConta, "GET", `/publico/empresas/${restaurante.identidadeId}/catalogo`)).statusCode, 200);
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${restaurante.id}/recebimento-pix`, CHAVE_DE_TESTE)).statusCode, 200);
  });

  it("só categorias com produto oferecido, na ordem da empresa; sem categoria vem por último; indisponível e fora da compra rápida não aparecem", async () => {
    const resposta = await ctx.api(outraConta, "GET", `/publico/empresas/${restaurante.identidadeId}/compra-rapida`);
    assert.equal(resposta.statusCode, 200, resposta.body);
    const pagina = compraRapidaPublicaSchema.parse(resposta.json());
    assert.deepEqual(
      pagina.categorias.map((c) => c.nome),
      ["Pratos", "Bebidas"],
    );
    assert.deepEqual(
      pagina.produtos.map((p) => [p.nome, p.categoriaId]),
      [
        ["Prato feito", categoria.Pratos],
        ["Refrigerante", categoria.Bebidas],
        ["Suco", categoria.Bebidas],
        ["Bala", null],
      ],
    );
  });

  it("empresa SÓ com compra rápida: catálogo visível, sem pedido pela conversa (nenhuma modalidade tradicional)", async () => {
    const modalidades = await ctx.api(outraConta, "GET", `/publico/empresas/${restaurante.identidadeId}/modalidades`);
    assert.deepEqual(modalidades.json().modalidades, []);
    assert.equal((await ctx.api(outraConta, "GET", `/publico/empresas/${restaurante.identidadeId}/recursos`)).json().pedidos, false);
  });

  it("compra rápida JUNTO com a entrega: os dois caminhos convivem", async () => {
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${restaurante.id}/capacidades/entrega`, { ativa: true })).statusCode, 200);
    try {
      assert.deepEqual((await ctx.api(outraConta, "GET", `/publico/empresas/${restaurante.identidadeId}/modalidades`)).json().modalidades, ["entrega"]);
      assert.equal((await ctx.api(outraConta, "GET", `/publico/empresas/${restaurante.identidadeId}/recursos`)).json().pedidos, true);
      assert.equal((await ctx.api(outraConta, "GET", `/publico/empresas/${restaurante.identidadeId}/compra-rapida`)).statusCode, 200);
    } finally {
      assert.equal((await ctx.api(dona, "PUT", `/empresas/${restaurante.id}/capacidades/entrega`, { ativa: false })).statusCode, 200);
    }
  });

  it("produto que ficou indisponível sai da compra; o pedido com ele é recusado", async () => {
    const visitante = await criarVisitante(restaurante);
    const recusado = await comprar(visitante, restaurante, [{ produtoId: produto.agua as string, quantidade: 1 }]);
    assert.equal(recusado.statusCode, 409, recusado.body);
    assert.equal(recusado.json().codigo, "ITENS_INVALIDOS");
  });
});

describe("autoatendimento: clientes consecutivos no MESMO tablet", () => {
  let primeiro: { visitante: Pessoa; pedidoId: string };

  it("cliente 1 compra itens de várias abas; o total é recalculado no servidor", async () => {
    const visitante = await criarVisitante(restaurante);
    const criado = await comprar(visitante, restaurante, [
      { produtoId: produto.prato as string, quantidade: 1 },
      { produtoId: produto.refri as string, quantidade: 1 },
      { produtoId: produto.suco as string, quantidade: 2 },
    ]);
    assert.equal(criado.statusCode, 201, criado.body);
    const pedido = pedidoCompraRapidaSchema.parse(criado.json());
    assert.equal(pedido.totalCentavos, 1000 + 500 + 1200);
    assert.ok(pedido.cobrancaPix);
    primeiro = { visitante, pedidoId: pedido.id };
  });

  it("'Novo atendimento' encerra a sessão do cliente 1: ela não vale mais, e o pedido continua para a empresa", async () => {
    assert.equal((await ctx.api(primeiro.visitante, "POST", "/api/auth/sign-out", {})).statusCode, 200);
    assert.equal((await ctx.api(primeiro.visitante, "GET", `/pedidos/compra-rapida/${primeiro.pedidoId}`)).statusCode, 401);

    // Encerrar a sessão não apaga a conta temporária nem o pedido nem o Pix congelado.
    const [pedido] = await ctx.banco.select({ status: pedidos.status }).from(pedidos).where(eq(pedidos.id, primeiro.pedidoId));
    assert.equal(pedido?.status, "recebido");
    assert.equal((await ctx.banco.select().from(cobrancasPix).where(eq(cobrancasPix.pedidoId, primeiro.pedidoId))).length, 1);
    const naLista = await ctx.api(dona, "GET", `/empresas/${restaurante.id}/pedidos/${primeiro.pedidoId}`);
    assert.equal(naLista.statusCode, 200, naLista.body);
  });

  it("cliente 2 (nova sessão) não vê, não lista e não reabre o pedido do cliente 1", async () => {
    const segundo = await criarVisitante(restaurante);
    assert.notEqual(segundo.identidadeId, primeiro.visitante.identidadeId);
    assert.equal((await ctx.api(segundo, "GET", `/pedidos/compra-rapida/${primeiro.pedidoId}`)).statusCode, 404);
    const lista = await ctx.api(segundo, "GET", `/pedidos/compra-rapida?empresaIdentidadeId=${restaurante.identidadeId}`);
    assert.equal(lista.statusCode, 200, lista.body);
    assert.deepEqual(lista.json().pedidos, []);
  });

  it("a empresa confirma o pagamento do cliente 1 e entrega, mesmo com a sessão dele encerrada", async () => {
    assert.equal((await ctx.api(dona, "POST", `/empresas/${restaurante.id}/pedidos/${primeiro.pedidoId}/confirmar-pagamento`)).statusCode, 200);
    const entregue = await ctx.api(dona, "POST", `/empresas/${restaurante.id}/pedidos/${primeiro.pedidoId}/avancar`, { statusAtual: "recebido" });
    assert.equal(entregue.statusCode, 200, entregue.body);
    assert.equal(entregue.json().status, "entregue");
  });

  it("outra conta não opera os pedidos nem a chave Pix desta empresa (404)", async () => {
    assert.equal((await ctx.api(outraConta, "GET", `/empresas/${restaurante.id}/pedidos/${primeiro.pedidoId}`)).statusCode, 404);
    assert.equal((await ctx.api(outraConta, "POST", `/empresas/${restaurante.id}/pedidos/${primeiro.pedidoId}/confirmar-pagamento`)).statusCode, 404);
    assert.equal((await ctx.api(outraConta, "GET", `/empresas/${restaurante.id}/recebimento-pix`)).statusCode, 404);
  });
});

describe("TxId com duas empresas na MESMA chave Pix", () => {
  it("o pedido nº 1 de cada uma tem TxId diferente", async () => {
    segundaLoja = await criarEmpresa("Segunda Loja", "segunda");
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${segundaLoja.id}/capacidades/compra_rapida`, { ativa: true })).statusCode, 200);
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${segundaLoja.id}/recebimento-pix`, CHAVE_DE_TESTE)).statusCode, 200);
    const item = await criarProduto(segundaLoja, "Prato feito", 1000);

    const daSegunda = pedidoCompraRapidaSchema.parse((await comprar(await criarVisitante(segundaLoja), segundaLoja, [{ produtoId: item, quantidade: 1 }])).json());
    const [cobrancaSegunda] = await ctx.banco.select().from(cobrancasPix).where(eq(cobrancasPix.pedidoId, daSegunda.id));
    const [cobrancaPrimeira] = await ctx.banco.select().from(cobrancasPix).where(eq(cobrancasPix.empresaId, restaurante.id)).limit(1);
    assert.ok(cobrancaSegunda && cobrancaPrimeira);
    assert.equal(daSegunda.numero, 1);
    assert.notEqual(cobrancaSegunda.txid, cobrancaPrimeira.txid);
    assert.match(cobrancaSegunda.txid, /^JAAA000001[0-9A-F]{8}$/);
  });
});

describe("aparência: layout dos produtos escolhido pelo gestor", () => {
  const rota = (empresa: Empresa) => `/empresas/${empresa.id}/compra-rapida/aparencia`;

  it("padrão é a lista, na leitura do gestor e na página pública", async () => {
    const lida = await ctx.api(dona, "GET", rota(restaurante));
    assert.equal(lida.statusCode, 200, lida.body);
    assert.deepEqual(aparenciaCompraRapidaSchema.parse(lida.json()), { layout: "lista" });
    const pagina = compraRapidaPublicaSchema.parse((await ctx.api(outraConta, "GET", `/publico/empresas/${restaurante.identidadeId}/compra-rapida`)).json());
    assert.equal(pagina.layout, "lista");
  });

  it("o gestor troca para grade e o cliente passa a receber a grade; voltar para lista também vale", async () => {
    const trocada = await ctx.api(dona, "PUT", rota(restaurante), { layout: "grade" });
    assert.equal(trocada.statusCode, 200, trocada.body);
    assert.deepEqual(trocada.json(), { layout: "grade" });
    const pagina = compraRapidaPublicaSchema.parse((await ctx.api(outraConta, "GET", `/publico/empresas/${restaurante.identidadeId}/compra-rapida`)).json());
    assert.equal(pagina.layout, "grade");
    // Só a aparência muda: os mesmos produtos, na mesma ordem.
    assert.deepEqual(pagina.produtos.map((p) => p.nome).sort(), ["Bala", "Prato feito", "Refrigerante", "Suco"]);
    // Uma empresa não muda a outra.
    assert.deepEqual((await ctx.api(dona, "GET", rota(segundaLoja))).json(), { layout: "lista" });
    assert.equal((await ctx.api(dona, "PUT", rota(restaurante), { layout: "lista" })).statusCode, 200);
    assert.equal(compraRapidaPublicaSchema.parse((await ctx.api(outraConta, "GET", `/publico/empresas/${restaurante.identidadeId}/compra-rapida`)).json()).layout, "lista");
  });

  it("valor fora das duas opções, ou campo a mais, é recusado sem mudar nada", async () => {
    assert.equal((await ctx.api(dona, "PUT", rota(restaurante), { layout: "carrossel" })).statusCode, 400);
    assert.equal((await ctx.api(dona, "PUT", rota(restaurante), { layout: "grade", empresaId: segundaLoja.id })).statusCode, 400);
    assert.equal((await ctx.api(dona, "PUT", rota(restaurante), {})).statusCode, 400);
    assert.deepEqual((await ctx.api(dona, "GET", rota(restaurante))).json(), { layout: "lista" });
  });

  it("outra conta não lê nem muda (404, sem revelar a empresa)", async () => {
    assert.equal((await ctx.api(outraConta, "GET", rota(restaurante))).statusCode, 404);
    assert.equal((await ctx.api(outraConta, "PUT", rota(restaurante), { layout: "grade" })).statusCode, 404);
    assert.deepEqual((await ctx.api(dona, "GET", rota(restaurante))).json(), { layout: "lista" });
  });

  it("empresa sem a Compra Rápida: a configuração nem existe (404)", async () => {
    const criada = await ctx.api(outraConta, "POST", "/empresas", { nome: "Loja Sem Balcão", nomeUsuario: `${PREFIXO}_sembalcao`, slug: `${PREFIXO}-sembalcao`, tipoEmpresaId: ID_TIPO_EMPRESA.restaurante });
    assert.equal(criada.statusCode, 201, criada.body);
    const semBalcao = empresaSchema.parse(criada.json());
    assert.ok(!semBalcao.capacidades.includes("compra_rapida"));
    assert.equal((await ctx.api(outraConta, "GET", rota(semBalcao))).statusCode, 404);
    assert.equal((await ctx.api(outraConta, "PUT", rota(semBalcao), { layout: "grade" })).statusCode, 404);
  });
});

describe("cancelamento pelo próprio cliente (Pix direto)", () => {
  it("aguardando pagamento: só o dono cancela; repetir devolve o mesmo cancelado; a empresa vê e não confirma depois", async () => {
    const cliente = await criarVisitante(restaurante);
    const intruso = await criarVisitante(restaurante);
    const criado = await comprar(cliente, restaurante, [{ produtoId: produto.prato as string, quantidade: 1 }]);
    assert.equal(criado.statusCode, 201, criado.body);
    const pedidoId = pedidoCompraRapidaSchema.parse(criado.json()).id;

    // Outro visitante (ex.: o próximo cliente do tablet) não alcança o pedido: 404, nada muda.
    assert.equal((await ctx.api(intruso, "POST", `/pedidos/compra-rapida/${pedidoId}/cancelar`)).statusCode, 404);
    assert.equal((await ctx.api(dona, "POST", `/pedidos/compra-rapida/${pedidoId}/cancelar`)).statusCode, 404);

    const cancelado = await ctx.api(cliente, "POST", `/pedidos/compra-rapida/${pedidoId}/cancelar`);
    assert.equal(cancelado.statusCode, 200, cancelado.body);
    const pedido = pedidoCompraRapidaSchema.parse(cancelado.json());
    assert.equal(pedido.status, "cancelado");
    assert.equal(pedido.motivoCancelamento, "Cancelado pelo cliente");
    assert.equal(pedido.cobrancaPix, null);

    const repetido = await ctx.api(cliente, "POST", `/pedidos/compra-rapida/${pedidoId}/cancelar`);
    assert.equal(repetido.statusCode, 200, repetido.body);
    assert.equal(repetido.json().status, "cancelado");

    const naEmpresa = await ctx.api(dona, "GET", `/empresas/${restaurante.id}/pedidos/${pedidoId}`);
    assert.equal(naEmpresa.json().status, "cancelado");
    assert.equal((await ctx.api(dona, "POST", `/empresas/${restaurante.id}/pedidos/${pedidoId}/confirmar-pagamento`)).statusCode, 409);
  });

  it("pago: o cliente não cancela sozinho (409) e nada muda — o balcão decide", async () => {
    const cliente = await criarVisitante(restaurante);
    const criado = await comprar(cliente, restaurante, [{ produtoId: produto.refri as string, quantidade: 1 }]);
    const pedidoId = pedidoCompraRapidaSchema.parse(criado.json()).id;
    assert.equal((await ctx.api(dona, "POST", `/empresas/${restaurante.id}/pedidos/${pedidoId}/confirmar-pagamento`)).statusCode, 200);

    const recusado = await ctx.api(cliente, "POST", `/pedidos/compra-rapida/${pedidoId}/cancelar`);
    assert.equal(recusado.statusCode, 409, recusado.body);
    assert.equal(recusado.json().codigo, "PAGAMENTO_JA_CONFIRMADO");
    const [linha] = await ctx.banco.select({ status: pedidos.status, pago: pedidos.pagamentoConfirmadoEm }).from(pedidos).where(eq(pedidos.id, pedidoId));
    assert.equal(linha?.status, "recebido");
    assert.ok(linha?.pago);
  });

  it("entregue: também não (409)", async () => {
    const cliente = await criarVisitante(restaurante);
    const criado = await comprar(cliente, restaurante, [{ produtoId: produto.suco as string, quantidade: 1 }]);
    const pedidoId = pedidoCompraRapidaSchema.parse(criado.json()).id;
    assert.equal((await ctx.api(dona, "POST", `/empresas/${restaurante.id}/pedidos/${pedidoId}/confirmar-pagamento`)).statusCode, 200);
    assert.equal((await ctx.api(dona, "POST", `/empresas/${restaurante.id}/pedidos/${pedidoId}/avancar`, { statusAtual: "recebido" })).statusCode, 200);
    const recusado = await ctx.api(cliente, "POST", `/pedidos/compra-rapida/${pedidoId}/cancelar`);
    assert.equal(recusado.statusCode, 409, recusado.body);
  });
});
