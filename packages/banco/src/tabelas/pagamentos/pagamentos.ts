import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "../autenticacao/better-auth.js";
import { empresas } from "../empresas/empresas.js";
import { pedidos } from "../pedidos/pedidos.js";

/*
 * CENTRAL DE PAGAMENTOS (0086) — persistência própria do módulo `pagamentos` (docs/pagamentos.md).
 * O Pix direto continua com as tabelas dele (`recebimentos_pix_empresa`, `cobrancas_pix`); aqui fica só o
 * que é da Central: se cada provedor está ATIVO na empresa, a conexão OAuth com o provedor externo e o
 * rastro mínimo das mudanças.
 */

// Mantido em sincronia com IDS_PROVEDOR_PAGAMENTO em @jaa/contratos (pagamentos/central-pagamentos.ts).
export const provedorPagamento = pgEnum("provedor_pagamento", ["pix_direto", "mercado_pago"]);

/**
 * ATIVAÇÃO por empresa. Sem linha = ATIVO (o Pix direto já funcionava antes da Central: nada muda para
 * quem nunca mexeu). Desativar NÃO apaga a configuração do provedor: só impede o uso nas vendas novas.
 */
export const ativacoesProvedorPagamento = pgTable(
  "ativacoes_provedor_pagamento",
  {
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id, { onDelete: "cascade" }),
    provedor: provedorPagamento().notNull(),
    ativo: boolean().notNull(),
    // Auditoria interna (nunca vai ao cliente).
    atualizadoPorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    atualizadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [primaryKey({ columns: [tabela.empresaId, tabela.provedor] })],
);

/**
 * CONEXÃO OAUTH da empresa com um provedor externo (Mercado Pago, E3). Uma por empresa e provedor. Os
 * tokens ficam CIFRADOS (AES-256-GCM, chave só no servidor: `PAGAMENTOS_CHAVE_CIFRAGEM`) — o banco nunca
 * guarda token em claro. `conta_externa_id` é o identificador da conta no provedor (para conferir o
 * recebedor de cada pagamento nas próximas etapas); `modo_teste` = credencial do ambiente de teste.
 */
export const conexoesProvedorPagamento = pgTable(
  "conexoes_provedor_pagamento",
  {
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id, { onDelete: "cascade" }),
    provedor: provedorPagamento().notNull(),
    contaExternaId: text().notNull(),
    accessTokenCifrado: text().notNull(),
    refreshTokenCifrado: text(),
    escopo: text(),
    modoTeste: boolean().notNull(),
    expiraEm: timestamp({ withTimezone: true }),
    // 0087: a empresa desfez a autorização no provedor (aviso `mp-connect` ou token recusado). Reconectar limpa.
    revogadaEm: timestamp({ withTimezone: true }),
    conectadoPorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    conectadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    primaryKey({ columns: [tabela.empresaId, tabela.provedor] }),
    index("conexoes_provedor_pagamento_conta_idx").on(tabela.provedor, tabela.contaExternaId),
    check("conexoes_provedor_pagamento_conta_valida", sql`char_length(${tabela.contaExternaId}) between 1 and 64`),
  ],
);

/**
 * AUTORIZAÇÃO OAUTH EM ANDAMENTO: o `state` (só o HASH SHA-256) amarrado à empresa e à conta que iniciou,
 * com o `code_verifier` do PKCE cifrado. Uso ÚNICO (`usado_em`) e prazo curto (`expira_em`): um retorno
 * repetido, atrasado ou de outra pessoa nunca conecta nada.
 */
export const autorizacoesOauthPagamento = pgTable(
  "autorizacoes_oauth_pagamento",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    estadoHash: text().notNull(),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id, { onDelete: "cascade" }),
    provedor: provedorPagamento().notNull(),
    usuarioId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeVerifierCifrado: text().notNull(),
    expiraEm: timestamp({ withTimezone: true }).notNull(),
    usadoEm: timestamp({ withTimezone: true }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    uniqueIndex("autorizacoes_oauth_pagamento_estado_unico").on(tabela.estadoHash),
    index("autorizacoes_oauth_pagamento_empresa_idx").on(tabela.empresaId, tabela.criadoEm),
    check("autorizacoes_oauth_pagamento_hash_valido", sql`${tabela.estadoHash} ~ '^[0-9a-f]{64}$'`),
  ],
);

// 0087: `renovado` (token renovado sozinho) e `revogado` (a empresa desfez a autorização no provedor).
export const acaoProvedorPagamento = pgEnum("acao_provedor_pagamento", ["ativado", "desativado", "conectado", "reconectado", "desconectado", "renovado", "revogado"]);

/**
 * RASTRO das mudanças na Central: quem ativou, desativou, conectou ou desconectou um provedor, e quando.
 * Sem token, sem chave, sem dado da conta no provedor. Só acrescenta linhas; nenhuma rota lê daqui.
 */
export const eventosProvedorPagamento = pgTable(
  "eventos_provedor_pagamento",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id, { onDelete: "cascade" }),
    provedor: provedorPagamento().notNull(),
    acao: acaoProvedorPagamento().notNull(),
    usuarioId: text().references(() => users.id, { onDelete: "set null" }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [index("eventos_provedor_pagamento_empresa_idx").on(tabela.empresaId, tabela.criadoEm)],
);

/*
 * COBRANÇAS EM PROVEDOR EXTERNO (0087, E4). Uma linha por tentativa de cobrança de um pedido num provedor.
 * O `id` é ao mesmo tempo a chave de idempotência enviada ao provedor e a referência externa: repetir a
 * criação nunca gera duas cobranças lá. No máximo UMA cobrança EM ABERTO (criando/pendente) por pedido:
 * trocar de provedor ou gerar outro código só depois de a anterior estar comprovadamente encerrada.
 * Uma cobrança encerrada que o provedor depois diz PAGA nunca é recusada pelo banco: vira `paga` com
 * `pagamento_excedente` quando o pedido já não esperava aquele dinheiro (cancelado ou pago por outra
 * cobrança) — fica registrado para a empresa devolver (sem estorno automático).
 */
export const situacaoCobrancaProvedor = pgEnum("situacao_cobranca_provedor", ["criando", "pendente", "paga", "expirada", "cancelada", "estornada", "falhou"]);

export const cobrancasProvedorPagamento = pgTable(
  "cobrancas_provedor_pagamento",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id, { onDelete: "cascade" }),
    pedidoId: uuid()
      .notNull()
      .references(() => pedidos.id, { onDelete: "cascade" }),
    provedor: provedorPagamento().notNull(),
    // A conta do provedor que recebe (conferida em cada consulta) e o ambiente da credencial usada.
    contaExternaId: text().notNull(),
    modoTeste: boolean().notNull(),
    idExterno: text(),
    valorCentavos: integer().notNull(),
    situacao: situacaoCobrancaProvedor().notNull().default("criando"),
    statusExterno: text(),
    detalheExterno: text(),
    copiaECola: text(),
    /*
     * E-mail do comprador CIFRADO (`payer.email`, exigido pela Orders API): da conta, se verificada, ou
     * informado na compra. Guardado para repetir a criação com a mesma chave e para o Pix novo de um
     * pedido cujo código expirou; apagado quando a cobrança é paga. Nunca em log.
     */
    emailPagadorCifrado: text(),
    expiraEm: timestamp({ withTimezone: true }),
    pagaEm: timestamp({ withTimezone: true }),
    pagamentoExcedente: boolean().notNull().default(false),
    // Última consulta ao provedor (conciliação sob demanda, sem martelar a API dele).
    consultadaEm: timestamp({ withTimezone: true }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    uniqueIndex("cobrancas_provedor_pagamento_externo_unico").on(tabela.provedor, tabela.idExterno),
    uniqueIndex("cobrancas_provedor_pagamento_uma_aberta_por_pedido").on(tabela.pedidoId).where(sql`${tabela.situacao} in ('criando', 'pendente')`),
    index("cobrancas_provedor_pagamento_pendentes_idx").on(tabela.consultadaEm).where(sql`${tabela.situacao} in ('criando', 'pendente')`),
    index("cobrancas_provedor_pagamento_empresa_idx").on(tabela.empresaId, tabela.criadoEm),
    check("cobrancas_provedor_pagamento_valor_positivo", sql`${tabela.valorCentavos} > 0`),
    check("cobrancas_provedor_pagamento_paga_tem_data", sql`${tabela.situacao} <> 'paga' or ${tabela.pagaEm} is not null`),
  ],
);

/*
 * NOTIFICAÇÕES RECEBIDAS DE PROVEDORES (0087, E4): gravadas ANTES de responder ao provedor e processadas
 * depois. A verdade nunca vem daqui — o processamento consulta o provedor. `chave` deduplica repetições
 * (o provedor reenvia até receber 200). Pendentes são retomadas na subida da API e na rotina sob demanda.
 * Só identificadores: nada de dado do pagador.
 */
export const notificacoesProvedorPagamento = pgTable(
  "notificacoes_provedor_pagamento",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    provedor: provedorPagamento().notNull(),
    chave: text().notNull(),
    tipo: text().notNull(),
    acao: text(),
    recursoId: text(),
    contaExternaId: text(),
    recebidaEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    processadaEm: timestamp({ withTimezone: true }),
    tentativas: integer().notNull().default(0),
    proximaTentativaEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    ultimoErro: text(),
  },
  (tabela) => [
    uniqueIndex("notificacoes_provedor_pagamento_chave_unica").on(tabela.provedor, tabela.chave),
    index("notificacoes_provedor_pagamento_pendentes_idx").on(tabela.proximaTentativaEm).where(sql`${tabela.processadaEm} is null`),
    check("notificacoes_provedor_pagamento_chave_curta", sql`char_length(${tabela.chave}) between 1 and 200`),
  ],
);
