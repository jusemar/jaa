import { sql } from "drizzle-orm";
import { bigint, check, date, foreignKey, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { agendamentos } from "../agendamentos/agendamentos.js";
import { servicosExtrasAtendimento } from "../agendamentos/atendimentos.js";
import { users } from "../autenticacao/better-auth.js";
import { empresas } from "../empresas/empresas.js";
import { ladoVinculo, propostasVinculo, tipoComissao, vinculosProfissionais } from "../equipe/vinculos-profissionais.js";
import { identidades } from "../identidades/identidades.js";

/*
 * FINANCEIRO ENTRE EMPRESA E PROFISSIONAL (0074). Mantido em sincronia com @jaa/contratos (`financeiro/`).
 * CONTROLE DE OBRIGAÇÕES: nenhum dinheiro passa pelo Jaaa. Dinheiro em centavos inteiros; percentual em pontos-base.
 *
 * - Nada se apaga nem se reescreve (triggers da 0074, FKs RESTRICT): correção é um lançamento novo.
 * - O saldo NÃO é guardado: é a soma de `lancamentos_financeiros.efeito_centavos`, sempre.
 * - Contas (`*_usuario_id`) são auditoria e nunca saem na API.
 */

export const quemConcedeDesconto = pgEnum("quem_concede_desconto", ["empresa", "profissional", "ambos"]);
export const periodicidadeAcerto = pgEnum("periodicidade_acerto", ["diario", "semanal", "quinzenal", "mensal"]);
export const formaPagamentoCliente = pgEnum("forma_pagamento_cliente", ["dinheiro", "pix", "debito", "credito", "outro"]);
export const formaAcerto = pgEnum("forma_acerto", ["pix", "dinheiro", "transferencia", "outro"]);
export const situacaoDescontoAtendimento = pgEnum("situacao_desconto_atendimento", ["pendente", "aplicado", "recusado", "retirado", "caducado"]);
export const tipoItemFinanceiro = pgEnum("tipo_item_financeiro", ["principal", "extra"]);
export const origemRegraComissao = pgEnum("origem_regra_comissao", ["padrao", "excecao"]);
export const tipoLancamentoFinanceiro = pgEnum("tipo_lancamento_financeiro", ["atendimento", "acerto", "ajuste", "estorno"]);

/** As condições financeiras de UMA versão das condições do vínculo: filha da proposta, imutável como ela. */
export const condicoesFinanceirasProposta = pgTable(
  "condicoes_financeiras_proposta",
  {
    propostaId: uuid()
      .primaryKey()
      .references(() => propostasVinculo.id, { onDelete: "restrict" }),
    comissaoTipo: tipoComissao().notNull(),
    comissaoPercentualBp: integer(),
    comissaoFixaCentavos: integer(),
    recebedor: ladoVinculo().notNull(),
    descontoQuem: quemConcedeDesconto().notNull(),
    descontoLimiteBp: integer().notNull(),
    periodicidade: periodicidadeAcerto().notNull(),
  },
  (tabela) => [
    check(
      "condicoes_financeiras_proposta_comissao_coerente",
      sql`case ${tabela.comissaoTipo}::text
        when 'sem_comissao' then ${tabela.comissaoPercentualBp} is null and ${tabela.comissaoFixaCentavos} is null
        when 'percentual' then ${tabela.comissaoPercentualBp} between 1 and 10000 and ${tabela.comissaoFixaCentavos} is null
        else ${tabela.comissaoPercentualBp} is null and ${tabela.comissaoFixaCentavos} > 0
      end`,
    ),
    check("condicoes_financeiras_proposta_limite_valido", sql`${tabela.descontoLimiteBp} between 0 and 10000`),
  ],
);

/** DESCONTO no atendimento inteiro, ANTES da conclusão. Acima do limite, fica pendente até o outro lado responder. */
export const descontosAtendimento = pgTable(
  "descontos_atendimento",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    agendamentoId: uuid()
      .notNull()
      .references(() => agendamentos.id, { onDelete: "restrict" }),
    idCliente: uuid().notNull(),
    valorCentavos: integer().notNull(),
    motivo: text(),
    situacao: situacaoDescontoAtendimento().notNull(),
    autorLado: ladoVinculo().notNull(),
    autorIdentidadeId: uuid()
      .notNull()
      .references(() => identidades.id, { onDelete: "restrict" }),
    operadorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    respondidoEm: timestamp({ withTimezone: true }),
    respondidoPorLado: ladoVinculo(),
    respondidoPorIdentidadeId: uuid().references(() => identidades.id, { onDelete: "restrict" }),
    respondidoPorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
  },
  (tabela) => [
    uniqueIndex("descontos_atendimento_id_cliente_unico").on(tabela.agendamentoId, tabela.idCliente),
    // Um desconto em aberto ou valendo por atendimento.
    uniqueIndex("descontos_atendimento_um_ativo").on(tabela.agendamentoId).where(sql`${tabela.situacao} in ('pendente', 'aplicado')`),
    check("descontos_atendimento_valor_positivo", sql`${tabela.valorCentavos} > 0`),
    check("descontos_atendimento_motivo_valido", sql`${tabela.motivo} is null or (char_length(${tabela.motivo}) between 1 and 200 and ${tabela.motivo} = btrim(${tabela.motivo}))`),
    // Aprovação é sempre do OUTRO lado; sem resposta, só pendente ou aplicado direto (dentro do limite).
    check(
      "descontos_atendimento_resposta_coerente",
      sql`case ${tabela.situacao}::text
        when 'pendente' then ${tabela.respondidoEm} is null and ${tabela.respondidoPorLado} is null
        when 'aplicado' then ${tabela.respondidoPorLado} is null or ${tabela.respondidoPorLado}::text <> ${tabela.autorLado}::text
        when 'recusado' then ${tabela.respondidoEm} is not null and ${tabela.respondidoPorLado}::text <> ${tabela.autorLado}::text
        when 'retirado' then ${tabela.respondidoEm} is not null and ${tabela.respondidoPorLado}::text = ${tabela.autorLado}::text
        else ${tabela.respondidoEm} is not null
      end`,
    ),
  ],
);

/** A FOTOGRAFIA financeira do atendimento concluído. Uma por atendimento; nunca muda. */
export const snapshotsFinanceirosAtendimento = pgTable(
  "snapshots_financeiros_atendimento",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    agendamentoId: uuid()
      .notNull()
      .references(() => agendamentos.id, { onDelete: "restrict" }),
    vinculoId: uuid().notNull(),
    // A versão das condições que valia na conclusão (a regra usada, para sempre reconstruível).
    propostaId: uuid().notNull(),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id, { onDelete: "restrict" }),
    profissionalIdentidadeId: uuid()
      .notNull()
      .references(() => identidades.id, { onDelete: "restrict" }),
    // Cliente sem conta no Jaaa (0078): sem identidade; o nome do momento fica em `cliente_nome`.
    clienteIdentidadeId: uuid().references(() => identidades.id, { onDelete: "restrict" }),
    // Nomes do momento: o demonstrativo antigo não muda se alguém trocar de nome depois.
    clienteNome: text().notNull(),
    profissionalNome: text().notNull(),
    empresaNome: text().notNull(),
    recebedor: ladoVinculo().notNull(),
    // Null = não informada (conclusão por um app anterior a esta fase).
    formaPagamento: formaPagamentoCliente(),
    brutoCentavos: integer().notNull(),
    descontoCentavos: integer().notNull(),
    cobradoCentavos: integer().notNull(),
    comissaoCentavos: integer().notNull(),
    profissionalCentavos: integer().notNull(),
    descontoId: uuid().references(() => descontosAtendimento.id, { onDelete: "restrict" }),
    concluidoEm: timestamp({ withTimezone: true }).notNull(),
    concluidoPorLado: ladoVinculo().notNull(),
    concluidoPorIdentidadeId: uuid()
      .notNull()
      .references(() => identidades.id, { onDelete: "restrict" }),
    operadorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    // A barreira final contra comissão duplicada.
    uniqueIndex("snapshots_financeiros_um_por_atendimento").on(tabela.agendamentoId),
    uniqueIndex("snapshots_financeiros_id_vinculo_unico").on(tabela.id, tabela.vinculoId),
    foreignKey({ name: "snapshots_financeiros_proposta_do_vinculo_fk", columns: [tabela.propostaId, tabela.vinculoId], foreignColumns: [propostasVinculo.id, propostasVinculo.vinculoId] }).onDelete("restrict"),
    foreignKey({ name: "snapshots_financeiros_vinculo_fk", columns: [tabela.vinculoId, tabela.empresaId], foreignColumns: [vinculosProfissionais.id, vinculosProfissionais.empresaId] }).onDelete("restrict"),
    check("snapshots_financeiros_valores_nao_negativos", sql`${tabela.brutoCentavos} > 0 and ${tabela.descontoCentavos} >= 0 and ${tabela.cobradoCentavos} >= 0 and ${tabela.comissaoCentavos} >= 0 and ${tabela.profissionalCentavos} >= 0`),
    check("snapshots_financeiros_cobrado_coerente", sql`${tabela.cobradoCentavos} = ${tabela.brutoCentavos} - ${tabela.descontoCentavos}`),
    check("snapshots_financeiros_divisao_coerente", sql`${tabela.comissaoCentavos} + ${tabela.profissionalCentavos} = ${tabela.cobradoCentavos}`),
  ],
);

/** Um serviço do atendimento (o contratado e cada extra), com a regra e a conta dele. */
export const itensSnapshotFinanceiro = pgTable(
  "itens_snapshot_financeiro",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    snapshotId: uuid()
      .notNull()
      .references(() => snapshotsFinanceirosAtendimento.id, { onDelete: "restrict" }),
    tipo: tipoItemFinanceiro().notNull(),
    extraId: uuid().references(() => servicosExtrasAtendimento.id, { onDelete: "restrict" }),
    nome: text().notNull(),
    precoCentavos: integer().notNull(),
    descontoCentavos: integer().notNull(),
    cobradoCentavos: integer().notNull(),
    regraTipo: tipoComissao().notNull(),
    regraOrigem: origemRegraComissao().notNull(),
    regraPercentualBp: integer(),
    regraFixaCentavos: integer(),
    comissaoCentavos: integer().notNull(),
  },
  (tabela) => [
    index("itens_snapshot_financeiro_snapshot_idx").on(tabela.snapshotId, tabela.id),
    check("itens_snapshot_financeiro_conta_coerente", sql`${tabela.cobradoCentavos} = ${tabela.precoCentavos} - ${tabela.descontoCentavos} and ${tabela.cobradoCentavos} >= 0 and ${tabela.comissaoCentavos} between 0 and ${tabela.cobradoCentavos}`),
    check("itens_snapshot_financeiro_extra_coerente", sql`(${tabela.tipo}::text = 'extra') = (${tabela.extraId} is not null)`),
  ],
);

export const tipoPedidoCorrecao = pgEnum("tipo_pedido_correcao", ["ajuste", "estorno"]);
export const situacaoPedidoCorrecao = pgEnum("situacao_pedido_correcao", ["pendente", "aceito", "recusado", "retirado"]);

/**
 * LANÇAMENTOS: a conta contínua do vínculo, só por acréscimo. `efeito_centavos` tem SINAL:
 * positivo = a empresa passa a dever mais ao profissional; negativo = o profissional passa a dever mais à empresa.
 */
export const lancamentosFinanceiros = pgTable(
  "lancamentos_financeiros",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    vinculoId: uuid()
      .notNull()
      .references(() => vinculosProfissionais.id, { onDelete: "restrict" }),
    tipo: tipoLancamentoFinanceiro().notNull(),
    efeitoCentavos: bigint({ mode: "number" }).notNull(),
    /*
     * AJUSTE DE REMUNERAÇÃO (0080): pagamento ou devolução feito por fora que muda a divisão do atendimento apontado
     * em `original_id` — + a remuneração do profissional sobe (a empresa pagou mais), − desce (ele devolveu). Paga e
     * deve na mesma medida, então o efeito no saldo é zero. Zero em todos os outros lançamentos.
     */
    ajusteRemuneracaoCentavos: bigint({ mode: "number" }).notNull().default(0),
    // O dia local a que pertence: conclusão, data informada do acerto ou dia em que o ajuste foi registrado.
    referencia: date().notNull(),
    snapshotId: uuid(),
    originalId: uuid(),
    pagador: ladoVinculo(),
    forma: formaAcerto(),
    motivo: text(),
    observacao: text(),
    // Só nos lançamentos manuais: a tentativa (repetir não duplica).
    idCliente: uuid(),
    autorLado: ladoVinculo().notNull(),
    autorIdentidadeId: uuid()
      .notNull()
      .references(() => identidades.id, { onDelete: "restrict" }),
    operadorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    index("lancamentos_financeiros_vinculo_referencia_idx").on(tabela.vinculoId, tabela.referencia, tabela.id),
    uniqueIndex("lancamentos_financeiros_id_vinculo_unico").on(tabela.id, tabela.vinculoId),
    uniqueIndex("lancamentos_financeiros_um_por_snapshot").on(tabela.snapshotId).where(sql`${tabela.snapshotId} is not null`),
    uniqueIndex("lancamentos_financeiros_id_cliente_unico").on(tabela.vinculoId, tabela.idCliente).where(sql`${tabela.idCliente} is not null`),
    index("lancamentos_financeiros_original_idx").on(tabela.originalId).where(sql`${tabela.originalId} is not null`),
    foreignKey({ name: "lancamentos_financeiros_snapshot_fk", columns: [tabela.snapshotId, tabela.vinculoId], foreignColumns: [snapshotsFinanceirosAtendimento.id, snapshotsFinanceirosAtendimento.vinculoId] }).onDelete("restrict"),
    foreignKey({ name: "lancamentos_financeiros_original_fk", columns: [tabela.originalId, tabela.vinculoId], foreignColumns: [tabela.id, tabela.vinculoId] }).onDelete("restrict"),
    check(
      "lancamentos_financeiros_campos_do_tipo",
      sql`case ${tabela.tipo}::text
        when 'atendimento' then ${tabela.snapshotId} is not null and ${tabela.originalId} is null and ${tabela.idCliente} is null and ${tabela.motivo} is null and ${tabela.forma} is null and ${tabela.pagador} is null
        when 'acerto' then ${tabela.snapshotId} is null and ${tabela.originalId} is null and ${tabela.idCliente} is not null and ${tabela.forma} is not null and ${tabela.pagador} is not null and ${tabela.motivo} is null and ${tabela.efeitoCentavos} <> 0
          and ((${tabela.pagador}::text = 'empresa') = (${tabela.efeitoCentavos} < 0))
        when 'ajuste' then ${tabela.snapshotId} is null and ${tabela.idCliente} is not null and ${tabela.motivo} is not null and ${tabela.forma} is null and ${tabela.pagador} is null
          and ((${tabela.efeitoCentavos} <> 0 and ${tabela.ajusteRemuneracaoCentavos} = 0) or (${tabela.efeitoCentavos} = 0 and ${tabela.ajusteRemuneracaoCentavos} <> 0))
        else ${tabela.snapshotId} is null and ${tabela.originalId} is not null and ${tabela.idCliente} is not null and ${tabela.motivo} is not null and ${tabela.forma} is null and ${tabela.pagador} is null and ${tabela.efeitoCentavos} <> 0
      end`,
    ),
    check("lancamentos_financeiros_remuneracao_so_no_ajuste", sql`${tabela.tipo}::text = 'ajuste' or ${tabela.ajusteRemuneracaoCentavos} = 0`),
    check("lancamentos_financeiros_motivo_valido", sql`${tabela.motivo} is null or (char_length(${tabela.motivo}) between 3 and 200 and ${tabela.motivo} = btrim(${tabela.motivo}))`),
    check("lancamentos_financeiros_observacao_valida", sql`${tabela.observacao} is null or (char_length(${tabela.observacao}) between 1 and 200 and ${tabela.observacao} = btrim(${tabela.observacao}))`),
  ],
);

/**
 * PEDIDO DE CORREÇÃO (0075): a correção que favorece quem pede só vale com o aceite do OUTRO lado. Pendente não mexe
 * na conta; aceito, aponta para o lançamento compensatório criado. O pedido não muda nem é apagado (triggers da 0075).
 */
export const pedidosCorrecaoFinanceira = pgTable(
  "pedidos_correcao_financeira",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    vinculoId: uuid()
      .notNull()
      .references(() => vinculosProfissionais.id, { onDelete: "restrict" }),
    tipo: tipoPedidoCorrecao().notNull(),
    originalId: uuid(),
    valorCentavos: bigint({ mode: "number" }).notNull(),
    motivo: text().notNull(),
    idCliente: uuid().notNull(),
    situacao: situacaoPedidoCorrecao().notNull().default("pendente"),
    solicitanteLado: ladoVinculo().notNull(),
    solicitanteIdentidadeId: uuid()
      .notNull()
      .references(() => identidades.id, { onDelete: "restrict" }),
    operadorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    respondidoEm: timestamp({ withTimezone: true }),
    respondidoPorLado: ladoVinculo(),
    respondidoPorIdentidadeId: uuid().references(() => identidades.id, { onDelete: "restrict" }),
    respondidoPorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    lancamentoId: uuid(),
  },
  (tabela) => [
    uniqueIndex("pedidos_correcao_id_cliente_unico").on(tabela.vinculoId, tabela.idCliente),
    uniqueIndex("pedidos_correcao_um_pendente_por_original").on(tabela.originalId).where(sql`${tabela.situacao} = 'pendente' and ${tabela.originalId} is not null`),
    uniqueIndex("pedidos_correcao_lancamento_unico").on(tabela.lancamentoId).where(sql`${tabela.lancamentoId} is not null`),
    index("pedidos_correcao_pendentes_idx").on(tabela.vinculoId, tabela.id).where(sql`${tabela.situacao} = 'pendente'`),
    foreignKey({ name: "pedidos_correcao_original_fk", columns: [tabela.originalId, tabela.vinculoId], foreignColumns: [lancamentosFinanceiros.id, lancamentosFinanceiros.vinculoId] }).onDelete("restrict"),
    foreignKey({ name: "pedidos_correcao_lancamento_fk", columns: [tabela.lancamentoId, tabela.vinculoId], foreignColumns: [lancamentosFinanceiros.id, lancamentosFinanceiros.vinculoId] }).onDelete("restrict"),
    check("pedidos_correcao_valor_positivo", sql`${tabela.valorCentavos} > 0`),
    check("pedidos_correcao_motivo_valido", sql`char_length(${tabela.motivo}) between 3 and 200 and ${tabela.motivo} = btrim(${tabela.motivo})`),
    // Estorno sempre aponta o original; o ajuste aponta quando corrige um lançamento (0079).
    check("pedidos_correcao_original_do_tipo", sql`${tabela.tipo}::text <> 'estorno' or ${tabela.originalId} is not null`),
    check(
      "pedidos_correcao_resposta_coerente",
      sql`case ${tabela.situacao}::text
        when 'pendente' then ${tabela.respondidoEm} is null and ${tabela.respondidoPorLado} is null and ${tabela.lancamentoId} is null
        when 'aceito' then ${tabela.respondidoEm} is not null and ${tabela.respondidoPorLado}::text <> ${tabela.solicitanteLado}::text and ${tabela.lancamentoId} is not null
        when 'recusado' then ${tabela.respondidoEm} is not null and ${tabela.respondidoPorLado}::text <> ${tabela.solicitanteLado}::text and ${tabela.lancamentoId} is null
        else ${tabela.respondidoEm} is not null and ${tabela.respondidoPorLado}::text = ${tabela.solicitanteLado}::text and ${tabela.lancamentoId} is null
      end`,
    ),
  ],
);
