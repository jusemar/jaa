import type { IdentidadeOperavelRecebida } from "@jaa/contratos";

/*
 * O "Agindo como" NO CABEÇALHO do app: só o avatar (mais um selo curto de contexto). O NOME não aparece
 * ali — ele tem tamanho imprevisível e fazia a barra crescer; quem precisa dele é a lista do seletor e o
 * leitor de tela. Regra pura (sem React Native), testada para o nome não voltar ao cabeçalho.
 */
type Ativa = Pick<IdentidadeOperavelRecebida, "nomeExibicao"> & ({ tipo: "pessoal" } | { tipo: "empresarial"; oficial?: string | null | undefined });

export interface ApresentacaoGatilho {
  // Lido pelo leitor de tela (nunca desenhado).
  rotuloAcessivel: string;
  // Selo VISÍVEL: texto fixo e curto, independente do nome. null = pessoa (o padrão do app).
  selo: "Empresa" | "Suporte" | null;
}

export function apresentacaoDoGatilho(ativa: Ativa | null): ApresentacaoGatilho {
  if (!ativa) return { rotuloAcessivel: "Trocar identidade", selo: null };
  const selo = ativa.tipo === "pessoal" ? null : ativa.oficial ? "Suporte" : "Empresa";
  return { rotuloAcessivel: `Agindo como ${ativa.nomeExibicao}${selo ? ` (${selo.toLowerCase()})` : ""}. Trocar identidade`, selo };
}

/** Lembrete de isolamento agindo como empresa — mostrado DENTRO do seletor, onde o nome cabe. */
export function avisoDeContexto(ativa: Ativa | null): string | null {
  if (ativa?.tipo !== "empresarial") return null;
  return `Você responde como ${ativa.nomeExibicao}. Suas conversas pessoais não aparecem aqui.`;
}
