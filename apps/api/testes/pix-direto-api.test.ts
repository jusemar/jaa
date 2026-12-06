import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { capacidadesEmpresa, cobrancasPix, identidades, pedidos, recebimentosPixEmpresa, users } from "@jaa/banco/schema";
import { ID_TIPO_EMPRESA, empresaSchema, pedidoCompraRapidaSchema, recebimentoPixSchema, situacaoRecebimentoPixSchema, type Empresa, type VisitanteAtual } from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { crc16 } from "../src/features/pix/lib/br-code.js";
import { criarPixDireto } from "../src/features/pix/lib/pix-direto-banco.js";
import type { PixDireto } from "../src/features/pedidos/lib/pix-direto.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * PIX DIRETO DE VERDADE (Pix Estático / BR Code gerado no servidor), integrado à Compra Rápida, pela API
 * real no banco descartável. Nenhuma chave real é usada: CPF e celular são números de teste válidos só no
 * formato, e nenhum pagamento acontece — o teste confere o CÓDIGO, não o banco do pagador.
 */
const PREFIXO = `px${randomUUID().slice(0, 4)}`;
const TELEFONES = ["+5531987240001", "+5531987240002"];

// A implementação real, criada sobre o banco do teste depois que ele existe.
let real: PixDireto | null = null;
const pixDireto: PixDireto = {
  empresaRecebe: (empresaId) => (real ? real.empresaRecebe(empresaId) : Promise.resolve(false)),
  cobranca: (pedido) => (real ? real.cobranca(pedido) : Promise.resolve(null)),
  demonstracao: () => false,
};
const ctx = criarAmbienteIntegracao({ telefones: TELEFONES, prefixoIp: "198.18.240.", pixDireto });

let dona: Pessoa;
let estranho: Pessoa;
let loja: Empresa;
let produtoId = "";
const usuariosVisitantes = new Set<string>();
let ipVisitante = 10;

// Pares ID → valor do nível de cima (e de um template), para ler o código gerado.
function lerEmv(payload: string): Map<string, string> {
  const campos = new Map<string, string>();
  for (let i = 0; i < payload.length; ) {
    const tamanho = Number(payload.slice(i + 2, i + 4));
    campos.set(payload.slice(i, i + 2), payload.slice(i + 4, i + 4 + tamanho));
    i += 4 + tamanho;
  }
  return campos;
}

async function criarVisitante(): Promise<Pessoa> {
  const ip = `198.18.240.${ipVisitante++}`;
  const semSessao: Pessoa = { cookie: "", identidadeId: "", nomeExibicao: "Visitante", ip };
  const resposta = await ctx.api(semSessao, "POST", "/visitantes", { compraRapidaEmpresaIdentidadeId: loja.identidadeId });
  assert.equal(resposta.statusCode, 201, resposta.body);
  const cookie = resposta.cookies.find((c) => c.name === "better-auth.session_token");
  assert.ok(cookie);
  const visitante: VisitanteAtual = resposta.json();
  const [linha] = await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, visitante.identidadeId));
  if (linha?.usuarioId) usuariosVisitantes.add(linha.usuarioId);
  return { cookie: `${cookie.name}=${cookie.value}`, identidadeId: visitante.identidadeId, nomeExibicao: visitante.nomeExibicao, ip };
}

const comprar = (quem: Pessoa, quantidade: number, idCliente = randomUUID()) =>
  ctx.api(quem, "POST", "/pedidos/compra-rapida", { idCliente, empresaIdentidadeId: loja.identidadeId, itens: [{ produtoId, quantidade }] });

const recebimento = (quem: Pessoa, metodo: "GET" | "PUT" | "DELETE", corpo?: unknown) => ctx.api(quem, metodo, `/empresas/${loja.id}/recebimento-pix`, corpo);

before(async () => {
  await ctx.iniciar();
  real = criarPixDireto(ctx.banco);
  dona = await ctx.criarPessoa(0, `${PREFIXO}_dona`, "Dona");
  estranho = await ctx.criarPessoa(1, `${PREFIXO}_outro`, "Outra conta");
  const criada = await ctx.api(dona, "POST", "/empresas", { nome: "Pastelaria São João", nomeUsuario: `${PREFIXO}_pastel`, slug: `${PREFIXO}-pastel`, tipoEmpresaId: ID_TIPO_EMPRESA.lanchonete });
  assert.equal(criada.statusCode, 201, criada.body);
  loja = empresaSchema.parse(criada.json());
  assert.equal((await ctx.api(dona, "PUT", `/empresas/${loja.id}/capacidades/compra_rapida`, { ativa: true })).statusCode, 200);
  const produto = await ctx.api(dona, "POST", `/empresas/${loja.id}/produtos`, { nome: "Pastel de carne", precoCentavos: 1250 });
  assert.equal(produto.statusCode, 201, produto.body);
  produtoId = produto.json().id;
  assert.equal((await ctx.api(dona, "PUT", `/empresas/${loja.id}/produtos/${produtoId}/compra-rapida`, { ativa: true })).statusCode, 200);
});

after(async () => {
  const ids = [...usuariosVisitantes];
  if (ids.length > 0) {
    const doVisitante = ctx.banco.select({ id: identidades.id }).from(identidades).where(inArray(identidades.usuarioId, ids));
    await ctx.banco.delete(pedidos).where(inArray(pedidos.clienteIdentidadeId, doVisitante));
    await ctx.banco.delete(identidades).where(inArray(identidades.usuarioId, ids));
    await ctx.banco.delete(users).where(inArray(users.id, ids));
  }
  if (loja) await ctx.banco.delete(capacidadesEmpresa).where(eq(capacidadesEmpresa.empresaId, loja.id));
  await ctx.encerrar();
});

describe("cadastro da chave Pix pela empresa", () => {
  it("sem chave, a Compra Rápida segue FECHADA ao público", async () => {
    const pagina = await ctx.api(estranho, "GET", `/publico/empresas/${loja.identidadeId}/compra-rapida`);
    assert.equal(pagina.statusCode, 404, pagina.body);
    assert.equal(pagina.json().codigo, "COMPRA_RAPIDA_INDISPONIVEL");
  });

  it("a consulta traz a sugestão tirada da empresa, já no formato do QR Code", async () => {
    const resposta = await recebimento(dona, "GET");
    assert.equal(resposta.statusCode, 200, resposta.body);
    const situacao = situacaoRecebimentoPixSchema.parse(resposta.json());
    assert.equal(situacao.recebimento, null);
    assert.equal(situacao.sugestao.nomeRecebedor, "Pastelaria Sao Joao");
  });

  it("só quem tem a permissão vê, altera ou remove (sem acesso = 404)", async () => {
    for (const [metodo, corpo] of [["GET"], ["PUT", { tipoChave: "cpf", chave: "529.982.247-25", nomeRecebedor: "Golpe", cidade: "BH" }], ["DELETE"]] as const) {
      const resposta = await recebimento(estranho, metodo, corpo);
      assert.equal(resposta.statusCode, 404, `${metodo}: ${resposta.body}`);
    }
    const [linha] = await ctx.banco.select().from(recebimentosPixEmpresa).where(eq(recebimentosPixEmpresa.empresaId, loja.id));
    assert.equal(linha, undefined);
  });

  it("formato inválido é recusado no servidor; o válido é normalizado (CPF sem pontuação)", async () => {
    const invalida = await recebimento(dona, "PUT", { tipoChave: "cpf", chave: "123.456.789-00", nomeRecebedor: "Pastelaria", cidade: "Belo Horizonte" });
    assert.equal(invalida.statusCode, 400, invalida.body);
    assert.equal(invalida.json().codigo, "DADOS_INVALIDOS");
    const valida = await recebimento(dona, "PUT", { tipoChave: "cpf", chave: "529.982.247-25", nomeRecebedor: "Pastelaria São João", cidade: "Belo Horizonte" });
    assert.equal(valida.statusCode, 200, valida.body);
    const { atualizadoEm, ...gravado } = recebimentoPixSchema.parse(valida.json());
    assert.ok(atualizadoEm);
    assert.deepEqual(gravado, { tipoChave: "cpf", chave: "52998224725", nomeRecebedor: "Pastelaria Sao Joao", cidade: "Belo Horizonte" });
    const [auditoria] = await ctx.banco.select({ por: recebimentosPixEmpresa.atualizadoPorUsuarioId }).from(recebimentosPixEmpresa).where(eq(recebimentosPixEmpresa.empresaId, loja.id));
    assert.ok(auditoria?.por, "quem alterou fica registrado");
  });
});

describe("Compra Rápida com o Pix direto", () => {
  let visitante: Pessoa;
  let primeiro = { id: "", numero: 0, copiaECola: "" };

  it("com a chave cadastrada, a página abre ao público", async () => {
    const pagina = await ctx.api(estranho, "GET", `/publico/empresas/${loja.identidadeId}/compra-rapida`);
    assert.equal(pagina.statusCode, 200, pagina.body);
  });

  it("visitante compra: o pedido traz o QR Code / Copia e Cola com chave, valor exato, TxId do pedido e CRC", async () => {
    visitante = await criarVisitante();
    const idCliente = randomUUID();
    const criado = await comprar(visitante, 2, idCliente);
    assert.equal(criado.statusCode, 201, criado.body);
    const pedido = pedidoCompraRapidaSchema.parse(criado.json());
    assert.equal(pedido.pagamentoConfirmadoEm, null, "nunca nasce pago");
    assert.ok(pedido.cobrancaPix);
    const codigo = pedido.cobrancaPix.copiaECola;
    const campos = lerEmv(codigo);
    assert.equal(lerEmv(campos.get("26") ?? "").get("01"), "52998224725");
    assert.equal(campos.get("54"), "25.00");
    assert.equal(campos.get("59"), "Pastelaria Sao Joao");
    assert.equal(lerEmv(campos.get("62") ?? "").get("05"), `JAAA${String(pedido.numero).padStart(6, "0")}${loja.id.replaceAll("-", "").slice(-8).toUpperCase()}`);
    assert.equal(campos.get("63"), crc16(codigo.slice(0, -4)));
    primeiro = { id: pedido.id, numero: pedido.numero, copiaECola: codigo };

    // Repetir a MESMA tentativa (rede caiu) devolve o mesmo pedido e o mesmo código: nada duplica.
    const repetido = await comprar(visitante, 2, idCliente);
    assert.equal(repetido.statusCode, 200, repetido.body);
    assert.equal(repetido.json().id, pedido.id);
    assert.equal(repetido.json().cobrancaPix.copiaECola, codigo);
    const cobrancas = await ctx.banco.select().from(cobrancasPix).where(eq(cobrancasPix.pedidoId, pedido.id));
    assert.equal(cobrancas.length, 1);
    assert.equal(cobrancas[0]?.valorCentavos, 2500);
  });

  it("trocar a chave não muda o Pix do pedido já emitido; o pedido novo usa a chave nova", async () => {
    const troca = await recebimento(dona, "PUT", { tipoChave: "telefone", chave: "(31) 98765-4321", nomeRecebedor: "Pastelaria", cidade: "Contagem" });
    assert.equal(troca.statusCode, 200, troca.body);

    const antigo = pedidoCompraRapidaSchema.parse((await ctx.api(visitante, "GET", `/pedidos/compra-rapida/${primeiro.id}`)).json());
    assert.equal(antigo.cobrancaPix?.copiaECola, primeiro.copiaECola);

    const novo = pedidoCompraRapidaSchema.parse((await comprar(visitante, 1)).json());
    const campos = lerEmv(novo.cobrancaPix?.copiaECola ?? "");
    assert.equal(lerEmv(campos.get("26") ?? "").get("01"), "+5531987654321");
    assert.equal(campos.get("54"), "12.50");
    assert.equal(campos.get("60"), "Contagem");
  });

  it("entregar exige a confirmação MANUAL; confirmado, o Pix some da tela do cliente e a retirada é liberada", async () => {
    const cedo = await ctx.api(dona, "POST", `/empresas/${loja.id}/pedidos/${primeiro.id}/avancar`, { statusAtual: "recebido" });
    assert.equal(cedo.statusCode, 409, cedo.body);
    assert.equal(cedo.json().codigo, "PAGAMENTO_NAO_CONFIRMADO");

    const confirmado = await ctx.api(dona, "POST", `/empresas/${loja.id}/pedidos/${primeiro.id}/confirmar-pagamento`);
    assert.equal(confirmado.statusCode, 200, confirmado.body);
    const visto = pedidoCompraRapidaSchema.parse((await ctx.api(visitante, "GET", `/pedidos/compra-rapida/${primeiro.id}`)).json());
    assert.ok(visto.pagamentoConfirmadoEm);
    assert.equal(visto.cobrancaPix, null);

    const entregue = await ctx.api(dona, "POST", `/empresas/${loja.id}/pedidos/${primeiro.id}/avancar`, { statusAtual: "recebido" });
    assert.equal(entregue.statusCode, 200, entregue.body);
    assert.equal(entregue.json().status, "entregue");
  });

  it("cancelado não mostra mais Pix ao cliente", async () => {
    const outro = await criarVisitante();
    const pedido = pedidoCompraRapidaSchema.parse((await comprar(outro, 1)).json());
    assert.ok(pedido.cobrancaPix);
    const cancelado = await ctx.api(dona, "POST", `/empresas/${loja.id}/pedidos/${pedido.id}/cancelar`, { statusAtual: "recebido", motivo: "Pagamento não identificado" });
    assert.equal(cancelado.statusCode, 200, cancelado.body);
    const visto = pedidoCompraRapidaSchema.parse((await ctx.api(outro, "GET", `/pedidos/compra-rapida/${pedido.id}`)).json());
    assert.equal(visto.status, "cancelado");
    assert.equal(visto.cobrancaPix, null);
  });

  it("remover a chave fecha a Compra Rápida para pedidos novos; o pendente mantém o Pix que recebeu", async () => {
    const pendente = pedidoCompraRapidaSchema.parse((await comprar(await criarVisitante(), 1)).json());
    assert.ok(pendente.cobrancaPix);

    assert.equal((await recebimento(dona, "DELETE")).statusCode, 200);
    assert.equal((await ctx.api(estranho, "GET", `/publico/empresas/${loja.identidadeId}/compra-rapida`)).statusCode, 404);

    const [cobranca] = await ctx.banco.select().from(cobrancasPix).where(eq(cobrancasPix.pedidoId, pendente.id));
    assert.equal(cobranca?.copiaECola, pendente.cobrancaPix.copiaECola);
    assert.equal(await pixDireto.cobranca({ empresaId: loja.id, pedidoId: pendente.id, numero: pendente.numero, totalCentavos: pendente.totalCentavos }).then((c) => c?.copiaECola), pendente.cobrancaPix.copiaECola);
  });

  it("o banco recusa TxId fora do padrão e TxId repetido na mesma empresa", async () => {
    const [qualquer] = await ctx.banco.select().from(cobrancasPix).where(eq(cobrancasPix.pedidoId, primeiro.id));
    assert.ok(qualquer);
    await assert.rejects(ctx.banco.update(cobrancasPix).set({ txid: "Pedido #42" }).where(eq(cobrancasPix.pedidoId, primeiro.id)));
    const [outra] = await ctx.banco.select().from(cobrancasPix).where(eq(cobrancasPix.empresaId, loja.id)).limit(2).offset(1);
    assert.ok(outra);
    await assert.rejects(ctx.banco.update(cobrancasPix).set({ txid: qualquer.txid }).where(eq(cobrancasPix.pedidoId, outra.pedidoId)));
  });
});
