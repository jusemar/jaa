import { sql } from "drizzle-orm";
import { index, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { agendamentos } from "../agendamentos/agendamentos.js";
import { identidades } from "../identidades/identidades.js";

// Mantido em sincronia com TIPOS_NOTIFICACAO em @jaa/contratos.
export const tipoNotificacao = pgEnum("tipo_notificacao", ["agendamento_novo", "agendamento_reagendado", "agendamento_cancelado", "agendamento_lembrete"]);

/**
 * NOTIFICAÇÕES DO JAAA: avisos do próprio Jaaa para UMA identidade (não são mensagens; ninguém as
 * "escreveu"). Persistidas para quem estava offline; o realtime só as entrega na hora.
 *
 * IDEMPOTÊNCIA: `chave` identifica a OCORRÊNCIA dentro do agendamento ("novo", "cancelado",
 * "reagendado:<evento do histórico>", "lembrete:<minutos>:<início>") e é única por destinatário — o
 * mesmo fato, processado duas vezes (retry, duas instâncias da rotina), grava uma linha só.
 * `dados` guarda o que o aviso diz no momento do fato (serviço, nomes, dia e hora locais).
 */
export const notificacoes = pgTable(
  "notificacoes",
  {
    // UUIDv7: ordem cronológica e cursor da lista.
    id: uuid().primaryKey().default(sql`uuidv7()`),
    identidadeId: uuid()
      .notNull()
      .references(() => identidades.id, { onDelete: "cascade" }),
    tipo: tipoNotificacao().notNull(),
    agendamentoId: uuid()
      .notNull()
      .references(() => agendamentos.id, { onDelete: "cascade" }),
    chave: text().notNull(),
    dados: jsonb().notNull(),
    lidaEm: timestamp({ withTimezone: true }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    uniqueIndex("notificacoes_ocorrencia_unica").on(tabela.identidadeId, tabela.agendamentoId, tabela.chave),
    // Lista da identidade, da mais nova para a mais antiga (cursor por id).
    index("notificacoes_identidade_id_idx").on(tabela.identidadeId, tabela.id),
    // Contador de não lidas.
    index("notificacoes_nao_lidas_idx").on(tabela.identidadeId).where(sql`${tabela.lidaEm} is null`),
    index("notificacoes_agendamento_idx").on(tabela.agendamentoId),
  ],
);
