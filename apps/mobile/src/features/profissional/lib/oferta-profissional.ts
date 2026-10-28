import {
  LIMITES_PALAVRAS_CHAVE,
  chavePalavraChave,
  criarServicoOferecidoEntradaSchema,
  duracaoParaCampo,
  formatarDuracaoMinutos,
  limitesDaDuracao,
  minutosDaDuracao,
  palavraChaveSchema,
  type ServicoOferecido,
  type UnidadeDuracao,
} from "@jaa/contratos";
import { centavosParaCampo, formatarPrecoCentavos, interpretarPrecoDigitado } from "@/features/produtos/lib/precos";

/*
 * O QUE O PROFISSIONAL OFERECE — regras de TELA, puras e testáveis: o formulário de um serviço
 * oferecido (texto digitado → entrada do contrato) e a lista de palavras-chave. A API valida tudo de
 * novo; aqui só se evita mandar o que já se sabe estar errado. As MESMAS da Web
 * (`apps/web/.../oferta-profissional.ts`): os apps não importam código um do outro, então o arquivo é
 * copiado; mudou lá, muda aqui.
 */

/* ---------- Serviços oferecidos ---------- */

// O que está nos campos (texto, como a pessoa digita): "40,00", e a duração como QUANTIDADE + UNIDADE ("6" horas).
export interface RascunhoServico {
  nome: string;
  preco: string;
  duracao: string;
  unidadeDuracao: UnidadeDuracao;
  descricao: string;
}

export const RASCUNHO_SERVICO_VAZIO: RascunhoServico = { nome: "", preco: "", duracao: "", unidadeDuracao: "minutos", descricao: "" };

// Serviço salvo → campos. 360 min aparece como "6" horas; 90 min como "90" minutos (`duracaoParaCampo`).
export function rascunhoDoServico(servico: ServicoOferecido): RascunhoServico {
  const duracao = duracaoParaCampo(servico.duracaoMinutos);
  return { nome: servico.nome, preco: centavosParaCampo(servico.precoCentavos), duracao: String(duracao.quantidade), unidadeDuracao: duracao.unidade, descricao: servico.descricao ?? "" };
}

/** Minutos que os campos de duração representam; null quando não é um número inteiro dentro dos limites. */
export function minutosDoRascunho(rascunho: Pick<RascunhoServico, "duracao" | "unidadeDuracao">): number | null {
  const texto = rascunho.duracao.trim();
  if (!/^\d{1,4}$/.test(texto)) return null;
  const { minimo, maximo } = limitesDaDuracao(rascunho.unidadeDuracao);
  const quantidade = Number(texto);
  return quantidade >= minimo && quantidade <= maximo ? minutosDaDuracao(quantidade, rascunho.unidadeDuracao) : null;
}

/** Confirmação abaixo do campo quando os minutos passam de uma hora: "90" minutos → "1 h 30 min". */
export function resumoDuracaoDigitada(rascunho: Pick<RascunhoServico, "duracao" | "unidadeDuracao">): string | null {
  const minutos = minutosDoRascunho(rascunho);
  return minutos !== null && rascunho.unidadeDuracao === "minutos" && minutos >= 60 ? `= ${formatarDuracaoMinutos(minutos)}` : null;
}

const MENSAGEM_DURACAO: Record<UnidadeDuracao, string> = (() => {
  const minutos = limitesDaDuracao("minutos");
  const horas = limitesDaDuracao("horas");
  return {
    minutos: `Informe de ${minutos.minimo} a ${minutos.maximo} minutos.`,
    horas: `Informe de ${horas.minimo} a ${horas.maximo} horas, em número inteiro. Para 1 h 30, use 90 minutos.`,
  };
})();

/** Preço ao sair do campo: o que já se entende vira a escrita padrão ("40" → "40,00"); o resto fica como está. */
export function precoArrumado(texto: string): string {
  const centavos = interpretarPrecoDigitado(texto);
  return centavos === null ? texto : centavosParaCampo(centavos);
}

export type ErrosRascunhoServico = Partial<Record<keyof RascunhoServico, string>>;

export type ResultadoRascunhoServico =
  | { ok: true; entrada: { nome: string; descricao: string | null; precoCentavos: number; duracaoMinutos: number } }
  | { ok: false; erros: ErrosRascunhoServico };

/** Campos → entrada do contrato, com a mensagem de cada campo errado (ao lado dele, não num aviso solto). */
export function interpretarRascunhoServico(rascunho: RascunhoServico): ResultadoRascunhoServico {
  const erros: ErrosRascunhoServico = {};
  const precoCentavos = interpretarPrecoDigitado(rascunho.preco);
  if (precoCentavos === null) erros.preco = "Informe o preço, por exemplo 40,00.";
  const duracaoMinutos = minutosDoRascunho(rascunho);
  if (duracaoMinutos === null) erros.duracao = MENSAGEM_DURACAO[rascunho.unidadeDuracao];
  const lido = criarServicoOferecidoEntradaSchema.safeParse({ nome: rascunho.nome, descricao: rascunho.descricao, precoCentavos: precoCentavos ?? 1, duracaoMinutos: 60 });
  if (!lido.success) {
    for (const problema of lido.error.issues) {
      const campo = problema.path[0];
      if ((campo === "nome" || campo === "descricao") && !erros[campo]) erros[campo] = problema.message;
    }
  }
  if (!lido.success || precoCentavos === null || duracaoMinutos === null) return { ok: false, erros };
  return { ok: true, entrada: { nome: lido.data.nome, descricao: lido.data.descricao, precoCentavos, duracaoMinutos } };
}

/** O rascunho mudou algo em relação ao serviço salvo (ou, sem serviço, tem algo digitado)? */
export function rascunhoAlterado(rascunho: RascunhoServico, servico: ServicoOferecido | null): boolean {
  const base = servico ? rascunhoDoServico(servico) : RASCUNHO_SERVICO_VAZIO;
  const textos = (["nome", "preco", "descricao"] as const).some((campo) => rascunho[campo].trim() !== base[campo].trim());
  // Duração compara o VALOR: "60" minutos e "1" hora são a mesma duração (trocar só a unidade não é alteração).
  const minutos = minutosDoRascunho(rascunho);
  const duracao = minutos !== null && minutos === minutosDoRascunho(base) ? false : rascunho.duracao.trim() !== base.duracao.trim() || (rascunho.duracao.trim() !== "" && rascunho.unidadeDuracao !== base.unidadeDuracao);
  return textos || duracao;
}

/** "R$ 40,00 · 1 h". */
export function precoEDuracao(servico: Pick<ServicoOferecido, "precoCentavos" | "duracaoMinutos">): string {
  return `${formatarPrecoCentavos(servico.precoCentavos)} · ${formatarDuracaoMinutos(servico.duracaoMinutos)}`;
}

/** Linha curta do cartão da atividade: os serviços ATIVOS ("Corte · Barba · +2"); null = nenhum. */
export function resumoServicosOferecidos(servicos: readonly ServicoOferecido[], mostrar = 3): string | null {
  const ativos = servicos.filter((servico) => servico.ativo).map((servico) => servico.nome);
  if (ativos.length === 0) return null;
  const extras = ativos.length - mostrar;
  return [...ativos.slice(0, mostrar), ...(extras > 0 ? [`+${extras}`] : [])].join(" · ");
}

/** Ids com o item `indice` trocado de lugar com o vizinho; null quando já está na ponta. */
export function moverServico(ids: readonly string[], indice: number, passo: 1 | -1): string[] | null {
  const destino = indice + passo;
  if (indice < 0 || indice >= ids.length || destino < 0 || destino >= ids.length) return null;
  const novos = [...ids];
  [novos[indice], novos[destino]] = [novos[destino] as string, novos[indice] as string];
  return novos;
}

/* ---------- Palavras-chave ---------- */

export type ResultadoAdicionarPalavra = { ok: true; palavras: string[] } | { ok: false; erro: string };

/** Acrescenta uma palavra à lista (normalizada), recusando repetida, inválida ou acima do limite. */
export function adicionarPalavra(palavras: readonly string[], texto: string): ResultadoAdicionarPalavra {
  if (palavras.length >= LIMITES_PALAVRAS_CHAVE.maximoPorPerfil) return { ok: false, erro: `No máximo ${LIMITES_PALAVRAS_CHAVE.maximoPorPerfil} palavras.` };
  const lida = palavraChaveSchema.safeParse(texto);
  if (!lida.success) return { ok: false, erro: lida.error.issues[0]?.message ?? "Palavra inválida." };
  const chave = chavePalavraChave(lida.data);
  if (palavras.some((palavra) => chavePalavraChave(palavra) === chave)) return { ok: false, erro: `"${lida.data}" já está na lista.` };
  return { ok: true, palavras: [...palavras, lida.data] };
}
