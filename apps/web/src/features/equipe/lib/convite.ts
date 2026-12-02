import type { IdentidadeVisivel, RespostaBusca, VinculoProfissional } from "@jaa/contratos";

/*
 * CONVITE DE PROFISSIONAL — regras de TELA da busca com sugestões (cópia no Mobile). Quem decide continua sendo
 * o servidor: a pesquisa é a de sempre (`/busca`, com bloqueios e privacidade aplicados lá) e o convite confere
 * pessoa, @usuario e vínculo em aberto de novo.
 */
export const TERMO_MINIMO_CONVITE = 2;
export const MAXIMO_SUGESTOES_CONVITE = 8;

/** Só PESSOAS atendem pela empresa (empresa nunca é profissional), sem repetir, contatos primeiro. */
export function candidatosAoConvite(resposta: RespostaBusca, euIdentidadeId: string | null = null): IdentidadeVisivel[] {
  const vistos = new Set<string>();
  const candidatos: IdentidadeVisivel[] = [];
  for (const resultado of [...resposta.contatos, ...resposta.externos]) {
    const identidade = resultado.identidade;
    if (identidade.tipo !== "pessoal" || identidade.identidadeId === euIdentidadeId || vistos.has(identidade.identidadeId)) continue;
    vistos.add(identidade.identidadeId);
    candidatos.push(identidade);
    if (candidatos.length >= MAXIMO_SUGESTOES_CONVITE) break;
  }
  return candidatos;
}

export type SituacaoNaEquipe = { tipo: "livre" } | { tipo: "ativo" | "em_negociacao"; vinculoId: string };

/** Já há vínculo EM ABERTO com esta pessoa? Então não se convida de novo: abre-se o que existe. */
export function situacaoNaEquipe(vinculos: readonly VinculoProfissional[] | null, identidadeId: string): SituacaoNaEquipe {
  const aberto = (vinculos ?? []).find((vinculo) => vinculo.profissional.identidadeId === identidadeId && (vinculo.status === "ativo" || vinculo.status === "em_negociacao"));
  return aberto ? { tipo: aberto.status as "ativo" | "em_negociacao", vinculoId: aberto.id } : { tipo: "livre" };
}

export const ROTULO_SITUACAO_NA_EQUIPE: Record<"ativo" | "em_negociacao", string> = { ativo: "Já está na equipe", em_negociacao: "Convite em andamento" };
