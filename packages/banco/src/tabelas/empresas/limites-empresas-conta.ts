import { sql } from "drizzle-orm";
import { check, pgTable, smallint, text, timestamp } from "drizzle-orm/pg-core";
import { users } from "../autenticacao/better-auth.js";

/**
 * EXCEÇÃO ao teto de empresas CRIADAS por conta (0084). A regra do produto continua a de
 * `MAXIMO_EMPRESAS_CRIADAS_POR_CONTA` (@jaa/contratos); uma linha aqui só AMPLIA esse teto para UMA
 * conta, decidida pela operação (ex.: a conta de demonstração local que administra várias empresas).
 * Nenhuma rota escreve nesta tabela: só o script operacional local `definir-limite-empresas`.
 * Sem linha = a regra geral, então as contas existentes não mudam.
 */
export const limitesEmpresasConta = pgTable(
  "limites_empresas_conta",
  {
    usuarioId: text()
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    maximoEmpresasCriadas: smallint().notNull(),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (tabela) => [check("limites_empresas_conta_maximo_valido", sql`${tabela.maximoEmpresasCriadas} between 1 and 20`)],
);
