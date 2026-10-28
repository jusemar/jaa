import { pgEnum, pgTable, primaryKey, timestamp, uuid } from "drizzle-orm/pg-core";
import { empresas } from "./empresas.js";
import { capacidadeEmpresa } from "./tipos-empresa.js";

// padrao = veio do tipo (ou do backfill da 0070); manual = o proprietário ativou depois.
export const origemCapacidadeEmpresa = pgEnum("origem_capacidade_empresa", ["padrao", "manual"]);

/**
 * CAPACIDADES EFETIVAS da empresa: o que ela pode usar (Produtos, Pedidos, Logística, Agenda…). A linha
 * existe = a capacidade está ligada; desligar apaga a linha (os DADOS do recurso — produtos, pedidos,
 * agenda — nunca são apagados por isso). A coerência das dependências (pedidos exige catálogo…) é
 * conferida no COMMIT por um trigger de constraint diferido que existe só na migration 0070.
 * Quem pergunta é `autorizarEmpresa` (servidor); a interface só usa para navegação.
 */
export const capacidadesEmpresa = pgTable(
  "capacidades_empresa",
  {
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id, { onDelete: "cascade" }),
    capacidade: capacidadeEmpresa().notNull(),
    origem: origemCapacidadeEmpresa().notNull(),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [primaryKey({ name: "capacidades_empresa_pk", columns: [tabela.empresaId, tabela.capacidade] })],
);
