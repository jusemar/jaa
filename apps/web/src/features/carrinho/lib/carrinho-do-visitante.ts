import type { GrupoOpcoesPublico, ProdutoPublico } from "@jaa/contratos";
import type { Carrinho, ItemCarrinho } from "./carrinho";

/*
 * CARRINHO DO VISITANTE (só Web). O visitante monta o carrinho como qualquer pessoa — ele é estado do
 * navegador, guardado pela identidade da sessão de visitante, e nunca vira pedido sem conta: `POST /pedidos`
 * e `/enderecos` recusam (CONTA_NECESSARIA). A conta é pedida ao escolher o endereço ou ao confirmar.
 *
 * Ao CRIAR A CONTA ou ENTRAR, o servidor leva o visitante para a identidade PESSOAL da conta
 * (`vincular-visitante`): conta nova = a mesma identidade (o carrinho já está no lugar); conta existente =
 * outra identidade, e o carrinho é levado para ela aqui. Só nessa transição, só para a pessoal da conta
 * que acabou de entrar, e nunca por cima de um carrinho que a conta já tinha sem perguntar.
 */

export const TEXTO_CONTA_PARA_ENDERECO = "Para informar o endereço de entrega, entre ou crie sua conta. Seu carrinho continua com você.";
export const TEXTO_CONTA_PARA_CONFIRMAR = "Para finalizar o pedido, entre ou crie sua conta. Seu carrinho continua com você.";

export type PlanoTransferencia =
  // O visitante não tinha carrinho: nada a levar.
  | { tipo: "nada" }
  // Conta NOVA (mesma identidade) ou carrinhos iguais: o carrinho já está no lugar, só é conferido.
  | { tipo: "conferir"; identidadeId: string; descartarDoVisitante: string | null }
  // Conta existente SEM carrinho: o do visitante vai para a pessoal.
  | { tipo: "mover"; de: string; para: string; carrinho: Carrinho }
  // A conta já tinha carrinho: a pessoa escolhe qual fica (nunca sobrescrever em silêncio).
  | { tipo: "perguntar"; de: string; para: string; doVisitante: Carrinho; daConta: Carrinho };

const temItens = (carrinho: Carrinho | null): carrinho is Carrinho => carrinho !== null && carrinho.itens.length > 0;

// Mesma empresa e as mesmas linhas nas mesmas quantidades: levar seria duplicar.
function mesmoCarrinho(a: Carrinho, b: Carrinho): boolean {
  if (a.empresa.identidadeId !== b.empresa.identidadeId || a.itens.length !== b.itens.length) return false;
  const quantidades = new Map(b.itens.map((item) => [item.linhaId, item.quantidade]));
  return a.itens.every((item) => quantidades.get(item.linhaId) === item.quantidade);
}

export function planejarTransferencia(visitanteId: string, pessoalId: string, ler: (identidadeId: string) => Carrinho | null): PlanoTransferencia {
  const doVisitante = ler(visitanteId);
  if (!temItens(doVisitante)) return { tipo: "nada" };
  if (visitanteId === pessoalId) return { tipo: "conferir", identidadeId: pessoalId, descartarDoVisitante: null };
  const daConta = ler(pessoalId);
  if (!temItens(daConta)) return { tipo: "mover", de: visitanteId, para: pessoalId, carrinho: doVisitante };
  if (mesmoCarrinho(doVisitante, daConta)) return { tipo: "conferir", identidadeId: pessoalId, descartarDoVisitante: visitanteId };
  return { tipo: "perguntar", de: visitanteId, para: pessoalId, doVisitante, daConta };
}

export interface CatalogoParaConferir {
  // Os produtos DISPONÍVEIS agora (o catálogo público só traz esses).
  produtos: readonly Pick<ProdutoPublico, "id" | "precoCentavos" | "personalizavel">[];
  // Grupos ATUAIS de cada produto com montagem; ausente = não deu para ler (fica para o servidor conferir).
  grupos: ReadonlyMap<string, readonly GrupoOpcoesPublico[]>;
}

export interface RevisaoDoCarrinho {
  carrinho: Carrinho | null;
  // Saíram do carrinho: indisponíveis ou com a montagem que deixou de existir.
  removidos: string[];
  // Ficaram, com o preço de agora.
  precoAlterado: string[];
}

function montagemValida(item: ItemCarrinho, grupos: readonly GrupoOpcoesPublico[]): boolean {
  const escolhidas = new Set(item.escolhas.map((escolha) => escolha.opcaoId));
  const existentes = new Set(grupos.flatMap((grupo) => grupo.opcoes.map((opcao) => opcao.id)));
  if ([...escolhidas].some((id) => !existentes.has(id))) return false;
  return grupos.every((grupo) => {
    const quantas = grupo.opcoes.filter((opcao) => escolhidas.has(opcao.id)).length;
    return quantas >= grupo.minimoEscolhas && quantas <= grupo.maximoEscolhas;
  });
}

/**
 * Confere o carrinho com o catálogo de AGORA: produto que não está mais disponível ou montagem que não
 * existe mais sai (e é contado); preço e acréscimos passam a ser os atuais. Linha, quantidade e observação
 * não mudam. Continua sendo só exibição: a confirmação no servidor recalcula tudo de novo.
 */
export function revalidarCarrinho(carrinho: Carrinho, catalogo: CatalogoParaConferir): RevisaoDoCarrinho {
  const produtos = new Map(catalogo.produtos.map((produto) => [produto.id, produto]));
  const removidos: string[] = [];
  const precoAlterado: string[] = [];
  const itens: ItemCarrinho[] = [];
  for (const item of carrinho.itens) {
    const produto = produtos.get(item.produtoId);
    if (!produto) {
      removidos.push(item.nome);
      continue;
    }
    const comMontagem = produto.personalizavel || item.escolhas.length > 0;
    const grupos = comMontagem ? catalogo.grupos.get(item.produtoId) : [];
    if (grupos === undefined) {
      itens.push(item);
      continue;
    }
    if (!montagemValida(item, grupos)) {
      removidos.push(item.nome);
      continue;
    }
    const opcoes = new Map(grupos.flatMap((grupo) => grupo.opcoes.map((opcao) => [opcao.id, opcao] as const)));
    const escolhas = item.escolhas.map((escolha) => ({ ...escolha, precoAdicionalCentavos: opcoes.get(escolha.opcaoId)?.precoAdicionalCentavos ?? escolha.precoAdicionalCentavos }));
    const precoUnitarioCentavos = produto.precoCentavos + escolhas.reduce((soma, escolha) => soma + escolha.precoAdicionalCentavos, 0);
    if (precoUnitarioCentavos !== item.precoUnitarioCentavos) precoAlterado.push(item.nome);
    itens.push({ ...item, precoUnitarioCentavos, escolhas });
  }
  return { carrinho: itens.length > 0 ? { ...carrinho, itens } : null, removidos, precoAlterado };
}

/** Texto do aviso depois de conferir (null = nada mudou). */
export function textoDaRevisao(revisao: Pick<RevisaoDoCarrinho, "removidos" | "precoAlterado">): string | null {
  const partes: string[] = [];
  if (revisao.removidos.length > 0) partes.push(`Indisponível agora: ${revisao.removidos.join(", ")}.`);
  if (revisao.precoAlterado.length > 0) partes.push(`Preço atualizado: ${revisao.precoAlterado.join(", ")}.`);
  return partes.length > 0 ? `${partes.join(" ")} Revise seu carrinho antes de confirmar.` : null;
}
