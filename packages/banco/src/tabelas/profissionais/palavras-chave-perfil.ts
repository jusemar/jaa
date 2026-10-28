import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { perfisProfissionais } from "./perfis-profissionais.js";

/**
 * PALAVRAS-CHAVE do Perfil Profissional: termos LIVRES pelos quais o próprio profissional quer ser
 * encontrado ("chuveiro", "ventilador de teto", "padrão Cemig") — o que o catálogo do Jaa não prevê.
 *
 * Não são especialidade nem termo do dicionário (`termos_busca_servico`): valem só para ESTE perfil e
 * nunca entram no catálogo global. O limite (10 por perfil) é regra do servidor.
 *
 * Mesmas formas de comparação do dicionário: `termo_normalizado` (sem acento, minúsculo, espaços
 * únicos, com GIN de trigramas para a busca futura) e `termo_compacto` (sem espaço nem pontuação). É
 * pelo compacto que se impede repetição: "Curto-circuito" e "curto circuito" são a mesma palavra.
 */
export const palavrasChavePerfil = pgTable(
  "palavras_chave_perfil",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    perfilId: uuid()
      .notNull()
      .references(() => perfisProfissionais.id, { onDelete: "cascade" }),
    // Como o profissional escreveu (espaços já normalizados): é o que ele vê na tela.
    termo: text().notNull(),
    termoNormalizado: text()
      .notNull()
      .generatedAlwaysAs(sql`jaa_normalizar(termo)`),
    termoCompacto: text()
      .notNull()
      .generatedAlwaysAs(sql`regexp_replace(jaa_normalizar(termo), '[^a-z0-9]', '', 'g')`),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    uniqueIndex("palavras_chave_perfil_unica").on(tabela.perfilId, tabela.termoCompacto),
    index("palavras_chave_perfil_trgm").using("gin", tabela.termoNormalizado.op("gin_trgm_ops")),
    index("palavras_chave_perfil_compacto_idx").on(tabela.termoCompacto),
    check(
      "palavras_chave_perfil_termo_valido",
      sql`char_length(${tabela.termo}) between 2 and 40 and ${tabela.termo} = btrim(${tabela.termo}) and ${tabela.termo} !~ '\\s{2,}'`,
    ),
    // Precisa sobrar letra ou número: "!!!" não é palavra-chave.
    check("palavras_chave_perfil_compacto_valido", sql`char_length(${tabela.termoCompacto}) >= 2`),
  ],
);
