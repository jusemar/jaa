import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { atribuicoesEntrega } from "@jaa/banco/schema";
import {
  EVENTO_ENTREGA_ATUALIZADA,
  EVENTO_ENTREGADOR_DISPONIBILIDADE,
  EVENTO_VINCULO_ENTREGADOR,
  type Empresa,
  type EntregaAtribuida,
  type EntregaDoPedido,
  type EntregadorDaEmpresa,
  type EventoEntregaAtualizada,
  type EventoEntregadorDisponibilidade,
  type EventoVinculoEntregador,
  type ListaVinculosEntregador,
  type ListaConvitesEntregador,
  type ListaCandidatosEntregador,
  type ListaEntregadores,
  type ListaEntregas,
  type Pedido,
  type Produto,
  type StatusPedido,
} from "@jaa/contratos";
import { eq } from "drizzle-orm";
import { aguardarAte, coletar, como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * Integração REAL dos ENTREGADORES: vínculo por empresa, convite/aceite, atribuição, reatribuição com
 * revogação imediata, acesso restrito às próprias entregas e isolamento entre empresas.
 * A = dona da Pizzaria; B = cliente; P = Paulo (entregador); C = Carlos (entregador/terceiro).
 */

const PREFIXO = `ent${randomUUID().slice(0, 4)}`;
const ctx = criarAmbienteIntegracao({
  telefones: ["+5531987651901", "+5531987651902", "+5531987651903", "+5531987651904", "+5531987651905"],
  prefixoIp: "198.18.14.",
});

let A: Pessoa;
let B: Pessoa;
let P: Pessoa;
let C: Pessoa;
let R: Pessoa;
let pizzaria: Empresa;
let farmacia: Empresa;
let padaria: Empresa;
let pizza: Produto;
let dipirona: Produto;
let conversaBP = "";
let conversaBF = "";
let enderecoB = "";
let paulo = "";
let carlos = "";

// Disponibilidade é decisão do próprio entregador (e some quando a empresa desativa o vínculo).
const ficarDisponivel = (pessoa: Pessoa, entregadorId: string, disponivel = true) =>
  ctx.api(pessoa, "PATCH", `/entregas/vinculos/${entregadorId}`, { disponivel });

const atribuir = (pessoa: Pessoa, empresa: Empresa, pedidoId: string, corpo: Record<string, unknown>) =>
  ctx.api(pessoa, "POST", `/empresas/${empresa.id}/pedidos/${pedidoId}/entrega`, corpo);
const avancar = (pedidoId: string, statusAtual: StatusPedido, empresa: Empresa = pizzaria) =>
  ctx.api(A, "POST", `/empresas/${empresa.id}/pedidos/${pedidoId}/avancar`, { statusAtual });

async function criarPedido(empresa = pizzaria, produto = pizza, conversaId = conversaBP): Promise<Pedido> {
  const resposta = await ctx.api(B, "POST", "/pedidos", {
    idCliente: randomUUID(),
    empresaIdentidadeId: empresa.identidadeId,
    conversaId,
    enderecoId: enderecoB,
    itens: [{ produtoId: produto.id, quantidade: 2 }],
    pagamento: { forma: "dinheiro", trocoParaCentavos: 10000 },
  });
  assert.equal(resposta.statusCode, 201, resposta.body);
  return resposta.json();
}

// Pedido levado até "pronto" (ponto em que a empresa escolhe quem vai entregar).
async function pedidoPronto(empresa = pizzaria, produto = pizza, conversaId = conversaBP): Promise<Pedido> {
  let pedido = await criarPedido(empresa, produto, conversaId);
  for (const status of ["recebido", "em_preparacao"] as const) {
    const resposta = await avancar(pedido.id, status, empresa);
    assert.equal(resposta.statusCode, 200, resposta.body);
    pedido = resposta.json();
  }
  assert.equal(pedido.status, "pronto");
  return pedido;
}

async function sairParaEntrega(pedido: Pedido, entregadorId: string, pessoaEntregadora: Pessoa): Promise<Pedido> {
  const criada = await ctx.api(A, "POST", `/empresas/${pizzaria.id}/saidas`, { entregadorId, pedidoIds: [pedido.id] });
  assert.equal(criada.statusCode, 201, criada.body);
  const saidaId = criada.json().id as string;
  assert.equal((await ctx.api(A, "POST", `/empresas/${pizzaria.id}/saidas/${saidaId}/liberar`)).statusCode, 200);
  const iniciada = await ctx.api(pessoaEntregadora, "POST", `/entregas/saidas/${saidaId}/iniciar`);
  assert.equal(iniciada.statusCode, 200, iniciada.body);
  return (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/pedidos/${pedido.id}`)).json();
}

before(async () => {
  await ctx.iniciar();
  A = await ctx.criarPessoa(0, `${PREFIXO}_a`, "Junior Rocha");
  B = await ctx.criarPessoa(1, `${PREFIXO}_b`, "Bruna Cliente");
  P = await ctx.criarPessoa(2, `${PREFIXO}_p`, "Paulo Entregador");
  C = await ctx.criarPessoa(3, `${PREFIXO}_c`, "Carlos Entregador");
  R = await ctx.criarPessoa(4, `${PREFIXO}_r`, "Rita Estranha");
  pizzaria = (await ctx.api(A, "POST", "/empresas", { nome: "Pizzaria BH", nomeUsuario: `${PREFIXO}_pizza`, slug: `${PREFIXO}-pizzaria` })).json();
  farmacia = (await ctx.api(A, "POST", "/empresas", { nome: "Farmácia Central", nomeUsuario: `${PREFIXO}_farma`, slug: `${PREFIXO}-farmacia` })).json();
  pizza = (await ctx.api(A, "POST", `/empresas/${pizzaria.id}/produtos`, { nome: "Pizza Calabresa", precoCentavos: 3990 })).json();
  padaria = (await ctx.api(A, "POST", "/empresas", { nome: "Padaria Central", nomeUsuario: `${PREFIXO}_pada`, slug: `${PREFIXO}-padaria` })).json();
  dipirona = (await ctx.api(A, "POST", `/empresas/${farmacia.id}/produtos`, { nome: "Dipirona", precoCentavos: 890 })).json();
  conversaBP = await ctx.abrirConversa(B, `${PREFIXO}_pizza`);
  conversaBF = await ctx.abrirConversa(B, `${PREFIXO}_farma`);
  enderecoB = await ctx.criarEnderecoConfirmado(B);
  paulo = await ctx.criarEntregadorAtivo(A, pizzaria.id, P, `${PREFIXO}_p`);
  carlos = await ctx.criarEntregadorAtivo(A, pizzaria.id, C, `${PREFIXO}_c`);
});

after(() => ctx.encerrar());

describe("quadro de entregadores", () => {
  it("busca candidatos por nome ou @usuario, limita e não repete convite pendente", async () => {
    const parcial: ListaCandidatosEntregador = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/entregadores/busca?termo=${PREFIXO}`)).json();
    assert.ok(parcial.candidatos.length <= 5);
    assert.equal(parcial.candidatos.some((item) => item.pessoa.nomeUsuario === `${PREFIXO}_a`), false, "operador da empresa não é candidato");
    assert.equal(parcial.candidatos.some((item) => item.pessoa.nomeUsuario === `${PREFIXO}_p`), false, "entregador ativo não recebe novo convite");

    const refinada: ListaCandidatosEntregador = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/entregadores/busca?termo=@${PREFIXO}_r`)).json();
    assert.deepEqual(refinada.candidatos.map((item) => item.pessoa.nomeUsuario), [`${PREFIXO}_r`]);

    const convite = await ctx.api(A, "POST", `/empresas/${pizzaria.id}/entregadores`, { nomeUsuario: `${PREFIXO}_r` });
    assert.equal(convite.statusCode, 201, convite.body);
    const depois: ListaCandidatosEntregador = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/entregadores/busca?termo=${PREFIXO}_r`)).json();
    assert.equal(depois.candidatos.length, 0, "convite pendente não volta como ação duplicada");
  });

  it("convite nasce pendente, a pessoa aceita e o vínculo fica ativo", async () => {
    const convite = await ctx.api(A, "POST", `/empresas/${farmacia.id}/entregadores`, { nomeUsuario: `${PREFIXO}_p` });
    assert.equal(convite.statusCode, 201, convite.body);
    const entregador: EntregadorDaEmpresa = convite.json();
    assert.equal(entregador.status, "convidado");
    assert.equal(entregador.pessoa.nomeExibicao, "Paulo Entregador");
    // Só identidade pública: nada de telefone, conta ou e-mail.
    assert.deepEqual(Object.keys(entregador.pessoa).sort(), ["identidadeId", "nomeExibicao", "nomeUsuario", "tipo"]);
    assert.equal(JSON.stringify(entregador).includes("+55"), false);

    const pendentes: ListaConvitesEntregador = (await ctx.api(P, "GET", "/entregas/convites")).json();
    assert.ok(pendentes.convites.some((pendente) => pendente.id === entregador.id && pendente.empresa.nome === "Farmácia Central"));

    assert.equal((await ctx.api(P, "POST", `/entregas/convites/${entregador.id}`, { resposta: "aceitar" })).statusCode, 200);
    const lista: ListaEntregadores = (await ctx.api(A, "GET", `/empresas/${farmacia.id}/entregadores`)).json();
    assert.equal(lista.entregadores.find((item) => item.id === entregador.id)?.status, "ativo");
    // A mesma pessoa entrega para duas empresas: o vínculo é por empresa.
    const naPizzaria: ListaEntregadores = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/entregadores`)).json();
    assert.ok(naPizzaria.entregadores.some((item) => item.pessoa.nomeUsuario === `${PREFIXO}_p`));
  });

  it("o convite chega em TEMPO REAL para quem foi convidado (sem recarregar a página)", async () => {
    // Regressão real: o convite era gravado e ninguém avisava o destinatário conectado.
    const eventos = coletar<EventoVinculoEntregador>(await ctx.conectar(P), EVENTO_VINCULO_ENTREGADOR);

    const convite = await ctx.api(A, "POST", `/empresas/${padaria.id}/entregadores`, { nomeUsuario: `${PREFIXO}_p` });
    assert.equal(convite.statusCode, 201, convite.body);
    const entregador: EntregadorDaEmpresa = convite.json();

    await aguardarAte(() => eventos.some((evento) => evento.convite?.id === entregador.id));
    const recebido = eventos.find((evento) => evento.convite?.id === entregador.id);
    assert.equal(recebido?.convite?.empresa.nome, "Padaria Central");
    assert.equal(recebido?.vinculo, null, "enquanto é convite pendente ainda não há vínculo");

    // Responder também atualiza na hora: o convite sai da lista e o vínculo entra.
    assert.equal((await ctx.api(P, "POST", `/entregas/convites/${entregador.id}`, { resposta: "aceitar" })).statusCode, 200);
    await aguardarAte(() => eventos.some((evento) => evento.vinculo?.id === entregador.id));
    const aposAceite = eventos.filter((evento) => evento.vinculo?.id === entregador.id).at(-1);
    assert.equal(aposAceite?.convite, null);
    assert.equal(aposAceite?.vinculo?.status, "ativo");
    assert.equal(aposAceite?.vinculo?.disponivel, false, "aceitar o vínculo NÃO deixa a pessoa disponível");
  });

  it("convite só é aceito pela própria pessoa e @usuario inexistente é recusado", async () => {
    const convite = await ctx.api(A, "POST", `/empresas/${pizzaria.id}/entregadores`, { nomeUsuario: `${PREFIXO}_r` });
    assert.equal(convite.statusCode, 201);
    const conviteId: string = convite.json().id;

    assert.equal((await ctx.api(C, "POST", `/entregas/convites/${conviteId}`, { resposta: "aceitar" })).statusCode, 404, "ninguém aceita convite alheio");
    assert.equal((await ctx.api(A, "POST", `/empresas/${pizzaria.id}/entregadores`, { nomeUsuario: "ninguem_existe_aqui" })).statusCode, 404);
    // Quem opera a empresa não vira entregador dela.
    assert.equal((await ctx.api(A, "POST", `/empresas/${pizzaria.id}/entregadores`, { nomeUsuario: `${PREFIXO}_a` })).statusCode, 409);

    // Não existe recusa: a única resposta é aceitar, e quem não quer deixa o convite pendente.
    assert.equal((await ctx.api(R, "POST", `/entregas/convites/${conviteId}`, { resposta: "recusar" })).statusCode, 400);
    const lista: ListaEntregadores = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/entregadores`)).json();
    assert.equal(lista.entregadores.find((item) => item.id === conviteId)?.status, "convidado");
    assert.equal(((await ctx.api(R, "GET", "/entregas/convites")).json() as ListaConvitesEntregador).convites.some((item) => item.id === conviteId), true);
  });

  it("entregador não é administrador: nenhuma rota da empresa responde para ele", async () => {
    for (const caminho of [`/empresas/${pizzaria.id}/entregadores`, `/empresas/${pizzaria.id}/produtos`, `/empresas/${pizzaria.id}/pedidos`, `/empresas/${pizzaria.id}`]) {
      assert.equal((await ctx.api(P, "GET", caminho)).statusCode, 404, caminho);
    }
    assert.equal((await ctx.api(P, "POST", `/empresas/${pizzaria.id}/produtos`, { nome: "Pizza pirata", precoCentavos: 100 })).statusCode, 404);
    // Nem agindo como a identidade da empresa.
    assert.equal((await ctx.api(como(P, pizzaria.identidadeId), "GET", "/conversas")).statusCode, 403);
    // E a agenda de endereços do cliente continua privada.
    assert.equal((await ctx.api(P, "GET", "/enderecos")).statusCode, 200, "só a dele, que está vazia");
    assert.deepEqual((await ctx.api(P, "GET", "/enderecos")).json().enderecos, []);
  });
});

describe("atribuição", () => {
  it("só atribui quando o pedido está pronto (ou já em entrega)", async () => {
    const pedido = await criarPedido();
    assert.equal((await atribuir(A, pizzaria, pedido.id, { entregadorId: paulo })).statusCode, 409, "recebido não atribui");

    const emPreparacao = (await avancar(pedido.id, "recebido")).json();
    assert.equal((await atribuir(A, pizzaria, emPreparacao.id, { entregadorId: paulo })).statusCode, 409, "em preparação não atribui");

    assert.equal((await avancar(pedido.id, "em_preparacao")).statusCode, 200);
    const atribuicao = await atribuir(A, pizzaria, pedido.id, { entregadorId: paulo });
    assert.equal(atribuicao.statusCode, 200, atribuicao.body);
    const entrega: EntregaDoPedido = atribuicao.json();
    assert.equal(entrega.entregadorAtual?.pessoa.nomeExibicao, "Paulo Entregador");
    assert.equal(entrega.historico.length, 1);
  });

  it("pedido não sai diretamente: mesmo atribuído, exige uma rota liberada", async () => {
    const pedido = await pedidoPronto();
    const semEntregador = await avancar(pedido.id, "pronto");
    assert.equal(semEntregador.statusCode, 409);
    assert.equal(semEntregador.json().codigo, "TRANSICAO_PEDIDO_INVALIDA");
    assert.equal((await ctx.api(A, "GET", `/empresas/${pizzaria.id}/pedidos/${pedido.id}`)).json().status, "pronto");

    assert.equal((await atribuir(A, pizzaria, pedido.id, { entregadorId: paulo })).statusCode, 200);
    assert.equal((await avancar(pedido.id, "pronto")).statusCode, 409, "atribuição isolada não substitui a rota liberada");
  });

  it("entregador inativo e de outra empresa são recusados", async () => {
    const pedido = await pedidoPronto();
    const naFarmacia: ListaEntregadores = (await ctx.api(A, "GET", `/empresas/${farmacia.id}/entregadores`)).json();
    const idNaFarmacia = naFarmacia.entregadores[0]?.id ?? "";

    assert.equal((await atribuir(A, pizzaria, pedido.id, { entregadorId: idNaFarmacia })).statusCode, 404, "vínculo de outra empresa");
    assert.equal((await atribuir(A, pizzaria, pedido.id, { entregadorId: randomUUID() })).statusCode, 404);

    assert.equal((await ctx.api(A, "PATCH", `/empresas/${pizzaria.id}/entregadores/${carlos}`, { status: "inativo" })).statusCode, 200);
    const inativo = await atribuir(A, pizzaria, pedido.id, { entregadorId: carlos });
    assert.equal(inativo.statusCode, 409);
    assert.equal(inativo.json().codigo, "ENTREGADOR_INATIVO");
    assert.equal((await ctx.api(A, "PATCH", `/empresas/${pizzaria.id}/entregadores/${carlos}`, { status: "ativo" })).statusCode, 200);
    // Reativar o vínculo não devolve a disponibilidade: ela é escolha dele.
    assert.equal((await ficarDisponivel(C, carlos)).statusCode, 200);
  });

  it("atribuição concorrente resolve para UM entregador atual, com histórico coerente", async () => {
    const pedido = await pedidoPronto();

    const [primeira, segunda] = await Promise.all([
      atribuir(A, pizzaria, pedido.id, { entregadorId: paulo, entregadorAtualId: null }),
      atribuir(A, pizzaria, pedido.id, { entregadorId: carlos, entregadorAtualId: null }),
    ]);
    assert.deepEqual([primeira.statusCode, segunda.statusCode].sort(), [200, 409]);

    const atuais = await ctx.banco.select().from(atribuicoesEntrega).where(eq(atribuicoesEntrega.pedidoId, pedido.id));
    assert.equal(atuais.filter((linha) => linha.encerradoEm === null).length, 1, "nunca dois entregadores atuais");
  });
});

describe("reatribuição e revogação", () => {
  it("atribuição MANUAL de pedido pronto cria a ROTA dele, já liberada: o entregador pode sair ou recusar, como no despacho automático", async () => {
    const pedido = await pedidoPronto();
    assert.equal((await atribuir(A, pizzaria, pedido.id, { entregadorId: paulo })).statusCode, 200);

    const saidas = ((await ctx.api(P, "GET", "/entregas/saidas")).json() as { saidas: Array<{ id: string; status: string; paradas: Array<{ pedidoId: string }> }> }).saidas;
    const rota = saidas.find((saida) => saida.paradas.some((parada) => parada.pedidoId === pedido.id));
    assert.ok(rota, "o pedido chega ao entregador dentro de uma rota, não solto");
    assert.equal(rota.status, "liberada_retirada", "é este estado que mostra 'Sair para entrega' e 'Recusar rota' no app");
    assert.equal(rota.paradas.length, 1);

    // As MESMAS ações do fluxo automático funcionam: sair para entrega…
    const iniciada = await ctx.api(P, "POST", `/entregas/saidas/${rota.id}/iniciar`);
    assert.equal(iniciada.statusCode, 200, iniciada.body);
    const atual = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/pedidos/${pedido.id}`)).json() as { status: string };
    assert.equal(atual.status, "saiu_para_entrega");
    // …e concluir a entrega, que encerra a rota.
    assert.equal((await ctx.api(P, "POST", `/entregas/saidas/${rota.id}/paradas/${pedido.id}/concluir`)).statusCode, 200);

    // …ou recusar: a rota volta para a fila e deixa de ser dele.
    const outro = await pedidoPronto();
    assert.equal((await atribuir(A, pizzaria, outro.id, { entregadorId: paulo })).statusCode, 200);
    const segunda = ((await ctx.api(P, "GET", "/entregas/saidas")).json() as { saidas: Array<{ id: string; paradas: Array<{ pedidoId: string }> }> }).saidas.find((saida) => saida.paradas.some((parada) => parada.pedidoId === outro.id));
    assert.ok(segunda);
    assert.equal((await ctx.api(P, "POST", `/entregas/saidas/${segunda.id}/recusar`)).statusCode, 200);
    assert.equal((await ctx.api(P, "GET", `/entregas/${outro.id}`)).statusCode, 404);
  });

  it("trocar de entregador move o acesso e preserva o histórico", async () => {
    const pedido = await pedidoPronto();
    assert.equal((await atribuir(A, pizzaria, pedido.id, { entregadorId: paulo })).statusCode, 200);
    assert.equal((await ctx.api(P, "GET", `/entregas/${pedido.id}`)).statusCode, 200);

    const troca = await atribuir(A, pizzaria, pedido.id, { entregadorId: carlos, entregadorAtualId: paulo });
    assert.equal(troca.statusCode, 200, troca.body);
    const entrega: EntregaDoPedido = troca.json();

    assert.equal(entrega.entregadorAtual?.pessoa.nomeExibicao, "Carlos Entregador");
    assert.deepEqual(entrega.historico.map((evento) => evento.entregador.nomeExibicao), ["Paulo Entregador", "Carlos Entregador"]);
    assert.ok(entrega.historico[0]?.encerradoEm, "a atribuição de Paulo foi encerrada, não apagada");
    // Acesso segue a atribuição ATUAL: quem perdeu o pedido perde o acesso na hora.
    assert.equal((await ctx.api(P, "GET", `/entregas/${pedido.id}`)).statusCode, 404);
    assert.equal((await ctx.api(C, "GET", `/entregas/${pedido.id}`)).statusCode, 200);
  });

  it("pedido dentro de uma saída em andamento não é reatribuído fora da rota", async () => {
    const pedido = await pedidoPronto();
    await sairParaEntrega(pedido, paulo, P);

    const troca = await atribuir(A, pizzaria, pedido.id, { entregadorId: carlos, entregadorAtualId: paulo });
    assert.equal(troca.statusCode, 409, "a atribuição isolada não desmonta uma rota em execução");
    assert.equal((await ctx.api(P, "GET", `/entregas/${pedido.id}`)).statusCode, 200);
    assert.equal((await ctx.api(C, "GET", `/entregas/${pedido.id}`)).statusCode, 404);
  });

  it("desativar o vínculo revoga as entregas em aberto imediatamente", async () => {
    const pedido = await pedidoPronto();
    assert.equal((await atribuir(A, pizzaria, pedido.id, { entregadorId: carlos })).statusCode, 200);
    assert.equal((await ctx.api(C, "GET", `/entregas/${pedido.id}`)).statusCode, 200);

    assert.equal((await ctx.api(A, "PATCH", `/empresas/${pizzaria.id}/entregadores/${carlos}`, { status: "inativo" })).statusCode, 200);
    assert.equal((await ctx.api(C, "GET", `/entregas/${pedido.id}`)).statusCode, 404, "acesso acaba na hora");
    const lista: ListaEntregas = (await ctx.api(C, "GET", "/entregas")).json();
    assert.equal(lista.entregas.some((entrega) => entrega.pedidoId === pedido.id), false);
    // O pedido volta a não ter entregador: não sai para entrega sem alguém levando.
    assert.equal((await avancar(pedido.id, "pronto")).statusCode, 409);
    const historico: EntregaDoPedido = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/pedidos/${pedido.id}/entrega`)).json();
    assert.equal(historico.entregadorAtual, null);
    assert.equal(historico.historico.at(-1)?.motivoEncerramento, "Entregador desativado");

    assert.equal((await ctx.api(A, "PATCH", `/empresas/${pizzaria.id}/entregadores/${carlos}`, { status: "ativo" })).statusCode, 200);
    assert.equal((await ficarDisponivel(C, carlos)).statusCode, 200);
  });
});

describe("área do entregador", () => {
  it("lista só as entregas atribuídas a ele agora, com o que precisa para entregar", async () => {
    const meu = await pedidoPronto();
    const doOutro = await pedidoPronto();
    assert.equal((await atribuir(A, pizzaria, meu.id, { entregadorId: paulo })).statusCode, 200);
    assert.equal((await atribuir(A, pizzaria, doOutro.id, { entregadorId: carlos })).statusCode, 200);

    const lista: ListaEntregas = (await ctx.api(P, "GET", "/entregas")).json();
    assert.ok(lista.entregas.some((entrega) => entrega.pedidoId === meu.id));
    assert.equal(lista.entregas.some((entrega) => entrega.pedidoId === doOutro.id), false, "entrega de outro entregador não aparece");

    const entrega: EntregaAtribuida = (await ctx.api(P, "GET", `/entregas/${meu.id}`)).json();
    assert.equal(entrega.empresa.nome, "Pizzaria BH");
    assert.equal(entrega.destino.logradouro, "Rua das Flores");
    assert.equal(entrega.destino.numero, "150");
    // Ponto SNAPSHOT confirmado pelo cliente: o entregador não geocodifica de novo.
    assert.equal(entrega.destino.latitude, -19.919125);
    assert.equal(entrega.cliente.nomeExibicao, "Bruna Cliente");
    assert.equal(entrega.formaPagamentoNaEntrega, "dinheiro");
    assert.equal(entrega.trocoParaCentavos, 10000);
    assert.equal(entrega.itens[0]?.quantidade, 2);

    // Privacidade do cliente: nada de telefone, conta, outros endereços ou preço unitário.
    const bruto = JSON.stringify(entrega);
    assert.equal(bruto.includes("+55"), false);
    assert.equal(bruto.includes("precoUnitarioCentavos"), false);
    assert.equal("enderecos" in entrega, false);
  });

  it("um entregador pode ter várias entregas ativas ao mesmo tempo", async () => {
    const primeiro = await pedidoPronto();
    const segundo = await pedidoPronto();
    for (const pedido of [primeiro, segundo]) assert.equal((await atribuir(A, pizzaria, pedido.id, { entregadorId: paulo })).statusCode, 200);

    const lista: ListaEntregas = (await ctx.api(P, "GET", "/entregas")).json();
    for (const pedido of [primeiro, segundo]) assert.ok(lista.entregas.some((entrega) => entrega.pedidoId === pedido.id), pedido.id);
  });

  it("entregue e cancelado saem da lista ativa, mas o histórico permanece", async () => {
    const entregue = await pedidoPronto();
    await sairParaEntrega(entregue, paulo, P);
    assert.equal((await avancar(entregue.id, "saiu_para_entrega")).statusCode, 200);

    const cancelado = await pedidoPronto();
    assert.equal((await atribuir(A, pizzaria, cancelado.id, { entregadorId: paulo })).statusCode, 200);
    assert.equal((await ctx.api(A, "POST", `/empresas/${pizzaria.id}/pedidos/${cancelado.id}/cancelar`, { statusAtual: "pronto", motivo: "Loja fechou" })).statusCode, 200);

    const lista: ListaEntregas = (await ctx.api(P, "GET", "/entregas")).json();
    for (const pedido of [entregue, cancelado]) assert.equal(lista.entregas.some((entrega) => entrega.pedidoId === pedido.id), false, pedido.id);
    assert.equal((await ctx.api(P, "GET", `/entregas/${cancelado.id}`)).statusCode, 404);

    for (const pedido of [entregue, cancelado]) {
      const historico: EntregaDoPedido = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/pedidos/${pedido.id}/entrega`)).json();
      assert.equal(historico.historico.at(-1)?.entregador.nomeExibicao, "Paulo Entregador", "auditoria preservada");
    }
  });

  it("empresas diferentes não se misturam, e estranhos não acessam nada", async () => {
    const naPizzaria = await pedidoPronto();
    assert.equal((await atribuir(A, pizzaria, naPizzaria.id, { entregadorId: paulo })).statusCode, 200);

    // Paulo também entrega para a Farmácia, mas só vê o que está atribuído A ELE lá.
    const naFarmacia = await pedidoPronto(farmacia, dipirona, conversaBF);
    assert.equal((await ctx.api(P, "GET", `/entregas/${naFarmacia.id}`)).statusCode, 404, "pedido de outra empresa sem atribuição");

    // Estranhos (cliente, terceiro e anônimo) não acessam entrega nenhuma.
    for (const pessoa of [B, R]) assert.equal((await ctx.api(pessoa, "GET", `/entregas/${naPizzaria.id}`)).statusCode, 404);
    assert.deepEqual((await ctx.api(R, "GET", "/entregas")).json().entregas, []);
    assert.equal((await ctx.api(null, "GET", "/entregas")).statusCode, 401);
    // Nem manipulando ids de empresa/pedido nas rotas administrativas.
    assert.equal((await atribuir(P, pizzaria, naPizzaria.id, { entregadorId: paulo })).statusCode, 404);
    assert.equal((await atribuir(R, pizzaria, naPizzaria.id, { entregadorId: paulo })).statusCode, 404);
    assert.equal((await ctx.api(A, "GET", `/empresas/${farmacia.id}/pedidos/${naPizzaria.id}/entrega`)).statusCode, 404);
  });
});

describe("disponibilidade operacional", () => {
  it("vínculo aceito começa INDISPONÍVEL: ninguém recebe entrega sem escolher", async () => {
    const convite = await ctx.api(A, "POST", `/empresas/${farmacia.id}/entregadores`, { nomeUsuario: `${PREFIXO}_c` });
    assert.equal(convite.statusCode, 201);
    const vinculo: string = convite.json().id;
    assert.equal((await ctx.api(C, "POST", `/entregas/convites/${vinculo}`, { resposta: "aceitar" })).statusCode, 200);

    const lista: ListaEntregadores = (await ctx.api(A, "GET", `/empresas/${farmacia.id}/entregadores`)).json();
    const registro = lista.entregadores.find((item) => item.id === vinculo);
    assert.equal(registro?.status, "ativo", "o vínculo profissional existe");
    assert.equal(registro?.disponivel, false, "mas ele ainda não está aceitando entregas");

    assert.equal((await ficarDisponivel(C, vinculo)).statusCode, 200);
    const depois: ListaEntregadores = (await ctx.api(A, "GET", `/empresas/${farmacia.id}/entregadores`)).json();
    assert.equal(depois.entregadores.find((item) => item.id === vinculo)?.disponivel, true);
    // Volta a ficar indisponível quando quiser.
    assert.equal((await ficarDisponivel(C, vinculo, false)).statusCode, 200);
    assert.equal((await ctx.api(C, "GET", "/entregas/vinculos")).json().vinculos.find((item: { id: string }) => item.id === vinculo).disponivel, false);
  });

  it("a disponibilidade é por empresa e pode valer em várias ao mesmo tempo", async () => {
    const naFarmacia = await ctx.criarEntregadorAtivo(A, farmacia.id, P, `${PREFIXO}_p`, false);
    assert.equal((await ficarDisponivel(P, paulo)).statusCode, 200, "disponível na Pizzaria");

    const vinculos: ListaVinculosEntregador = (await ctx.api(P, "GET", "/entregas/vinculos")).json();
    assert.equal(vinculos.vinculos.find((item) => item.id === paulo)?.disponivel, true);
    assert.equal(vinculos.vinculos.find((item) => item.id === naFarmacia)?.disponivel, false, "cada empresa tem a sua");

    // Pode ficar disponível nas duas ao mesmo tempo: o Jaa não escolhe por ele.
    assert.equal((await ficarDisponivel(P, naFarmacia)).statusCode, 200);
    const asDuas: ListaVinculosEntregador = (await ctx.api(P, "GET", "/entregas/vinculos")).json();
    assert.equal(asDuas.vinculos.filter((item) => item.disponivel).length >= 2, true);

    // E uma empresa não enxerga a disponibilidade dele na outra.
    const naPizzaria: ListaEntregadores = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/entregadores`)).json();
    assert.equal(naPizzaria.entregadores.some((item) => item.id === naFarmacia), false, "vínculo da Farmácia não aparece na Pizzaria");
    assert.equal((await ficarDisponivel(P, naFarmacia, false)).statusCode, 200);
  });

  it("só o próprio entregador muda a própria disponibilidade", async () => {
    // A empresa não tem rota para isso; nem o dono, nem outro entregador, nem um estranho.
    for (const pessoa of [A, C, R, B]) {
      assert.equal((await ficarDisponivel(pessoa, paulo)).statusCode, 404, "ninguém altera a disponibilidade de outro");
    }
    assert.equal((await ficarDisponivel(P, randomUUID())).statusCode, 404, "vínculo inexistente");
    assert.equal((await ctx.api(null, "PATCH", `/entregas/vinculos/${paulo}`, { disponivel: true })).statusCode, 401);
    // Paulo continua com a disponibilidade que ELE escolheu.
    const vinculos: ListaVinculosEntregador = (await ctx.api(P, "GET", "/entregas/vinculos")).json();
    assert.equal(vinculos.vinculos.find((item) => item.id === paulo)?.disponivel, true);
  });

  it("convite pendente e vínculo inativo não ficam disponíveis", async () => {
    const convite = await ctx.api(A, "POST", `/empresas/${farmacia.id}/entregadores`, { nomeUsuario: `${PREFIXO}_r` });
    const pendente: string = convite.json().id;
    assert.equal((await ficarDisponivel(R, pendente)).statusCode, 404, "convite pendente não escolhe disponibilidade");

    assert.equal((await ctx.api(R, "POST", `/entregas/convites/${pendente}`, { resposta: "aceitar" })).statusCode, 200);
    assert.equal((await ficarDisponivel(R, pendente)).statusCode, 200);
    // Desativar o vínculo derruba a disponibilidade e impede escolher de novo.
    assert.equal((await ctx.api(A, "PATCH", `/empresas/${farmacia.id}/entregadores/${pendente}`, { status: "inativo" })).statusCode, 200);
    const lista: ListaEntregadores = (await ctx.api(A, "GET", `/empresas/${farmacia.id}/entregadores`)).json();
    assert.equal(lista.entregadores.find((item) => item.id === pendente)?.disponivel, false);
    assert.equal((await ficarDisponivel(R, pendente)).statusCode, 404);
  });

  it("indisponível não recebe NOVA atribuição nem reatribuição, mas mantém o que já é dele", async () => {
    const jaAtribuido = await pedidoPronto();
    assert.equal((await atribuir(A, pizzaria, jaAtribuido.id, { entregadorId: paulo })).statusCode, 200);

    // Paulo decide parar de aceitar novas entregas da Pizzaria.
    assert.equal((await ficarDisponivel(P, paulo, false)).statusCode, 200);

    // O pedido que já era dele continua dele: nada é cancelado, devolvido nem escondido.
    assert.equal((await ctx.api(P, "GET", `/entregas/${jaAtribuido.id}`)).statusCode, 200);
    const minhas: ListaEntregas = (await ctx.api(P, "GET", "/entregas")).json();
    assert.ok(minhas.entregas.some((entrega) => entrega.pedidoId === jaAtribuido.id));
    assert.equal((await avancar(jaAtribuido.id, "pronto")).statusCode, 409, "sair ainda exige rota liberada, independentemente da disponibilidade");

    // Mas não recebe nada novo.
    const novo = await pedidoPronto();
    const recusa = await atribuir(A, pizzaria, novo.id, { entregadorId: paulo });
    assert.equal(recusa.statusCode, 409);
    assert.equal(recusa.json().codigo, "ENTREGADOR_INDISPONIVEL");
    assert.equal((await ctx.api(P, "GET", `/entregas/${novo.id}`)).statusCode, 404);

    // Nem por reatribuição: Carlos (disponível) fica com ele, e Paulo indisponível não pode receber de volta.
    assert.equal((await atribuir(A, pizzaria, novo.id, { entregadorId: carlos })).statusCode, 200);
    assert.equal((await atribuir(A, pizzaria, novo.id, { entregadorId: paulo, entregadorAtualId: carlos })).statusCode, 409);
    const entrega: EntregaDoPedido = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/pedidos/${novo.id}/entrega`)).json();
    assert.equal(entrega.entregadorAtual?.id, carlos, "a falha não tirou o entregador atual");

    assert.equal((await ficarDisponivel(P, paulo)).statusCode, 200);
  });

  it("tela velha do gestor não burla: vale o estado ATUAL no momento da operação", async () => {
    const pedido = await pedidoPronto();
    // O gestor carregou a lista com Carlos disponível…
    const listaAntiga: ListaEntregadores = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/entregadores`)).json();
    assert.equal(listaAntiga.entregadores.find((item) => item.id === carlos)?.disponivel, true);

    // …mas Carlos ficou indisponível antes de o gestor confirmar.
    assert.equal((await ficarDisponivel(C, carlos, false)).statusCode, 200);
    assert.equal((await atribuir(A, pizzaria, pedido.id, { entregadorId: carlos })).statusCode, 409);
    const entrega: EntregaDoPedido = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/pedidos/${pedido.id}/entrega`)).json();
    assert.equal(entrega.entregadorAtual, null, "nada foi atribuído");

    assert.equal((await ficarDisponivel(C, carlos)).statusCode, 200);
  });

  it("a empresa do vínculo recebe a mudança em tempo real; outra empresa não", async () => {
    const naFarmacia = await ctx.criarEntregadorAtivo(A, farmacia.id, P, `${PREFIXO}_p`, false);
    const [socketPizzaria, socketFarmacia] = await Promise.all([ctx.conectar(como(A, pizzaria.identidadeId)), ctx.conectar(como(A, farmacia.identidadeId))]);
    const naPizzaria = coletar<EventoEntregadorDisponibilidade>(socketPizzaria, EVENTO_ENTREGADOR_DISPONIBILIDADE);
    const daFarmacia = coletar<EventoEntregadorDisponibilidade>(socketFarmacia, EVENTO_ENTREGADOR_DISPONIBILIDADE);

    assert.equal((await ficarDisponivel(P, naFarmacia)).statusCode, 200);
    await aguardarAte(() => daFarmacia.length === 1);
    assert.equal(daFarmacia[0]?.entregador.disponivel, true);
    assert.equal(daFarmacia[0]?.entregador.pessoa.nomeExibicao, "Paulo Entregador");
    assert.equal(naPizzaria.length, 0, "a Pizzaria não descobre a disponibilidade dele na Farmácia");

    assert.equal((await ficarDisponivel(P, paulo, false)).statusCode, 200);
    await aguardarAte(() => naPizzaria.length === 1);
    assert.equal(naPizzaria[0]?.entregador.disponivel, false);
    assert.equal(daFarmacia.length, 1, "e a Farmácia não é avisada do que aconteceu na Pizzaria");

    assert.equal((await ficarDisponivel(P, paulo)).statusCode, 200);
    assert.equal((await ficarDisponivel(P, naFarmacia, false)).statusCode, 200);
  });
});

describe("realtime das entregas", () => {
  it("o entregador recebe a atribuição, as mudanças e a perda do pedido; ninguém mais recebe", async () => {
    const pedido = await pedidoPronto();
    const [socketPaulo, socketCarlos, socketCliente] = await Promise.all([ctx.conectar(P), ctx.conectar(C), ctx.conectar(B)]);
    const dePaulo = coletar<EventoEntregaAtualizada>(socketPaulo, EVENTO_ENTREGA_ATUALIZADA);
    const deCarlos = coletar<EventoEntregaAtualizada>(socketCarlos, EVENTO_ENTREGA_ATUALIZADA);
    const doCliente = coletar<EventoEntregaAtualizada>(socketCliente, EVENTO_ENTREGA_ATUALIZADA);

    assert.equal((await atribuir(A, pizzaria, pedido.id, { entregadorId: paulo })).statusCode, 200);
    await aguardarAte(() => dePaulo.length === 1);
    assert.equal(dePaulo[0]?.entrega?.pedidoId, pedido.id);
    assert.equal(dePaulo[0]?.entrega?.status, "pronto");
    assert.equal(doCliente.length, 0, "cliente não recebe eventos de entrega");

    // Reatribuição enquanto ainda está pronto: sai da lista de Paulo e entra na de Carlos.
    assert.equal((await atribuir(A, pizzaria, pedido.id, { entregadorId: carlos, entregadorAtualId: paulo })).statusCode, 200);
    await aguardarAte(() => dePaulo.length === 2 && deCarlos.length === 1);
    assert.equal(dePaulo[1]?.entrega, null, "quem perdeu o pedido é avisado para removê-lo da tela");
    assert.equal(deCarlos[0]?.entrega?.pedidoId, pedido.id);

    // Cancelar encerra a entrega para quem estava com ela.
    assert.equal((await ctx.api(A, "POST", `/empresas/${pizzaria.id}/pedidos/${pedido.id}/cancelar`, { statusAtual: "pronto", motivo: "Cliente desistiu" })).statusCode, 200);
    await aguardarAte(() => deCarlos.length === 2);
    assert.equal(deCarlos[1]?.entrega, null);
    assert.equal(doCliente.length, 0);
  });
});

/*
 * O CICLO COMPLETO, com a Rita: a empresa conversa normalmente → convida → (pendente não é base) →
 * ela aceita → entrega → a empresa desativa → o histórico fica. Quatro coisas que não se confundem:
 * convite pendente, vínculo ativo, disponibilidade e entregador desativado pelo gestor.
 */
describe("convite, aceite e desativação pelo gestor", () => {
  let rita = "";
  const quadro = async (): Promise<EntregadorDaEmpresa[]> => ((await ctx.api(A, "GET", `/empresas/${pizzaria.id}/entregadores`)).json() as ListaEntregadores).entregadores;
  const naRita = async () => (await quadro()).find((item) => item.id === rita);
  const alterarStatus = (status: "ativo" | "inativo", empresa = pizzaria, pessoa = A) => ctx.api(pessoa, "PATCH", `/empresas/${empresa.id}/entregadores/${rita}`, { status });

  it("procurar entregador é conversa normal: mensagem de TEXTO comum, com não lida, sem nada de convite", async () => {
    const comoPizzaria = como(A, pizzaria.identidadeId);
    const conversaId = await ctx.abrirConversa(comoPizzaria, `${PREFIXO}_r`);
    const mensagem = await ctx.enviar(comoPizzaria, conversaId, "Precisamos de entregador das 18h às 23h. Se tiver interesse, me chama.");
    assert.equal(mensagem.tipo, "texto");
    assert.equal(mensagem.pedido, null);
    assert.deepEqual(Object.keys(mensagem).sort(), ["agendamento", "anexo", "conteudo", "conversaId", "criadoEm", "editadaEm", "estado", "excluidaEm", "id", "mensagemRespondida", "pedido", "remetenteIdentidadeId", "tipo"]);
    const daRita = (await ctx.lista(R)).conversas.find((item) => item.id === conversaId);
    assert.equal(daRita?.naoLidas, 1);
    assert.equal(daRita?.ultimaMensagem?.tipo, "texto");
    assert.equal((await ctx.enviar(R, conversaId, "Tenho interesse!")).tipo, "texto");
  });

  it("convite PENDENTE não põe a pessoa na base: sem disponibilidade, sem atribuição, fora da operação", async () => {
    rita = (await quadro()).find((item) => item.pessoa.identidadeId === R.identidadeId)?.id ?? "";
    assert.equal((await naRita())?.status, "convidado");
    assert.equal((await ficarDisponivel(R, rita)).statusCode, 404);
    const pedido = await pedidoPronto();
    assert.equal((await atribuir(A, pizzaria, pedido.id, { entregadorId: rita })).statusCode, 409);
    const operacao = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/operacao`)).json() as { fila: { id: string }[]; foraDaBase: { id: string }[] };
    assert.equal([...operacao.fila, ...operacao.foraDaBase].some((item) => item.id === rita), false);
    const vinculoDela = ((await ctx.api(R, "GET", "/entregas/vinculos")).json() as ListaVinculosEntregador).vinculos.find((item) => item.id === rita);
    assert.deepEqual([vinculoDela?.status, vinculoDela?.disponivel], ["convidado", false]);
    assert.equal((await ctx.api(A, "POST", `/empresas/${pizzaria.id}/pedidos/${pedido.id}/cancelar`, { statusAtual: "pronto", motivo: "Teste encerrado" })).statusCode, 200);
  });

  it("a empresa nunca ativa quem não aceitou — nem o convite pendente, nem o que ela mesma desativou antes do aceite", async () => {
    assert.equal((await alterarStatus("ativo")).statusCode, 404);
    assert.equal((await alterarStatus("inativo")).statusCode, 200, "a empresa pode desistir do convite");
    assert.equal(((await ctx.api(R, "GET", "/entregas/convites")).json() as ListaConvitesEntregador).convites.some((item) => item.id === rita), false);
    assert.equal((await alterarStatus("ativo")).statusCode, 404, "sem aceite, só um novo convite");
    assert.equal((await naRita())?.status, "inativo");
    assert.equal((await naRita())?.respondidoEm, null);
  });

  it("reconvite reabre o MESMO vínculo; o aceite ativa a base SEM ligar a disponibilidade", async () => {
    const novo = await ctx.api(A, "POST", `/empresas/${pizzaria.id}/entregadores`, { nomeUsuario: `${PREFIXO}_r` });
    assert.equal(novo.statusCode, 201, novo.body);
    assert.deepEqual([novo.json().id, novo.json().status], [rita, "convidado"]);

    assert.equal((await ctx.api(C, "POST", `/entregas/convites/${rita}`, { resposta: "aceitar" })).statusCode, 404, "só a convidada aceita");
    assert.equal((await ctx.api(R, "POST", `/entregas/convites/${rita}`, { resposta: "aceitar" })).statusCode, 200);
    assert.equal((await ctx.api(R, "POST", `/entregas/convites/${rita}`, { resposta: "aceitar" })).statusCode, 404, "aceitar de novo não encontra convite");

    const aceita = await naRita();
    assert.deepEqual([aceita?.status, aceita?.disponivel], ["ativo", false]);
    assert.ok(aceita?.respondidoEm);
    // Na base, mas ainda não recebe entrega: disponibilidade é escolha dela.
    const pedido = await pedidoPronto();
    const semDisponibilidade = await atribuir(A, pizzaria, pedido.id, { entregadorId: rita });
    assert.equal(semDisponibilidade.statusCode, 409);
    assert.equal(semDisponibilidade.json().codigo, "ENTREGADOR_INDISPONIVEL");
    assert.equal((await ficarDisponivel(R, rita)).statusCode, 200);
    assert.equal((await atribuir(A, pizzaria, pedido.id, { entregadorId: rita })).statusCode, 200);
    assert.equal((await ctx.api(A, "POST", `/empresas/${pizzaria.id}/pedidos/${pedido.id}/cancelar`, { statusAtual: "pronto", motivo: "Teste encerrado" })).statusCode, 200);
  });

  it("o gestor desativa: sai da disponibilidade, não recebe entrega nova e o histórico do que entregou fica intacto", async () => {
    const entregue = await pedidoPronto();
    await sairParaEntrega(entregue, rita, R);
    const [saida] = ((await ctx.api(R, "GET", "/entregas/saidas")).json() as { saidas: { id: string }[] }).saidas;
    assert.ok(saida);
    assert.equal((await ctx.api(R, "POST", `/entregas/saidas/${saida.id}/paradas/${entregue.id}/concluir`)).statusCode, 200);
    const atribuicoesAntes = await ctx.banco.select().from(atribuicoesEntrega).where(eq(atribuicoesEntrega.entregadorId, rita));
    assert.ok(atribuicoesAntes.length >= 2);

    // Só quem opera ESTA empresa desativa: outra empresa e um estranho não alcançam o vínculo.
    assert.equal((await alterarStatus("inativo", farmacia)).statusCode, 404);
    assert.equal((await alterarStatus("inativo", pizzaria, C)).statusCode, 404);
    assert.equal((await alterarStatus("inativo")).statusCode, 200);

    const desativada = await naRita();
    assert.deepEqual([desativada?.status, desativada?.disponivel], ["inativo", false]);
    assert.equal((await ficarDisponivel(R, rita)).statusCode, 404, "desativada não escolhe disponibilidade");
    const novoPedido = await pedidoPronto();
    const recusada = await atribuir(A, pizzaria, novoPedido.id, { entregadorId: rita });
    assert.equal(recusada.statusCode, 409);
    assert.equal(recusada.json().codigo, "ENTREGADOR_INATIVO");
    assert.equal((await ctx.api(A, "POST", `/empresas/${pizzaria.id}/saidas`, { entregadorId: rita, pedidoIds: [novoPedido.id] })).statusCode, 409);
    assert.equal((await ctx.api(A, "POST", `/empresas/${pizzaria.id}/pedidos/${novoPedido.id}/cancelar`, { statusAtual: "pronto", motivo: "Teste encerrado" })).statusCode, 200);

    // Nada do que ela entregou foi apagado: pedido, auditoria da entrega e a rota continuam lá.
    const pedido: Pedido = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/pedidos/${entregue.id}`)).json();
    assert.equal(pedido.status, "entregue");
    const historico: EntregaDoPedido = (await ctx.api(A, "GET", `/empresas/${pizzaria.id}/pedidos/${entregue.id}/entrega`)).json();
    assert.equal(historico.historico.at(-1)?.entregador.nomeExibicao, "Rita Estranha");
    const atribuicoesDepois = await ctx.banco.select().from(atribuicoesEntrega).where(eq(atribuicoesEntrega.entregadorId, rita));
    assert.equal(atribuicoesDepois.length, atribuicoesAntes.length);
    assert.equal((await ctx.api(A, "GET", `/empresas/${pizzaria.id}/saidas/${saida.id}`)).statusCode, 200);
  });

  it("quem já aceitou pode ser reativado pela empresa — e volta com a disponibilidade desligada", async () => {
    assert.equal((await alterarStatus("ativo")).statusCode, 200);
    const reativada = await naRita();
    assert.deepEqual([reativada?.status, reativada?.disponivel], ["ativo", false]);
  });
});
