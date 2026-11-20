import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { EmpresaPublica, GrupoOpcoesPublico, ProdutoPublico } from "@jaa/contratos";
import { adicionarAoCarrinho, alterarQuantidade, escolhasDaMontagem, itensParaPedido, removerDoCarrinho, totalCentavos, type Carrinho } from "./carrinho.ts";
import { TEXTO_CONTA_PARA_CONFIRMAR, TEXTO_CONTA_PARA_ENDERECO, planejarTransferencia, revalidarCarrinho, textoDaRevisao } from "./carrinho-do-visitante.ts";
import { carrinhoAtual, guardarCarrinho } from "./deposito-carrinho.ts";

/*
 * CARRINHO DO VISITANTE (Web): monta como qualquer pessoa, a conta só entra no endereço/confirmação, e ao
 * entrar o carrinho vai para a identidade PESSOAL da conta — conferido com o catálogo de agora.
 */

// Armazenamento do navegador, em memória (o depósito lê `window.localStorage` só quando é chamado).
const guardados = new Map<string, string>();
Object.assign(globalThis, {
  window: {
    localStorage: {
      getItem: (chave: string) => guardados.get(chave) ?? null,
      setItem: (chave: string, valor: string) => void guardados.set(chave, valor),
      removeItem: (chave: string) => void guardados.delete(chave),
    },
  },
});

const VISITANTE = "aaaaaaaa-0000-4000-8000-00000000000a";
const PESSOAL = "bbbbbbbb-0000-4000-8000-00000000000b";
const OUTRA_CONTA = "cccccccc-0000-4000-8000-00000000000c";

const pastelaria: EmpresaPublica = { identidadeId: "dddddddd-0000-4000-8000-000000000001", nome: "Pastelaria", nomeUsuario: "pastelaria", slug: "pastelaria" };
const farmacia: EmpresaPublica = { identidadeId: "dddddddd-0000-4000-8000-000000000002", nome: "Farmácia", nomeUsuario: "farmacia", slug: "farmacia" };
const produto = (id: string, nome: string, precoCentavos: number, personalizavel = false): ProdutoPublico => ({ id, nome, descricao: null, precoCentavos, disponibilidade: "disponivel", categoriaId: null, imagemUrl: null, personalizavel });
const pastel = produto("11111111-0000-4000-8000-000000000001", "Pastel", 1200);
const caldo = produto("11111111-0000-4000-8000-000000000002", "Caldo de cana", 800);
const prato = produto("11111111-0000-4000-8000-000000000003", "Monte seu prato", 2500, true);
const remedio = produto("11111111-0000-4000-8000-000000000004", "Dipirona", 900);
const tamanho: GrupoOpcoesPublico = {
  id: "22222222-0000-4000-8000-000000000001",
  nome: "Tamanho",
  instrucao: null,
  minimoEscolhas: 1,
  maximoEscolhas: 1,
  opcoes: [
    { id: "33333333-0000-4000-8000-000000000001", nome: "Pequeno", precoAdicionalCentavos: 0 },
    { id: "33333333-0000-4000-8000-000000000002", nome: "Grande", precoAdicionalCentavos: 500 },
  ],
};

function montar(...passos: ((carrinho: Carrinho | null) => Carrinho)[]): Carrinho {
  let carrinho: Carrinho | null = null;
  for (const passo of passos) carrinho = passo(carrinho);
  assert.ok(carrinho);
  return carrinho;
}
const add = (empresa: EmpresaPublica, item: ProdutoPublico, quantidade = 1, opcaoIds: string[] = []) => (carrinho: Carrinho | null) => {
  const resultado = adicionarAoCarrinho(carrinho, empresa, item, quantidade, escolhasDaMontagem([tamanho], opcaoIds));
  assert.equal(resultado.tipo, "adicionado");
  return resultado.tipo === "adicionado" ? resultado.carrinho : (carrinho as Carrinho);
};
const grande = tamanho.opcoes[1]?.id ?? "";

describe("visitante monta o carrinho (o mesmo carrinho de sempre, guardado pela identidade dele)", () => {
  it("adiciona, altera quantidade, remove e vê os valores", () => {
    let carrinho = montar(add(pastelaria, pastel, 2), add(pastelaria, caldo));
    guardarCarrinho(VISITANTE, carrinho);
    assert.equal(totalCentavos(carrinhoAtual(VISITANTE)), 2 * 1200 + 800);
    carrinho = alterarQuantidade(carrinho, carrinho.itens[0]?.linhaId ?? "", 3);
    carrinho = removerDoCarrinho(carrinho, carrinho.itens[1]?.linhaId ?? "");
    guardarCarrinho(VISITANTE, carrinho);
    assert.deepEqual(itensParaPedido(carrinhoAtual(VISITANTE) as Carrinho), [{ produtoId: pastel.id, quantidade: 3 }]);
    guardarCarrinho(VISITANTE, null);
  });

  it("montagem (complementos) e quantidade entram no valor; outra empresa continua perguntando", () => {
    const carrinho = montar(add(pastelaria, prato, 2, [grande]));
    assert.equal(totalCentavos(carrinho), 2 * (2500 + 500));
    assert.deepEqual(itensParaPedido(carrinho), [{ produtoId: prato.id, quantidade: 2, opcaoIds: [grande] }]);
    assert.equal(adicionarAoCarrinho(carrinho, farmacia, remedio).tipo, "outra-empresa", "um carrinho por empresa");
  });
});

describe("a conta só é pedida na etapa certa", () => {
  const CONVERSA = readFileSync(new URL("../../conversas/components/conversa-tecnica.tsx", import.meta.url), "utf8");

  it("adicionar não pede conta; endereço e confirmação pedem, antes de qualquer chamada", () => {
    assert.ok(CONVERSA.includes("{...(podeComprar ? { aoAdicionarAoCarrinho: adicionarProduto } : {})}"));
    assert.ok(CONVERSA.includes("pedirContaNoPedido(TEXTO_CONTA_PARA_ENDERECO)"));
    const confirmar = CONVERSA.slice(CONVERSA.indexOf("async function confirmarPedido"));
    assert.ok(confirmar.indexOf("TEXTO_CONTA_PARA_CONFIRMAR") < confirmar.indexOf("criarPedido("));
    assert.match(TEXTO_CONTA_PARA_ENDERECO, /endereço/);
    assert.match(TEXTO_CONTA_PARA_CONFIRMAR, /finalizar/);
  });

  it("com conta, o checkout é o de sempre (o pedido de conta só existe para o visitante)", () => {
    assert.ok(CONVERSA.includes("const visitanteNoPedido = aoExigirConta !== undefined;"));
    assert.ok(CONVERSA.includes("if (visitanteNoPedido) {"));
  });
});

describe("ao entrar: o carrinho vai para a identidade pessoal da conta", () => {
  const ler = (carrinhos: Record<string, Carrinho | null>) => (id: string) => carrinhos[id] ?? null;
  const doVisitante = montar(add(pastelaria, pastel, 2));

  it("conta nova (mesma identidade): fica onde está, só é conferido", () => {
    assert.deepEqual(planejarTransferencia(VISITANTE, VISITANTE, ler({ [VISITANTE]: doVisitante })), { tipo: "conferir", identidadeId: VISITANTE, descartarDoVisitante: null });
  });

  it("conta existente sem carrinho: move para a pessoal", () => {
    assert.deepEqual(planejarTransferencia(VISITANTE, PESSOAL, ler({ [VISITANTE]: doVisitante })), { tipo: "mover", de: VISITANTE, para: PESSOAL, carrinho: doVisitante });
  });

  it("a conta já tinha carrinho: pergunta (nunca sobrescreve em silêncio); igual = não duplica", () => {
    const daConta = montar(add(farmacia, remedio));
    assert.equal(planejarTransferencia(VISITANTE, PESSOAL, ler({ [VISITANTE]: doVisitante, [PESSOAL]: daConta })).tipo, "perguntar");
    assert.deepEqual(planejarTransferencia(VISITANTE, PESSOAL, ler({ [VISITANTE]: doVisitante, [PESSOAL]: montar(add(pastelaria, pastel, 2)) })), { tipo: "conferir", identidadeId: PESSOAL, descartarDoVisitante: VISITANTE });
  });

  it("sem carrinho de visitante, nada é levado; cada identidade continua com o seu", () => {
    assert.deepEqual(planejarTransferencia(VISITANTE, PESSOAL, ler({ [PESSOAL]: doVisitante })), { tipo: "nada" });
    guardarCarrinho(PESSOAL, doVisitante);
    assert.equal(carrinhoAtual(OUTRA_CONTA), null, "outra conta no mesmo navegador não herda");
    guardarCarrinho(PESSOAL, null);
  });

  it("isolamento: só na transição visitante → conta, só para a pessoal, e o do visitante some depois de gravado", () => {
    const COMPONENTE = readFileSync(new URL("../components/transferencia-carrinho-visitante.tsx", import.meta.url), "utf8");
    assert.ok(COMPONENTE.includes("if (ehVisitante || visitanteId === null || pessoalId === null) return;"));
    assert.ok(COMPONENTE.includes("setVisitanteId(null);"), "uma vez só por transição");
    assert.ok(COMPONENTE.includes("conta.identidadePessoal?.id"), "destino: a pessoal da conta, não a identidade atuante");
    const mover = COMPONENTE.slice(COMPONENTE.indexOf("async function moverEConferir"));
    assert.ok(mover.indexOf("guardarCarrinho(para, carrinho)") < mover.indexOf("guardarCarrinho(de, null)"), "apaga só depois de gravar");
    const APP = readFileSync(new URL("../../../components/navegacao/app-jaa.tsx", import.meta.url), "utf8");
    assert.ok(APP.includes("<TransferenciaCarrinhoVisitante conta={conta} />"));
    assert.ok(APP.includes("guardarCarrinho(identidadePessoalId, null);"), "sair da sessão de visitante leva o carrinho dela");
  });
});

describe("conferência com o catálogo de agora", () => {
  const carrinho = montar(add(pastelaria, pastel, 2), add(pastelaria, caldo), add(pastelaria, prato, 1, [grande]));

  it("preço novo é aplicado e avisado; indisponível sai e é avisado", () => {
    const revisao = revalidarCarrinho(carrinho, { produtos: [{ ...pastel, precoCentavos: 1400 }, prato], grupos: new Map([[prato.id, [tamanho]]]) });
    assert.deepEqual(revisao.removidos, ["Caldo de cana"]);
    assert.deepEqual(revisao.precoAlterado, ["Pastel"]);
    assert.equal(revisao.carrinho?.itens.find((item) => item.produtoId === pastel.id)?.quantidade, 2, "quantidade não muda");
    assert.equal(totalCentavos(revisao.carrinho), 2 * 1400 + 3000);
    assert.match(textoDaRevisao(revisao) ?? "", /Indisponível agora: Caldo de cana\. Preço atualizado: Pastel\. Revise/);
  });

  it("complemento com acréscimo novo muda o preço; montagem que deixou de existir sai", () => {
    const maisCaro = { ...tamanho, opcoes: tamanho.opcoes.map((opcao) => (opcao.id === grande ? { ...opcao, precoAdicionalCentavos: 700 } : opcao)) };
    assert.deepEqual(revalidarCarrinho(carrinho, { produtos: [pastel, caldo, prato], grupos: new Map([[prato.id, [maisCaro]]]) }).precoAlterado, ["Monte seu prato"]);
    const semGrande = { ...tamanho, opcoes: tamanho.opcoes.filter((opcao) => opcao.id !== grande) };
    assert.deepEqual(revalidarCarrinho(carrinho, { produtos: [pastel, caldo, prato], grupos: new Map([[prato.id, [semGrande]]]) }).removidos, ["Monte seu prato"]);
  });

  it("nada mudou: nenhum aviso; montagem que não deu para ler fica para o servidor conferir", () => {
    const igual = revalidarCarrinho(carrinho, { produtos: [pastel, caldo, prato], grupos: new Map() });
    assert.equal(textoDaRevisao(igual), null);
    assert.equal(igual.carrinho?.itens.length, 3);
    assert.equal(revalidarCarrinho(montar(add(pastelaria, caldo)), { produtos: [], grupos: new Map() }).carrinho, null, "tudo indisponível: carrinho vazio");
  });
});
