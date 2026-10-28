import * as z from "zod";

/*
 * PALAVRAS-CHAVE do Perfil Profissional ("Palavras pelas quais podem me encontrar"): termos LIVRES do
 * profissional para o que o catálogo do Jaa não prevê ("chuveiro", "ventilador de teto"). Valem só
 * para o perfil dele; não viram especialidade nem entram no catálogo global.
 *
 * Comparação igual à do dicionário de termos: sem diferenciar maiúsculas, acentos, espaços nem
 * pontuação ("Curto-circuito" = "curto circuito"). O banco também guarda e compara assim (unaccent),
 * e é a autoridade final contra repetição.
 */

export const LIMITES_PALAVRAS_CHAVE = {
  maximoPorPerfil: 10,
  // Mantidos em sincronia com o CHECK `palavras_chave_perfil_termo_valido`.
  tamanhoMinimo: 2,
  tamanhoMaximo: 40,
} as const;

/** Chave de comparação: sem acento, minúscula, só letras e números. Duas palavras com a mesma chave são a mesma. */
export function chavePalavraChave(termo: string): string {
  return termo
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export const palavraChaveSchema = z
  .string()
  .transform((valor) => valor.normalize("NFC").replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .refine((valor) => [...valor].length >= LIMITES_PALAVRAS_CHAVE.tamanhoMinimo, `Use ao menos ${LIMITES_PALAVRAS_CHAVE.tamanhoMinimo} letras.`)
      .refine((valor) => [...valor].length <= LIMITES_PALAVRAS_CHAVE.tamanhoMaximo, `Cada palavra pode ter no máximo ${LIMITES_PALAVRAS_CHAVE.tamanhoMaximo} caracteres.`)
      .refine((valor) => !/[\p{Cc}]/u.test(valor), "A palavra contém caracteres inválidos.")
      .refine((valor) => chavePalavraChave(valor).length >= LIMITES_PALAVRAS_CHAVE.tamanhoMinimo, "Use letras ou números."),
  );

// A lista INTEIRA (substitui a anterior). Vazia = nenhuma palavra-chave.
export const palavrasChaveEntradaSchema = z.object({
  palavras: z
    .array(palavraChaveSchema)
    .max(LIMITES_PALAVRAS_CHAVE.maximoPorPerfil, `No máximo ${LIMITES_PALAVRAS_CHAVE.maximoPorPerfil} palavras.`)
    .refine((palavras) => new Set(palavras.map(chavePalavraChave)).size === palavras.length, "Há palavras repetidas."),
});

export type PalavrasChaveEntrada = z.input<typeof palavrasChaveEntradaSchema>;
