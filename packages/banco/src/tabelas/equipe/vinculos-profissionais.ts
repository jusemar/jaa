import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, pgEnum, pgTable, smallint, text, time, timestamp, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import { users } from "../autenticacao/better-auth.js";
import { empresas } from "../empresas/empresas.js";
import { identidades, tipoIdentidade } from "../identidades/identidades.js";
import { servicosOferecidos } from "../profissionais/servicos-oferecidos.js";

/*
 * VÍNCULO PROFISSIONAL ↔ EMPRESA (0072). Mantidos em sincronia com @jaa/contratos (`equipe/`).
 *
 * - O VÍNCULO é a relação; as CONDIÇÕES são PROPOSTAS versionadas e imutáveis. A vigente é a última
 *   ACEITA (`proposta_vigente_id`); uma pendente não muda nada até ser aceita pelo OUTRO lado.
 * - Nada é apagado: FKs RESTRICT, propostas/ofertas/grade só por acréscimo (triggers da 0072), vínculo
 *   encerrado continua com tudo consultável.
 * - Um vínculo EM ABERTO (negociação ou ativo) por par empresa × pessoa; recusado/cancelado/encerrado é
 *   histórico, e um convite novo cria outro vínculo.
 * - A agenda física é a do PROFISSIONAL: o agendamento feito pela empresa fica nela (agendamentos.vinculo_id),
 *   e o conflito de horário de sempre vale entre tudo o que a pessoa atende.
 */

export const ladoVinculo = pgEnum("lado_vinculo", ["empresa", "profissional"]);
export const modeloVinculo = pgEnum("modelo_vinculo", ["empresa", "profissional", "negociado"]);
export const statusVinculoProfissional = pgEnum("status_vinculo_profissional", ["em_negociacao", "ativo", "recusado", "cancelado", "encerrado"]);
export const statusPropostaVinculo = pgEnum("status_proposta_vinculo", ["pendente", "aceita", "recusada", "substituida", "retirada"]);
// Comissão (0074): a regra padrão fica em `condicoes_financeiras_proposta` (tabelas/financeiro).
export const tipoComissao = pgEnum("tipo_comissao", ["sem_comissao", "percentual", "fixo"]);

export const vinculosProfissionais = pgTable(
  "vinculos_profissionais",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id, { onDelete: "restrict" }),
    profissionalIdentidadeId: uuid().notNull(),
    profissionalIdentidadeTipo: tipoIdentidade().notNull().default("pessoal"),
    status: statusVinculoProfissional().notNull().default("em_negociacao"),
    // A versão ACEITA que vale agora (no encerrado, a última que valeu). FK composta com o vínculo na 0072.
    propostaVigenteId: uuid().references((): AnyPgColumn => propostasVinculo.id, { onDelete: "restrict" }),
    // Auditoria interna (conta que convidou/finalizou); nunca serializada.
    convidadoPorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    ativadoEm: timestamp({ withTimezone: true }),
    // Recusado, cancelado ou encerrado: quando, por qual lado e (opcional) por quê.
    finalizadoEm: timestamp({ withTimezone: true }),
    finalizadoPor: ladoVinculo(),
    finalizadoPorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    motivo: text(),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (tabela) => [
    foreignKey({
      name: "vinculos_profissionais_identidade_pessoal_fk",
      columns: [tabela.profissionalIdentidadeId, tabela.profissionalIdentidadeTipo],
      foreignColumns: [identidades.id, identidades.tipo],
    }).onDelete("restrict"),
    check("vinculos_profissionais_somente_pessoal", sql`${tabela.profissionalIdentidadeTipo}::text = 'pessoal'`),
    // Um vínculo em aberto por par (o histórico pode ter vários finalizados).
    uniqueIndex("vinculos_profissionais_em_aberto_unico").on(tabela.empresaId, tabela.profissionalIdentidadeId).where(sql`${tabela.status} in ('em_negociacao', 'ativo')`),
    index("vinculos_profissionais_profissional_idx").on(tabela.profissionalIdentidadeId, tabela.status),
    index("vinculos_profissionais_empresa_idx").on(tabela.empresaId, tabela.status),
    // Alvo das FKs compostas (propostas do MESMO vínculo).
    uniqueIndex("vinculos_profissionais_id_empresa_unico").on(tabela.id, tabela.empresaId),
    // Estados possíveis: nada de ativo sem condição aceita, nem finalizado sem quando/quem.
    check(
      "vinculos_profissionais_estado_coerente",
      sql`case ${tabela.status}::text
        when 'em_negociacao' then ${tabela.propostaVigenteId} is null and ${tabela.ativadoEm} is null and ${tabela.finalizadoEm} is null and ${tabela.finalizadoPor} is null
        when 'ativo' then ${tabela.propostaVigenteId} is not null and ${tabela.ativadoEm} is not null and ${tabela.finalizadoEm} is null and ${tabela.finalizadoPor} is null
        when 'encerrado' then ${tabela.propostaVigenteId} is not null and ${tabela.ativadoEm} is not null and ${tabela.finalizadoEm} is not null and ${tabela.finalizadoPor} is not null
        else ${tabela.propostaVigenteId} is null and ${tabela.ativadoEm} is null and ${tabela.finalizadoEm} is not null and ${tabela.finalizadoPor} is not null
      end`,
    ),
    check("vinculos_profissionais_motivo_valido", sql`${tabela.motivo} is null or (char_length(${tabela.motivo}) between 1 and 200 and ${tabela.motivo} = btrim(${tabela.motivo}))`),
  ],
);

/**
 * PROPOSTA = uma VERSÃO das condições (modelo, serviços com preço/duração efetivos, grade). Imutável depois
 * de criada (só a resposta é preenchida, uma vez). Uma pendente por vínculo.
 */
export const propostasVinculo = pgTable(
  "propostas_vinculo",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    vinculoId: uuid()
      .notNull()
      .references(() => vinculosProfissionais.id, { onDelete: "restrict" }),
    versao: integer().notNull(),
    autorLado: ladoVinculo().notNull(),
    // A identidade que propôs (a empresarial ou a pessoal do profissional).
    autorIdentidadeId: uuid()
      .notNull()
      .references(() => identidades.id, { onDelete: "restrict" }),
    operadorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    modelo: modeloVinculo().notNull(),
    mensagem: text(),
    status: statusPropostaVinculo().notNull().default("pendente"),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    respondidaEm: timestamp({ withTimezone: true }),
    respondidaPorLado: ladoVinculo(),
    respondidaPorIdentidadeId: uuid().references(() => identidades.id, { onDelete: "restrict" }),
    respondidaPorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    // Aceita: desde quando valeu.
    vigenteDesde: timestamp({ withTimezone: true }),
  },
  (tabela) => [
    uniqueIndex("propostas_vinculo_versao_unica").on(tabela.vinculoId, tabela.versao),
    uniqueIndex("propostas_vinculo_uma_pendente").on(tabela.vinculoId).where(sql`${tabela.status} = 'pendente'`),
    // Alvo das FKs compostas (ofertas e grade do MESMO vínculo; vigente do mesmo vínculo).
    uniqueIndex("propostas_vinculo_id_vinculo_unico").on(tabela.id, tabela.vinculoId),
    check("propostas_vinculo_versao_valida", sql`${tabela.versao} >= 1`),
    // Só o dono do modelo propõe nele; negociado, qualquer lado.
    check("propostas_vinculo_modelo_do_autor", sql`${tabela.modelo}::text = 'negociado' or ${tabela.modelo}::text = ${tabela.autorLado}::text`),
    check(
      "propostas_vinculo_resposta_coerente",
      sql`case ${tabela.status}::text
        when 'pendente' then ${tabela.respondidaEm} is null and ${tabela.respondidaPorLado} is null and ${tabela.vigenteDesde} is null
        when 'aceita' then ${tabela.respondidaEm} is not null and ${tabela.respondidaPorLado} is not null and ${tabela.respondidaPorLado}::text <> ${tabela.autorLado}::text and ${tabela.vigenteDesde} is not null
        when 'recusada' then ${tabela.respondidaEm} is not null and ${tabela.respondidaPorLado} is not null and ${tabela.respondidaPorLado}::text <> ${tabela.autorLado}::text and ${tabela.vigenteDesde} is null
        when 'retirada' then ${tabela.respondidaEm} is not null and ${tabela.respondidaPorLado}::text = ${tabela.autorLado}::text and ${tabela.vigenteDesde} is null
        else ${tabela.respondidaEm} is not null and ${tabela.respondidaPorLado} is not null and ${tabela.vigenteDesde} is null
      end`,
    ),
    check("propostas_vinculo_mensagem_valida", sql`${tabela.mensagem} is null or (char_length(${tabela.mensagem}) between 1 and 500 and ${tabela.mensagem} = btrim(${tabela.mensagem}))`),
  ],
);

/**
 * OFERTA da proposta: um serviço que JÁ EXISTE (da agenda da empresa ou da agenda do profissional — o
 * catálogo não é duplicado) com o preço e a duração EFETIVOS neste vínculo. É o que o cliente agenda.
 */
export const servicosPropostaVinculo = pgTable(
  "servicos_proposta_vinculo",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    propostaId: uuid().notNull(),
    vinculoId: uuid().notNull(),
    servicoOferecidoId: uuid().notNull(),
    // A agenda do serviço de base (FK composta: o serviço é mesmo dela). A 0072 confere que é a da empresa ou a do profissional.
    servicoAgendaId: uuid().notNull(),
    origem: ladoVinculo().notNull(),
    precoCentavos: integer().notNull(),
    duracaoMinutos: integer().notNull(),
    // EXCEÇÃO de comissão deste serviço (0074). Tudo nulo = vale a regra padrão da proposta.
    comissaoTipo: tipoComissao(),
    comissaoPercentualBp: integer(),
    comissaoFixaCentavos: integer(),
  },
  (tabela) => [
    foreignKey({
      name: "servicos_proposta_vinculo_proposta_fk",
      columns: [tabela.propostaId, tabela.vinculoId],
      foreignColumns: [propostasVinculo.id, propostasVinculo.vinculoId],
    }).onDelete("restrict"),
    foreignKey({
      name: "servicos_proposta_vinculo_servico_fk",
      columns: [tabela.servicoOferecidoId, tabela.servicoAgendaId],
      foreignColumns: [servicosOferecidos.id, servicosOferecidos.agendaId],
    }).onDelete("restrict"),
    uniqueIndex("servicos_proposta_vinculo_servico_unico").on(tabela.propostaId, tabela.servicoOferecidoId),
    // Alvo da FK composta dos agendamentos (a oferta é do MESMO vínculo).
    uniqueIndex("servicos_proposta_vinculo_id_vinculo_unico").on(tabela.id, tabela.vinculoId),
    index("servicos_proposta_vinculo_servico_idx").on(tabela.servicoOferecidoId),
    check("servicos_proposta_vinculo_preco_positivo", sql`${tabela.precoCentavos} > 0`),
    check("servicos_proposta_vinculo_duracao_valida", sql`${tabela.duracaoMinutos} between 5 and 720`),
    check(
      "servicos_proposta_vinculo_comissao_coerente",
      sql`case
        when ${tabela.comissaoTipo} is null then ${tabela.comissaoPercentualBp} is null and ${tabela.comissaoFixaCentavos} is null
        when ${tabela.comissaoTipo}::text = 'sem_comissao' then ${tabela.comissaoPercentualBp} is null and ${tabela.comissaoFixaCentavos} is null
        when ${tabela.comissaoTipo}::text = 'percentual' then ${tabela.comissaoPercentualBp} between 1 and 10000 and ${tabela.comissaoFixaCentavos} is null
        else ${tabela.comissaoPercentualBp} is null and ${tabela.comissaoFixaCentavos} > 0
      end`,
    ),
  ],
);

/** GRADE do vínculo naquela versão: horas LOCAIS da agenda da empresa (1 = segunda … 7 = domingo). */
export const periodosPropostaVinculo = pgTable(
  "periodos_proposta_vinculo",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    propostaId: uuid()
      .notNull()
      .references(() => propostasVinculo.id, { onDelete: "restrict" }),
    diaSemana: smallint().notNull(),
    inicio: time().notNull(),
    fim: time().notNull(),
  },
  (tabela) => [
    uniqueIndex("periodos_proposta_vinculo_inicio_unico").on(tabela.propostaId, tabela.diaSemana, tabela.inicio),
    check("periodos_proposta_vinculo_dia_valido", sql`${tabela.diaSemana} between 1 and 7`),
    check("periodos_proposta_vinculo_inicio_antes_do_fim", sql`${tabela.inicio} < ${tabela.fim}`),
    check("periodos_proposta_vinculo_fim_ate_24h", sql`${tabela.fim} <= '24:00'::time`),
    check("periodos_proposta_vinculo_minutos_inteiros", sql`extract(second from ${tabela.inicio}) = 0 and extract(second from ${tabela.fim}) = 0`),
  ],
);
