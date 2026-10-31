import { sql } from "drizzle-orm";
import { check, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { agendas } from "../agendas/agendas.js";
import { users } from "../autenticacao/better-auth.js";
import { servicosPropostaVinculo, vinculosProfissionais } from "../equipe/vinculos-profissionais.js";
import { identidades } from "../identidades/identidades.js";
import { servicosOferecidos } from "../profissionais/servicos-oferecidos.js";
import { agendamentos, papelNoAgendamento } from "./agendamentos.js";

/*
 * OPERAÇÃO DO ATENDIMENTO (0073): o que acontece em volta do agendamento no dia. Mantidos em sincronia com
 * @jaa/contratos (`agendamentos/atendimento.ts`). Contas (`*_usuario_id`) são auditoria e nunca saem na API.
 */

export const situacaoExtraAtendimento = pgEnum("situacao_extra_atendimento", ["pendente", "autorizado", "recusado"]);
export const autorizacaoExtraAtendimento = pgEnum("autorizacao_extra_atendimento", ["jaaa", "presencial"]);

/** SERVIÇO EXTRA feito pelo MESMO profissional, no mesmo atendimento. Outro profissional = outro atendimento. */
export const servicosExtrasAtendimento = pgTable(
  "servicos_extras_atendimento",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    agendamentoId: uuid()
      .notNull()
      .references(() => agendamentos.id, { onDelete: "cascade" }),
    // SNAPSHOT, como no agendamento.
    nome: text().notNull(),
    precoCentavos: integer().notNull(),
    duracaoMinutos: integer().notNull(),
    // Pela empresa (0074): a oferta do vínculo, de onde sai a exceção de comissão. Os antigos ficam nulos.
    servicoVinculoId: uuid().references(() => servicosPropostaVinculo.id, { onDelete: "restrict" }),
    situacao: situacaoExtraAtendimento().notNull().default("pendente"),
    autorizacao: autorizacaoExtraAtendimento(),
    autorPapel: papelNoAgendamento().notNull(),
    operadorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    respondidoEm: timestamp({ withTimezone: true }),
  },
  (tabela) => [
    index("servicos_extras_atendimento_agendamento_idx").on(tabela.agendamentoId),
    check("servicos_extras_atendimento_preco_positivo", sql`${tabela.precoCentavos} > 0`),
    check("servicos_extras_atendimento_duracao_valida", sql`${tabela.duracaoMinutos} between 5 and 720`),
    check("servicos_extras_atendimento_nome_valido", sql`char_length(${tabela.nome}) between 1 and 60`),
    check("servicos_extras_atendimento_autorizacao_coerente", sql`(${tabela.situacao}::text = 'autorizado') = (${tabela.autorizacao} is not null)`),
  ],
);

export const tipoOfertaAtendimento = pgEnum("tipo_oferta_atendimento", ["antecipar", "trocar_profissional"]);
export const situacaoOfertaAtendimento = pgEnum("situacao_oferta_atendimento", ["pendente", "aceita", "recusada", "substituida"]);

/** O que depende do "sim" do CLIENTE: antecipar o horário ou trocar o profissional escolhido. Uma pendente por atendimento. */
export const ofertasAtendimento = pgTable(
  "ofertas_atendimento",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    agendamentoId: uuid()
      .notNull()
      .references(() => agendamentos.id, { onDelete: "cascade" }),
    tipo: tipoOfertaAtendimento().notNull(),
    novoInicio: timestamp({ withTimezone: true }),
    vinculoDestinoId: uuid().references(() => vinculosProfissionais.id, { onDelete: "restrict" }),
    situacao: situacaoOfertaAtendimento().notNull().default("pendente"),
    autorPapel: papelNoAgendamento().notNull(),
    autorIdentidadeId: uuid()
      .notNull()
      .references(() => identidades.id, { onDelete: "restrict" }),
    operadorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    respondidaEm: timestamp({ withTimezone: true }),
  },
  (tabela) => [
    uniqueIndex("ofertas_atendimento_uma_pendente").on(tabela.agendamentoId).where(sql`${tabela.situacao} = 'pendente'`),
    check("ofertas_atendimento_alvo_coerente", sql`case ${tabela.tipo}::text when 'antecipar' then ${tabela.novoInicio} is not null and ${tabela.vinculoDestinoId} is null else ${tabela.vinculoDestinoId} is not null and ${tabela.novoInicio} is null end`),
  ],
);

/** OBSERVAÇÃO INTERNA: de quem administra o atendimento; o cliente nunca a recebe. Só acréscimo. */
export const observacoesAtendimento = pgTable(
  "observacoes_atendimento",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    agendamentoId: uuid()
      .notNull()
      .references(() => agendamentos.id, { onDelete: "cascade" }),
    texto: text().notNull(),
    autorPapel: papelNoAgendamento().notNull(),
    operadorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    index("observacoes_atendimento_agendamento_idx").on(tabela.agendamentoId, tabela.id),
    check("observacoes_atendimento_texto_valido", sql`char_length(${tabela.texto}) between 1 and 500 and ${tabela.texto} = btrim(${tabela.texto})`),
  ],
);

export const situacaoFilaEspera = pgEnum("situacao_fila_espera", ["aguardando", "chamado", "atendido", "pulado", "saiu"]);
export const eventoFilaEspera = pgEnum("evento_fila_espera", ["entrou", "trocou_profissional", "chamado", "pulado", "atendido", "saiu"]);

/**
 * FILA DE ESPERA de quem atende: `agenda_id` é a agenda da EMPRESA (equipe) ou a do profissional independente.
 * Sem `vinculo_desejado_id` = fila FLEXÍVEL (qualquer profissional que faça o serviço). Ordem = `id` (UUIDv7,
 * relógio do banco). Uma entrada em aberto por cliente em cada fila. Atender cria um agendamento comum.
 */
export const entradasFilaEspera = pgTable(
  "entradas_fila_espera",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    agendaId: uuid()
      .notNull()
      .references(() => agendas.id, { onDelete: "cascade" }),
    clienteIdentidadeId: uuid()
      .notNull()
      .references(() => identidades.id, { onDelete: "restrict" }),
    servicoOferecidoId: uuid()
      .notNull()
      .references(() => servicosOferecidos.id, { onDelete: "restrict" }),
    servicoNome: text().notNull(),
    vinculoDesejadoId: uuid().references(() => vinculosProfissionais.id, { onDelete: "restrict" }),
    situacao: situacaoFilaEspera().notNull().default("aguardando"),
    chamadoEm: timestamp({ withTimezone: true }),
    agendamentoId: uuid().references(() => agendamentos.id, { onDelete: "set null" }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    encerradoEm: timestamp({ withTimezone: true }),
  },
  (tabela) => [
    uniqueIndex("entradas_fila_espera_uma_em_aberto").on(tabela.agendaId, tabela.clienteIdentidadeId).where(sql`${tabela.situacao} in ('aguardando', 'chamado')`),
    index("entradas_fila_espera_painel_idx").on(tabela.agendaId, tabela.id).where(sql`${tabela.situacao} in ('aguardando', 'chamado')`),
    index("entradas_fila_espera_cliente_idx").on(tabela.clienteIdentidadeId, tabela.situacao),
    check("entradas_fila_espera_encerramento_coerente", sql`(${tabela.situacao} in ('aguardando', 'chamado')) = (${tabela.encerradoEm} is null)`),
  ],
);

/** O que aconteceu com a entrada, só acréscimo: quem foi chamado, pulado, trocou de profissional, e por quem. */
export const eventosFilaEspera = pgTable(
  "eventos_fila_espera",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    entradaId: uuid()
      .notNull()
      .references(() => entradasFilaEspera.id, { onDelete: "cascade" }),
    evento: eventoFilaEspera().notNull(),
    autorPapel: papelNoAgendamento().notNull(),
    operadorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    // Na troca: o profissional desejado de antes (a escolha anterior não se perde).
    vinculoAnteriorId: uuid().references(() => vinculosProfissionais.id, { onDelete: "set null" }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [index("eventos_fila_espera_entrada_idx").on(tabela.entradaId, tabela.id)],
);
