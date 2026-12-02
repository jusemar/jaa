import { sql } from "drizzle-orm";
import { boolean, check, index, pgEnum, pgTable, primaryKey, smallint, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

// Mantidos em sincronia com SEGMENTOS_EMPRESA e CAPACIDADES_EMPRESA em @jaa/contratos.
export const segmentoEmpresa = pgEnum("segmento_empresa", ["alimentacao", "comercio", "servicos"]);
export const capacidadeEmpresa = pgEnum("capacidade_empresa", ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega", "retirada", "compra_rapida", "agenda", "equipe"]);

/**
 * TIPO DE EMPRESA (Pizzaria, Salão de beleza…): DADO de produto semeado pela migration 0070, com ids
 * ESTÁVEIS (`ID_TIPO_EMPRESA` em @jaa/contratos). Só sugere capacidades na criação; o que a empresa usa
 * fica em `capacidades_empresa`. "Outro" de cada segmento tem `exige_descricao` (a atividade é descrita
 * na empresa, em `tipo_descricao`, e nunca vira tipo global sozinha). Desativar um tipo tira-o da
 * escolha sem mexer nas empresas que já o têm.
 */
export const tiposEmpresa = pgTable(
  "tipos_empresa",
  {
    id: uuid().primaryKey(),
    segmento: segmentoEmpresa().notNull(),
    codigo: text().notNull(),
    nome: text().notNull(),
    descricao: text(),
    exigeDescricao: boolean().notNull().default(false),
    ativo: boolean().notNull().default(true),
    ordem: smallint().notNull(),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    uniqueIndex("tipos_empresa_codigo_unico").on(tabela.codigo),
    check("tipos_empresa_codigo_formato", sql`${tabela.codigo} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check("tipos_empresa_nome_valido", sql`char_length(btrim(${tabela.nome})) between 1 and 60`),
  ],
);

// Capacidades PADRÃO do tipo (sugestão na criação; nunca a lista efetiva de uma empresa).
export const tiposEmpresaCapacidades = pgTable(
  "tipos_empresa_capacidades",
  {
    tipoEmpresaId: uuid()
      .notNull()
      .references(() => tiposEmpresa.id, { onDelete: "cascade" }),
    capacidade: capacidadeEmpresa().notNull(),
  },
  (tabela) => [primaryKey({ name: "tipos_empresa_capacidades_pk", columns: [tabela.tipoEmpresaId, tabela.capacidade] })],
);

// Sinônimos pesquisáveis do tipo ("marmitex" → Marmitaria), como `termos_busca_servico`.
export const termosBuscaTipoEmpresa = pgTable(
  "termos_busca_tipo_empresa",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    tipoEmpresaId: uuid()
      .notNull()
      .references(() => tiposEmpresa.id, { onDelete: "cascade" }),
    termo: text().notNull(),
    termoNormalizado: text()
      .notNull()
      .generatedAlwaysAs(sql`jaa_normalizar(termo)`),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    uniqueIndex("termos_busca_tipo_empresa_unico").on(tabela.tipoEmpresaId, tabela.termoNormalizado),
    index("termos_busca_tipo_empresa_trgm").using("gin", tabela.termoNormalizado.op("gin_trgm_ops")),
    check("termos_busca_tipo_empresa_termo_valido", sql`char_length(btrim(${tabela.termo})) between 1 and 80`),
  ],
);
