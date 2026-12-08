import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "../autenticacao/better-auth.js";
import { empresas } from "../empresas/empresas.js";
import { pedidos } from "../pedidos/pedidos.js";

// Mantido em sincronia com TIPOS_CHAVE_PIX em @jaa/contratos (pix/recebimento-pix.ts).
export const tipoChavePix = pgEnum("tipo_chave_pix", ["cpf", "cnpj", "telefone", "email", "aleatoria"]);

/**
 * RECEBIMENTO PIX DA EMPRESA (0083): a chave Pix PRÓPRIA da empresa, para o Pix Estático (BR Code). O
 * dinheiro cai direto na conta dela; o Jaaa não intermedeia, não cobra taxa e não confirma pagamento.
 * Uma linha por empresa. Chave, nome e cidade já gravados no formato do BR Code (normalizados pelo
 * servidor). Formato válido NÃO quer dizer chave existente nem da empresa: isso só o DICT sabe.
 */
export const recebimentosPixEmpresa = pgTable(
  "recebimentos_pix_empresa",
  {
    empresaId: uuid()
      .primaryKey()
      .references(() => empresas.id, { onDelete: "cascade" }),
    tipoChave: tipoChavePix().notNull(),
    chave: text().notNull(),
    nomeRecebedor: text().notNull(),
    cidade: text().notNull(),
    // Auditoria interna de quem cadastrou/alterou por último (nunca vai ao cliente).
    atualizadoPorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    // Limites do BR Code (manual do Pix 2.6.1 e EMV): chave até 77, nome até 25, cidade até 15, ASCII.
    check("recebimentos_pix_chave_valida", sql`char_length(${tabela.chave}) between 1 and 77 and ${tabela.chave} ~ '^[\\x21-\\x7e]+$'`),
    check("recebimentos_pix_nome_valido", sql`char_length(${tabela.nomeRecebedor}) between 2 and 25 and ${tabela.nomeRecebedor} ~ '^[\\x20-\\x7e]+$'`),
    check("recebimentos_pix_cidade_valida", sql`char_length(${tabela.cidade}) between 2 and 15 and ${tabela.cidade} ~ '^[\\x20-\\x7e]+$'`),
  ],
);

export const acaoRecebimentoPix = pgEnum("acao_recebimento_pix", ["cadastrada", "alterada", "removida"]);

/**
 * HISTÓRICO DAS ALTERAÇÕES DA CHAVE PIX (0085): trocar a chave é trocar para onde vai o dinheiro dos
 * clientes, então toda gravação e remoção deixa rastro — quem, quando, o tipo e só o FINAL da chave
 * (nunca a chave inteira). Só acrescenta linhas; nenhuma rota lê ou apaga daqui.
 */
export const alteracoesRecebimentoPix = pgTable(
  "alteracoes_recebimento_pix",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id, { onDelete: "cascade" }),
    usuarioId: text().references(() => users.id, { onDelete: "set null" }),
    acao: acaoRecebimentoPix().notNull(),
    tipoChave: tipoChavePix().notNull(),
    finalChave: text().notNull(),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    index("alteracoes_recebimento_pix_empresa_idx").on(tabela.empresaId, tabela.criadoEm),
    check("alteracoes_recebimento_pix_final_curto", sql`char_length(${tabela.finalChave}) between 1 and 4`),
  ],
);

/**
 * COBRANÇA PIX de um pedido: o BR Code (Pix Copia e Cola) CONGELADO na primeira vez que o pedido é
 * cobrado. Trocar a chave depois não muda o que o cliente já recebeu: a instrução de pagamento de um
 * pedido emitido é fato. Valor exato do pedido e TxId próprio (único na empresa) — o TxId ajuda a
 * conciliar quando o banco o mostra, o que nem todos fazem.
 */
export const cobrancasPix = pgTable(
  "cobrancas_pix",
  {
    pedidoId: uuid().primaryKey(),
    empresaId: uuid().notNull(),
    txid: text().notNull(),
    valorCentavos: integer().notNull(),
    copiaECola: text().notNull(),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    foreignKey({ name: "cobrancas_pix_pedido_fk", columns: [tabela.pedidoId, tabela.empresaId], foreignColumns: [pedidos.id, pedidos.empresaId] }).onDelete("cascade"),
    uniqueIndex("cobrancas_pix_txid_por_empresa_unico").on(tabela.empresaId, tabela.txid),
    // TxId do Pix estático: 1..25 caracteres [A-Za-z0-9] (manual 2.6.2).
    check("cobrancas_pix_txid_valido", sql`${tabela.txid} ~ '^[A-Za-z0-9]{1,25}$'`),
    check("cobrancas_pix_valor_valido", sql`${tabela.valorCentavos} between 1 and 999999999`),
  ],
);
