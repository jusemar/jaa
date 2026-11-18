import { sql } from "drizzle-orm";
import { check, foreignKey, pgEnum, pgTable, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { identidades, tipoIdentidade } from "./identidades.js";

// Papéis OFICIAIS do Jaaa. Novos papéis (ex.: "seguranca") entram como novos valores.
export const papelIdentidadeOficial = pgEnum("papel_identidade_oficial", ["suporte"]);

/**
 * IDENTIDADE OFICIAL do Jaaa (ex.: Suporte). Por baixo é uma identidade EMPRESARIAL comum — dona
 * uma empresa técnica, operada por contas autorizadas via `membros_empresa` (hoje o proprietário;
 * no futuro, atendentes), conversando pelo mensageiro de sempre. Esta linha é o que a torna oficial:
 * sem vitrine e sem comércio (catálogo, pedidos, produtos, logística recusados no servidor), sem selo
 * de empresa. O tipo da identidade continua fechado (pessoal × empresarial).
 *
 * Só nasce por script controlado (nunca por rota): nenhuma conta transforma a própria empresa em oficial.
 */
export const identidadesOficiais = pgTable(
  "identidades_oficiais",
  {
    identidadeId: uuid().primaryKey(),
    // Só identidade EMPRESARIAL pode ser oficial (FK composta com o tipo, como no perfil profissional).
    identidadeTipo: tipoIdentidade().notNull().default("empresarial"),
    papel: papelIdentidadeOficial().notNull(),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    foreignKey({
      name: "identidades_oficiais_identidade_empresarial_fk",
      columns: [tabela.identidadeId, tabela.identidadeTipo],
      foreignColumns: [identidades.id, identidades.tipo],
    }).onDelete("restrict"),
    check("identidades_oficiais_somente_empresarial", sql`${tabela.identidadeTipo}::text = 'empresarial'`),
    // UMA identidade por papel: o Suporte do Jaaa é um só (vários operadores, a mesma identidade).
    uniqueIndex("identidades_oficiais_papel_unico").on(tabela.papel),
  ],
);
