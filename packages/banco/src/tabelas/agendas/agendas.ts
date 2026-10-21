import { sql } from "drizzle-orm";
import { boolean, check, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { identidades } from "../identidades/identidades.js";

/**
 * AGENDA: a capacidade de receber agendamentos, de UMA identidade (pessoal ou empresarial). É a dona
 * do que a agenda usa — configuração, bloqueios, atividades com serviços, agendamentos — e o escopo da
 * ocupação (dois atendimentos da mesma agenda nunca se cruzam). NÃO é o Perfil Profissional: o perfil
 * é a vitrine/busca; uma agenda não depende de estar publicada.
 *
 * TRANSIÇÃO: cada perfil existente ganhou uma agenda com o MESMO id (0065); perfis novos ganham a
 * agenda da identidade — a que já existir ou uma nova com o id do perfil (0066 e o servidor). A
 * relação verdadeira é PELA IDENTIDADE (perfil.identidade_id = agenda.identidade_id), nunca pela
 * igualdade dos ids. As tabelas da agenda gravam `perfil_id` E `agenda_id` (obrigatório, e o trigger
 * `agenda_e_perfil_da_mesma_identidade` confere o dono). O núcleo da agenda (motor, ocupação, conflito, card, lembretes) é por `agenda_id`.
 *
 * - Uma agenda por identidade, por enquanto (`agendas_identidade_unico`). Tudo referencia a AGENDA
 *   (nunca a identidade direto), então várias agendas por identidade é só tirar este índice;
 * - `fuso_horario` (IANA): em que as horas da grade e dos bloqueios são interpretadas — o mesmo papel
 *   de `perfis_profissionais.fuso_horario`, copiado dele no backfill;
 * - `ativa`: a agenda não foi desligada. Nesta fase nada lê; quem decide se recebe agendamento continua
 *   sendo o perfil ativo + atividade com "Permitir agendamento".
 */
export const agendas = pgTable(
  "agendas",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    identidadeId: uuid()
      .notNull()
      .references(() => identidades.id, { onDelete: "cascade" }),
    // Mantido em sincronia com FUSO_HORARIO_PADRAO em @jaa/contratos.
    fusoHorario: text().notNull().default("America/Sao_Paulo"),
    ativa: boolean().notNull().default(true),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (tabela) => [
    uniqueIndex("agendas_identidade_unico").on(tabela.identidadeId),
    check("agendas_fuso_horario_valido", sql`char_length(${tabela.fusoHorario}) between 1 and 64`),
  ],
);
