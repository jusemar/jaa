import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { capacidadesEmpresa, empresas, identidades, pedidos, produtos, users } from "@jaa/banco/schema";
import {
  DIAS_SEMANA,
  ID_TIPO_EMPRESA,
  compraRapidaPublicaSchema,
  diaOperacionalDaEmpresa,
  empresaSchema,
  pedidoCompraRapidaSchema,
  type DiaSemana,
  type Empresa,
  type Produto,
  type VisitanteAtual,
} from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { consultarCatalogo, consultarProdutoDoCatalogo } from "../src/features/catalogo/casos-de-uso/consultar-catalogo.js";
import { consultarCompraRapidaPublica, criarCompraRapida } from "../src/features/pedidos/casos-de-uso/compra-rapida.js";
import { criarCanalEventosPedidos } from "../src/features/pedidos/lib/eventos-pedidos.js";
import type { PixDireto } from "../src/features/pedidos/lib/pix-direto.js";
import { criarPixDireto } from "../src/features/pix/lib/pix-direto-banco.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * DISPONIBILIDADE SEMANAL DE PRODUTOS (0084) e UMA CONTA COM VÁRIAS EMPRESAS.
 *
 * Disponibilidade semanal — o que protege:
 *  - produto sem configuração (todo produto antigo) continua à venda todos os dias;
 *  - produto com dias só aparece nesses dias, no fuso da EMPRESA; "Indisponível" vence sempre;
 *  - cardápio, detalhe, Compra Rápida e criação do pedido usam a MESMA regra — o carrinho de ontem
 *    não compra o prato que hoje não é servido; categoria sem produto do dia não vira aba;
 *  - a administração continua vendo e editando o produto a semana toda.
 * O dia é fixado passando o INSTANTE aos casos de uso (relógio controlado); os testes por HTTP usam o
 * dia real do servidor.
 *
 * Várias empresas — o que protege: a mesma conta administra três empresas sem que catálogo, pedidos,
 * numeração ou chave Pix de uma apareçam na outra, inclusive com requisições simultâneas; quem não é
 * membro recebe 404 em todas.
 */
const PREFIXO = `dsv${randomUUID().slice(0, 4)}`;
let real: PixDireto | null = null;
const pixDireto: PixDireto = {
  empresaRecebe: (empresaId) => (real ? real.empresaRecebe(empresaId) : Promise.resolve(false)),
  cobranca: (pedido) => (real ? real.cobranca(pedido) : Promise.resolve(null)),
  demonstracao: () => false,
};
const ctx = criarAmbienteIntegracao({ telefones: ["+5531987688001", "+5531987688002", "+5531987688003"], prefixoIp: "198.18.188.", pixDireto });
const FUSO = "America/Sao_Paulo";
// Chaves FICTÍCIAS (formato válido, nenhuma conta real): uma por empresa.
const chave = (n: number, nomeRecebedor: string) => ({ tipoChave: "aleatoria", chave: `123e4567-e12b-12d1-a456-42665544000${n}`, nomeRecebedor, cidade: "Belo Horizonte" });

/** Meio-dia em São Paulo de um dia da semana escolhido. */
function instanteDoDia(dia: DiaSemana, fuso = FUSO): Date {
  for (let i = 0; i < 7; i++) {
    const instante = new Date(Date.UTC(2026, 9, 5 + i, 15, 0, 0));
    if (diaOperacionalDaEmpresa(instante, fuso) === dia) return instante;
  }
  throw new Error("dia não encontrado");
}

let dona: Pessoa;
let cliente: Pessoa;
let outraConta: Pessoa;
let clienteUsuarioId = "";
let restaurante: Empresa;
let acai: Empresa;
let pizzaria: Empresa;
const pratoDoDia: Partial<Record<DiaSemana, string>> = {};
let refri = "";
let antigo = "";
const usuariosVisitantes = new Set<string>();
let ipVisitante = 20;

async function criarEmpresa(nome: string, sufixo: string, tipo: string): Promise<Empresa> {
  const criada = await ctx.api(dona, "POST", "/empresas", { nome, nomeUsuario: `${PREFIXO}_${sufixo}`, slug: `${PREFIXO}-${sufixo}`, tipoEmpresaId: tipo });
  assert.equal(criada.statusCode, 201, criada.body);
  const empresa = empresaSchema.parse(criada.json());
  // Só Compra Rápida: liga a capacidade e desliga a entrega que o tipo traz (como as empresas demo).
  assert.equal((await ctx.api(dona, "PUT", `/empresas/${empresa.id}/capacidades/compra_rapida`, { ativa: true })).statusCode, 200);
  assert.equal((await ctx.api(dona, "PUT", `/empresas/${empresa.id}/capacidades/entrega`, { ativa: false })).statusCode, 200);
  return empresa;
}

async function criarCategoria(empresa: Empresa, nome: string, posicao: number): Promise<string> {
  const criada = await ctx.api(dona, "POST", `/empresas/${empresa.id}/categorias`, { nome, posicao });
  assert.equal(criada.statusCode, 201, criada.body);
  return criada.json().id;
}

async function criarProduto(empresa: Empresa, corpo: Record<string, unknown>): Promise<Produto> {
  const criado = await ctx.api(dona, "POST", `/empresas/${empresa.id}/produtos`, corpo);
  assert.equal(criado.statusCode, 201, criado.body);
  const produto: Produto = criado.json();
  assert.equal((await ctx.api(dona, "PUT", `/empresas/${empresa.id}/produtos/${produto.id}/compra-rapida`, { ativa: true })).statusCode, 200);
  return produto;
}

async function criarVisitante(empresa: Empresa): Promise<Pessoa> {
  const ip = `198.18.188.${ipVisitante++}`;
  const resposta = await ctx.api({ cookie: "", identidadeId: "", nomeExibicao: "Visitante", ip }, "POST", "/visitantes", { compraRapidaEmpresaIdentidadeId: empresa.identidadeId });
  assert.equal(resposta.statusCode, 201, resposta.body);
  const cookie = resposta.cookies.find((c) => c.name === "better-auth.session_token");
  assert.ok(cookie);
  const visitante: VisitanteAtual = resposta.json();
  const [linha] = await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, visitante.identidadeId));
  if (linha?.usuarioId) usuariosVisitantes.add(linha.usuarioId);
  return { cookie: `${cookie.name}=${cookie.value}`, identidadeId: visitante.identidadeId, nomeExibicao: visitante.nomeExibicao, ip };
}

const comprarHttp = (quem: Pessoa, empresa: Empresa, itens: Array<{ produtoId: string; quantidade: number }>) =>
  ctx.api(quem, "POST", "/pedidos/compra-rapida", { idCliente: randomUUID(), empresaIdentidadeId: empresa.identidadeId, itens });

const comprarEm = (instante: Date, empresa: Empresa, produtoId: string) =>
  criarCompraRapida({ banco: ctx.banco, eventosPedidos: criarCanalEventosPedidos(), pixDireto, agora: () => instante }, cliente.identidadeId, clienteUsuarioId, {
    idCliente: randomUUID(),
    empresaIdentidadeId: empresa.identidadeId,
    itens: [{ produtoId, quantidade: 1 }],
  });

async function nomesNoCatalogo(instante: Date): Promise<string[]> {
  const resultado = await consultarCatalogo(ctx.banco, restaurante.identidadeId, instante);
  assert.equal(resultado.tipo, "catalogo");
  return resultado.tipo === "catalogo" ? resultado.produtos.map((produto) => produto.nome) : [];
}

async function nomesNaCompraRapida(instante: Date): Promise<string[]> {
  const resultado = await consultarCompraRapidaPublica({ banco: ctx.banco, pixDireto }, restaurante.identidadeId, instante);
  assert.equal(resultado.tipo, "compra-rapida");
  return resultado.tipo === "compra-rapida" ? resultado.produtos.map((produto) => produto.nome) : [];
}

before(async () => {
  await ctx.iniciar();
  real = criarPixDireto(ctx.banco);
  dona = await ctx.criarPessoa(0, `${PREFIXO}_dona`, "Dona das três");
  cliente = await ctx.criarPessoa(1, `${PREFIXO}_cli`, "Cliente");
  outraConta = await ctx.criarPessoa(2, `${PREFIXO}_outra`, "Outra conta");
  const [linha] = await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, cliente.identidadeId));
  clienteUsuarioId = linha!.usuarioId!;

  restaurante = await criarEmpresa("Restaurante Semana", "rest", ID_TIPO_EMPRESA.restaurante);
  acai = await criarEmpresa("Açaí Semana", "acai", ID_TIPO_EMPRESA.restaurante);
  pizzaria = await criarEmpresa("Pizzaria Semana", "pizza", ID_TIPO_EMPRESA.restaurante);
  assert.equal((await ctx.api(dona, "PUT", `/empresas/${restaurante.id}/recebimento-pix`, chave(1, "Restaurante Teste"))).statusCode, 200);
  assert.equal((await ctx.api(dona, "PUT", `/empresas/${acai.id}/recebimento-pix`, chave(2, "Acai Teste"))).statusCode, 200);
  assert.equal((await ctx.api(dona, "PUT", `/empresas/${pizzaria.id}/recebimento-pix`, chave(3, "Pizzaria Teste"))).statusCode, 200);

  const pratos = await criarCategoria(restaurante, "Pratos", 0);
  const bebidas = await criarCategoria(restaurante, "Bebidas", 1);
  // Um prato por dia da semana, criado já com o seu dia.
  for (const dia of DIAS_SEMANA) pratoDoDia[dia] = (await criarProduto(restaurante, { nome: `Prato do dia ${dia}`, precoCentavos: 1000, categoriaId: pratos, diasSemana: [dia] })).id;
  // Sem `diasSemana`: o produto de sempre, à venda todos os dias.
  refri = (await criarProduto(restaurante, { nome: "Refrigerante", precoCentavos: 500, categoriaId: bebidas })).id;
  antigo = (await criarProduto(restaurante, { nome: "Água antiga", precoCentavos: 300, categoriaId: bebidas })).id;
});

after(async () => {
  const ids = [...usuariosVisitantes];
  const lojas = [restaurante, acai, pizzaria].filter(Boolean).map((empresa) => empresa.id);
  if (ids.length > 0) {
    const doVisitante = ctx.banco.select({ id: identidades.id }).from(identidades).where(inArray(identidades.usuarioId, ids));
    await ctx.banco.delete(pedidos).where(inArray(pedidos.clienteIdentidadeId, doVisitante));
    await ctx.banco.delete(identidades).where(inArray(identidades.usuarioId, ids));
    await ctx.banco.delete(users).where(inArray(users.id, ids));
  }
  if (lojas.length > 0) await ctx.banco.delete(capacidadesEmpresa).where(inArray(capacidadesEmpresa.empresaId, lojas));
  await ctx.encerrar();
});

describe("disponibilidade semanal: contrato e administração", () => {
  it("o produto devolve os dias gravados; sem configuração vem null (todos os dias)", async () => {
    const lido: Produto = (await ctx.api(dona, "GET", `/empresas/${restaurante.id}/produtos/${pratoDoDia[3]}`)).json();
    assert.deepEqual(lido.diasSemana, [3]);
    const sempre: Produto = (await ctx.api(dona, "GET", `/empresas/${restaurante.id}/produtos/${refri}`)).json();
    assert.equal(sempre.diasSemana, null);
  });

  it("os sete dias viram 'todos os dias'; repetidos e fora de ordem são normalizados", async () => {
    const todos = await ctx.api(dona, "PATCH", `/empresas/${restaurante.id}/produtos/${antigo}`, { diasSemana: [7, 6, 5, 4, 3, 2, 1] });
    assert.equal((todos.json() as Produto).diasSemana, null);
    const alguns = await ctx.api(dona, "PATCH", `/empresas/${restaurante.id}/produtos/${antigo}`, { diasSemana: [5, 1, 5] });
    assert.deepEqual((alguns.json() as Produto).diasSemana, [1, 5]);
    // Volta a ser o produto "de sempre" para os demais testes.
    assert.equal(((await ctx.api(dona, "PATCH", `/empresas/${restaurante.id}/produtos/${antigo}`, { diasSemana: null })).json() as Produto).diasSemana, null);
  });

  it("nenhum dia, dia fora de 1–7 ou não inteiro: 400, e nada muda", async () => {
    for (const diasSemana of [[], [0], [8], [1.5], ["1"]]) {
      const resposta = await ctx.api(dona, "PATCH", `/empresas/${restaurante.id}/produtos/${antigo}`, { diasSemana });
      assert.equal(resposta.statusCode, 400, `${JSON.stringify(diasSemana)}: ${resposta.body}`);
    }
    const [linha] = await ctx.banco.select({ dias: produtos.diasSemana }).from(produtos).where(eq(produtos.id, antigo));
    assert.equal(linha?.dias, null);
  });

  it("o banco também recusa dia inválido (segunda linha de defesa)", async () => {
    await assert.rejects(ctx.banco.update(produtos).set({ diasSemana: [9] }).where(eq(produtos.id, antigo)));
    await assert.rejects(ctx.banco.update(produtos).set({ diasSemana: [] }).where(eq(produtos.id, antigo)));
  });

  it("a administração lista e edita os sete pratos em qualquer dia", async () => {
    const lista = (await ctx.api(dona, "GET", `/empresas/${restaurante.id}/produtos?limite=50`)).json() as { produtos: Produto[] };
    assert.equal(lista.produtos.filter((produto) => produto.nome.startsWith("Prato do dia")).length, 7);
    const editado = await ctx.api(dona, "PATCH", `/empresas/${restaurante.id}/produtos/${pratoDoDia[1]}`, { descricao: "Arroz, feijão e bife" });
    assert.equal(editado.statusCode, 200, editado.body);
    assert.deepEqual((editado.json() as Produto).diasSemana, [1], "editar outro campo não mexe nos dias");
  });
});

describe("disponibilidade semanal: o cliente vê o prato DO DIA (relógio controlado, os sete dias)", () => {
  it("cardápio e Compra Rápida: em cada dia, só o prato daquele dia + os produtos de todos os dias", async () => {
    for (const dia of DIAS_SEMANA) {
      const esperado = [`Prato do dia ${dia}`, "Refrigerante", "Água antiga"];
      assert.deepEqual(await nomesNoCatalogo(instanteDoDia(dia)), esperado, `cardápio, dia ${dia}`);
      assert.deepEqual(await nomesNaCompraRapida(instanteDoDia(dia)), esperado, `compra rápida, dia ${dia}`);
    }
  });

  it("detalhe do produto: fora do dia dele é 'não encontrado'", async () => {
    assert.equal((await consultarProdutoDoCatalogo(ctx.banco, restaurante.identidadeId, pratoDoDia[2]!, instanteDoDia(2))).tipo, "produto");
    assert.equal((await consultarProdutoDoCatalogo(ctx.banco, restaurante.identidadeId, pratoDoDia[2]!, instanteDoDia(3))).tipo, "produto-nao-encontrado");
  });

  it("'Indisponível' vence: o prato de quarta desligado não volta na quarta; religado, volta", async () => {
    await ctx.api(dona, "PATCH", `/empresas/${restaurante.id}/produtos/${pratoDoDia[3]}/disponibilidade`, { disponibilidade: "indisponivel" });
    assert.deepEqual(await nomesNaCompraRapida(instanteDoDia(3)), ["Refrigerante", "Água antiga"]);
    await ctx.api(dona, "PATCH", `/empresas/${restaurante.id}/produtos/${pratoDoDia[3]}/disponibilidade`, { disponibilidade: "disponivel" });
    assert.deepEqual(await nomesNaCompraRapida(instanteDoDia(3)), ["Prato do dia 3", "Refrigerante", "Água antiga"]);
  });

  it("mudança de dia: 23:59 de segunda ainda é segunda; 00:00 já é terça (fuso de São Paulo)", async () => {
    assert.ok((await nomesNaCompraRapida(new Date("2026-10-06T02:59:00Z"))).includes("Prato do dia 1"));
    assert.ok((await nomesNaCompraRapida(new Date("2026-10-06T03:00:00Z"))).includes("Prato do dia 2"));
  });

  it("o dia é o da EMPRESA: o mesmo instante é segunda em São Paulo e terça em Tóquio", async () => {
    const instante = new Date("2026-10-06T02:30:00Z");
    assert.ok((await nomesNaCompraRapida(instante)).includes("Prato do dia 1"));
    await ctx.banco.update(empresas).set({ fusoHorario: "Asia/Tokyo" }).where(eq(empresas.id, restaurante.id));
    try {
      assert.ok((await nomesNaCompraRapida(instante)).includes("Prato do dia 2"));
    } finally {
      await ctx.banco.update(empresas).set({ fusoHorario: FUSO }).where(eq(empresas.id, restaurante.id));
    }
  });
});

describe("disponibilidade semanal: o PEDIDO é validado no servidor", () => {
  it("Compra Rápida: o prato do dia é aceito; o de outro dia (página aberta ontem) é recusado", async () => {
    const quinta = instanteDoDia(4);
    assert.equal((await comprarEm(quinta, restaurante, pratoDoDia[4]!)).tipo, "criado");
    assert.equal((await comprarEm(quinta, restaurante, pratoDoDia[3]!)).tipo, "itens-invalidos");
  });

  it("pela API real (dia de HOJE no servidor): categoria sem produto do dia some; prato de outro dia → 409", async () => {
    const hoje = diaOperacionalDaEmpresa(new Date(), FUSO);
    const pagina = compraRapidaPublicaSchema.parse((await ctx.api(outraConta, "GET", `/publico/empresas/${restaurante.identidadeId}/compra-rapida`)).json());
    assert.deepEqual(pagina.produtos.map((produto) => produto.nome), [`Prato do dia ${hoje}`, "Refrigerante", "Água antiga"]);
    assert.deepEqual(pagina.categorias.map((categoria) => categoria.nome), ["Pratos", "Bebidas"]);
    // Pratos só com produtos de dias específicos = "do dia"; Bebidas (todos os dias) = categoria comum.
    assert.deepEqual(pagina.categorias.map((categoria) => [categoria.nome, categoria.doDia]), [["Pratos", true], ["Bebidas", false]]);

    // Tira o prato de hoje de hoje: a aba "Pratos" deixa de existir; "Bebidas" continua.
    const outroDia = ((hoje % 7) + 1) as DiaSemana;
    await ctx.api(dona, "PATCH", `/empresas/${restaurante.id}/produtos/${pratoDoDia[hoje]}`, { diasSemana: [outroDia] });
    try {
      const semPratos = compraRapidaPublicaSchema.parse((await ctx.api(outraConta, "GET", `/publico/empresas/${restaurante.identidadeId}/compra-rapida`)).json());
      assert.deepEqual(semPratos.categorias.map((categoria) => categoria.nome), ["Bebidas"]);
      const visitante = await criarVisitante(restaurante);
      const recusado = await comprarHttp(visitante, restaurante, [{ produtoId: pratoDoDia[hoje]!, quantidade: 1 }]);
      assert.equal(recusado.statusCode, 409, recusado.body);
      assert.equal(recusado.json().codigo, "ITENS_INVALIDOS");
      const aceito = await comprarHttp(visitante, restaurante, [{ produtoId: refri, quantidade: 2 }]);
      assert.equal(aceito.statusCode, 201, aceito.body);
      assert.equal(pedidoCompraRapidaSchema.parse(aceito.json()).totalCentavos, 1000);
    } finally {
      await ctx.api(dona, "PATCH", `/empresas/${restaurante.id}/produtos/${pratoDoDia[hoje]}`, { diasSemana: [hoje] });
    }
  });
});

describe("uma conta, três empresas independentes", () => {
  it("a lista da conta traz as três, cada uma com a sua identidade e papel de proprietária", async () => {
    const lista = (await ctx.api(dona, "GET", "/empresas")).json() as { empresas: Empresa[] };
    const minhas = lista.empresas.filter((empresa) => [restaurante.id, acai.id, pizzaria.id].includes(empresa.id));
    assert.equal(minhas.length, 3);
    assert.equal(new Set(minhas.map((empresa) => empresa.identidadeId)).size, 3);
    assert.ok(minhas.every((empresa) => empresa.papel === "proprietario"));
  });

  it("catálogo, pedidos e numeração são de cada empresa", async () => {
    const copo = await criarProduto(acai, { nome: "Açaí 300 ml", precoCentavos: 1000 });
    const pizza = await criarProduto(pizzaria, { nome: "Pizza de muçarela", precoCentavos: 3500 });
    const visitante = await criarVisitante(acai);
    const doAcai = pedidoCompraRapidaSchema.parse((await comprarHttp(visitante, acai, [{ produtoId: copo.id, quantidade: 1 }])).json());
    const visitante2 = await criarVisitante(pizzaria);
    const daPizzaria = pedidoCompraRapidaSchema.parse((await comprarHttp(visitante2, pizzaria, [{ produtoId: pizza.id, quantidade: 1 }])).json());
    assert.equal(doAcai.numero, 1, "a numeração começa em cada empresa");
    assert.equal(daPizzaria.numero, 1);

    // Produto de uma empresa não é comprado pela outra.
    const cruzado = await comprarHttp(visitante, acai, [{ produtoId: pizza.id, quantidade: 1 }]);
    assert.equal(cruzado.statusCode, 409, cruzado.body);

    // O pedido do açaí não existe pela rota da pizzaria (mesma conta, empresa errada) — nem para agir.
    assert.equal((await ctx.api(dona, "GET", `/empresas/${pizzaria.id}/pedidos/${doAcai.id}`)).statusCode, 404);
    assert.equal((await ctx.api(dona, "POST", `/empresas/${pizzaria.id}/pedidos/${doAcai.id}/confirmar-pagamento`)).statusCode, 404);
    assert.equal((await ctx.api(dona, "GET", `/empresas/${acai.id}/pedidos/${doAcai.id}`)).statusCode, 200);
    const listaPizzaria = (await ctx.api(dona, "GET", `/empresas/${pizzaria.id}/pedidos?compraRapida=sim`)).json() as { pedidos: Array<{ id: string }> };
    assert.deepEqual(listaPizzaria.pedidos.map((pedido) => pedido.id), [daPizzaria.id]);

    // Produto do açaí não é editado pela rota da pizzaria.
    assert.equal((await ctx.api(dona, "PATCH", `/empresas/${pizzaria.id}/produtos/${copo.id}`, { precoCentavos: 1 })).statusCode, 404);

    // Confirmar e entregar seguem por empresa.
    assert.equal((await ctx.api(dona, "POST", `/empresas/${acai.id}/pedidos/${doAcai.id}/confirmar-pagamento`)).statusCode, 200);
    assert.equal((await ctx.api(dona, "POST", `/empresas/${acai.id}/pedidos/${doAcai.id}/avancar`, { statusAtual: "recebido" })).statusCode, 200);
  });

  it("cada empresa tem a SUA chave Pix", async () => {
    const lerChave = async (empresa: Empresa) => (await ctx.api(dona, "GET", `/empresas/${empresa.id}/recebimento-pix`)).json().recebimento?.chave as string;
    assert.deepEqual(await Promise.all([lerChave(restaurante), lerChave(acai), lerChave(pizzaria)]), [chave(1, "").chave, chave(2, "").chave, chave(3, "").chave]);
  });

  it("requisições SIMULTÂNEAS das três empresas não misturam dados", async () => {
    const ler = (empresa: Empresa) => ctx.api(dona, "GET", `/empresas/${empresa.id}/produtos?limite=50`);
    const rodadas = await Promise.all(Array.from({ length: 6 }, (_, i) => [restaurante, acai, pizzaria][i % 3]!).map(async (empresa) => ({ empresa, resposta: await ler(empresa) })));
    for (const { empresa, resposta } of rodadas) {
      const lista = resposta.json() as { produtos: Produto[] };
      assert.ok(lista.produtos.length > 0);
      assert.ok(lista.produtos.every((produto) => produto.empresaId === empresa.id), `produtos de outra empresa em ${empresa.nome}`);
    }
  });

  it("quem não é membro recebe 404 em tudo das três (sem revelar existência)", async () => {
    for (const empresa of [restaurante, acai, pizzaria]) {
      for (const rota of ["", "/produtos", "/pedidos", "/recebimento-pix"]) {
        assert.equal((await ctx.api(outraConta, "GET", `/empresas/${empresa.id}${rota}`)).statusCode, 404, `${empresa.nome}${rota}`);
      }
    }
  });
});
