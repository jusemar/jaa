import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { users } from "../autenticacao/better-auth.js";

/**
 * SOM DOS AVISOS NO CELULAR, por CONTA (o dispositivo também é da conta, nunca da identidade).
 *
 * Sem linha = os padrões (som ligado): contas e aparelhos que já existiam não precisam de nada. No envio,
 * o servidor escolhe o canal Android com som ou o sem som de cada categoria (ver `CANAIS_PUSH`); o que a
 * pessoa ajustar no próprio Android continua valendo por cima.
 */
export const preferenciasPush = pgTable("preferencias_push", {
  usuarioId: text()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  somMensagens: boolean().notNull().default(true),
  somAgendamentos: boolean().notNull().default(true),
  atualizadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
