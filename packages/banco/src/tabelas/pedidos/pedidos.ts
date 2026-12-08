import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "../autenticacao/better-auth.js";
import { conversas } from "../conversas/conversas.js";
import { participantesConversa } from "../conversas/participantes-conversa.js";
import { empresas } from "../empresas/empresas.js";
import { identidades } from "../identidades/identidades.js";
import { zonasEntrega } from "../entregas/zonas-entrega.js";

// Fluxo operacional: um passo por vez (validado pela máquina de estados), com dois terminais —
// "entregue" (fim normal) e "cancelado" (a empresa não vai atender, com motivo).
export const statusPedido = pgEnum("status_pedido", [
  "recebido",
  "confirmado",
  "em_preparacao",
  "pronto",
  "saiu_para_entrega",
  "em_rota",
  "entregue",
  "cancelado",
]);

/*
 * Canal de origem do MESMO domínio Pedido (loja pública e app entram como novos valores).
 * COMPRA RÁPIDA (0082): o cliente compra pelo link público da empresa, sem conversa, sempre na RETIRADA,
 * com Pix direto e pagamento confirmado à mão pelo estabelecimento.
 */
export const origemPedido = pgEnum("origem_pedido", ["conversa", "compra_rapida"]);

/*
 * MODALIDADE: como o pedido chega ao cliente. ENTREGA = destino (`destinos_pedido`), zona, frete e
 * logística; RETIRADA = o cliente busca na empresa: sem destino, sem frete, sem entregador. Gravada na
 * criação e nunca alterada (mudar as capacidades da empresa depois não reescreve pedido nenhum).
 * Pedidos anteriores à coluna são entregas (o padrão garante isso).
 */
export const modalidadePedido = pgEnum("modalidade_pedido", ["entrega", "retirada"]);

/*
 * O Jaa NÃO processa pagamento: o pedido guarda só a FORMA combinada. Dinheiro e cartão são pagos na
 * entrega/retirada; `pix` (0082) só existe na Compra Rápida: Pix direto para a conta da empresa, sem
 * gateway e sem o dinheiro passar pelo Jaa.
 */
export const formaPagamentoEntrega = pgEnum("forma_pagamento_entrega", ["dinheiro", "cartao", "pix"]);

/**
 * PEDIDO JAA: domínio único, independentemente de onde nasce (hoje, a conversa com a empresa).
 * Valores em CENTAVOS inteiros; `total_centavos` é sempre calculado pelo SERVIDOR a partir dos preços
 * do banco (o cliente nunca envia preço ou total). Nenhum dado de cartão existe aqui: o pagamento é
 * presencial, com os meios da própria empresa/entregador.
 */
export const pedidos = pgTable(
  "pedidos",
  {
    // UUIDv7: identidade global e ordem cronológica (PostgreSQL 18+), como em mensagens.
    id: uuid().primaryKey().default(sql`uuidv7()`),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id, { onDelete: "restrict" }),
    // Identidade do CLIENTE (derivada da sessão; nunca enviada pelo cliente).
    clienteIdentidadeId: uuid()
      .notNull()
      .references(() => identidades.id, { onDelete: "restrict" }),
    origem: origemPedido().notNull(),
    // Conversa em que o pedido nasceu (null quando vier de outro canal no futuro).
    conversaId: uuid().references(() => conversas.id, { onDelete: "restrict" }),
    status: statusPedido().notNull().default("recebido"),
    modalidade: modalidadePedido().notNull().default("entrega"),
    // Só existe no cancelamento (texto curto informado pela empresa); o cliente vê o motivo.
    motivoCancelamento: text(),
    formaPagamentoNaEntrega: formaPagamentoEntrega().notNull(),
    // "Troco para quanto?": valor que o cliente pretende entregar. Só no dinheiro e só quando precisa
    // de troco (por isso > total; igual ao total é normalizado para null).
    trocoParaCentavos: integer(),
    // total = subtotal + frete final (CHECK abaixo). Pedidos anteriores ao frete: subtotal = total, frete 0.
    totalCentavos: integer().notNull(),
    // Soma dos itens (snapshot), sem frete.
    subtotalCentavos: integer().notNull(),
    /*
     * FRETE em SNAPSHOT: o valor da zona NO MOMENTO da compra. Mudar o frete da zona depois não altera
     * pedido nenhum. final = original − desconto; o desconto existe para benefícios futuros e hoje é 0.
     */
    freteOriginalCentavos: integer().notNull().default(0),
    descontoFreteCentavos: integer().notNull().default(0),
    freteFinalCentavos: integer().notNull().default(0),
    // Zona que classificou o destino. O id é referência auxiliar (some se a zona sumir); o NOME é o
    // snapshot histórico e não depende de a zona continuar existindo ou com o mesmo nome.
    zonaEntregaId: uuid().references(() => zonasEntrega.id, { onDelete: "set null" }),
    zonaEntregaNome: text(),
    // Chave de idempotência da TENTATIVA do cliente: tocar "Confirmar" duas vezes não cria dois pedidos.
    idCliente: uuid().notNull(),
    /*
     * NÚMERO DO PEDIDO DENTRO DA EMPRESA ("Pedido #12"): a sequência é DA EMPRESA, não do Jaa, então
     * duas empresas podem ter o #1. Atribuído na criação e imutável — é por ele que cliente, balcão e
     * entregador se referem ao pedido. O id (UUIDv7) continua sendo a chave técnica.
     */
    numero: integer().notNull(),
    /*
     * PAGAMENTO CONFIRMADO pela empresa (Compra Rápida). Situação FINANCEIRA, separada do status
     * operacional: nulo = aguardando a empresa conferir o recebimento no banco dela. Gravado uma vez e
     * nunca desfeito (trigger `pedidos_pagamento_confirmado_imutavel`). Quem confirmou é AUDITORIA
     * interna, como `operador_usuario_id` do histórico: nunca é serializado para o cliente.
     */
    pagamentoConfirmadoEm: timestamp({ withTimezone: true }),
    pagamentoConfirmadoPorUsuarioId: text().references(() => users.id, { onDelete: "set null" }),
    /*
     * Pedido SIMULADO (0085): feito no antigo modo demonstração da Compra Rápida, sem Pix. Só HISTÓRICO
     * (nenhum pedido novo nasce simulado); fica marcado para nunca ser confundido com venda real.
     */
    simulado: boolean().notNull().default(false),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (tabela) => [
    uniqueIndex("pedidos_id_cliente_por_identidade_unico").on(tabela.clienteIdentidadeId, tabela.idCliente),
    // Garantia final contra número repetido, mesmo com dois pedidos simultâneos na mesma empresa.
    uniqueIndex("pedidos_numero_por_empresa_unico").on(tabela.empresaId, tabela.numero),
    check("pedidos_numero_valido", sql`${tabela.numero} > 0`),
    // Alvo da FK composta dos itens: garante item e pedido na MESMA empresa.
    uniqueIndex("pedidos_id_empresa_id_unico").on(tabela.id, tabela.empresaId),
    // "Pedidos desta empresa" e "pedidos deste cliente", do mais recente para o mais antigo.
    index("pedidos_empresa_id_id_idx").on(tabela.empresaId, tabela.id),
    index("pedidos_cliente_identidade_id_id_idx").on(tabela.clienteIdentidadeId, tabela.id),
    // O cliente participa da conversa de origem: garantido pelo banco (ignorado quando não há conversa).
    foreignKey({
      name: "pedidos_cliente_participante_fk",
      columns: [tabela.conversaId, tabela.clienteIdentidadeId],
      foreignColumns: [participantesConversa.conversaId, participantesConversa.identidadeId],
    }).onDelete("restrict"),
    check("pedidos_total_valido", sql`${tabela.totalCentavos} between 1 and 999999999`),
    // Invariantes financeiras: o banco recusa qualquer combinação incoerente de subtotal, frete e total.
    check(
      "pedidos_valores_entrega_validos",
      sql`${tabela.subtotalCentavos} between 1 and 999999999 and ${tabela.freteOriginalCentavos} between 0 and 999999999 and ${tabela.descontoFreteCentavos} between 0 and ${tabela.freteOriginalCentavos} and ${tabela.freteFinalCentavos} = ${tabela.freteOriginalCentavos} - ${tabela.descontoFreteCentavos} and ${tabela.totalCentavos} = ${tabela.subtotalCentavos} + ${tabela.freteFinalCentavos}`,
    ),
    // Cartão e Pix nunca têm troco; dinheiro com troco exige valor MAIOR que o total (igual = sem troco).
    check(
      "pedidos_troco_por_forma",
      sql`(${tabela.formaPagamentoNaEntrega}::text in ('cartao', 'pix') and ${tabela.trocoParaCentavos} is null) or (${tabela.formaPagamentoNaEntrega} = 'dinheiro' and (${tabela.trocoParaCentavos} is null or ${tabela.trocoParaCentavos} > ${tabela.totalCentavos}))`,
    ),
    // Motivo ⇔ cancelado: nem cancelamento sem motivo, nem motivo em pedido que segue vivo.
    check(
      "pedidos_motivo_por_status",
      sql`(${tabela.status}::text = 'cancelado') = (${tabela.motivoCancelamento} is not null) and (${tabela.motivoCancelamento} is null or char_length(${tabela.motivoCancelamento}) between 3 and 200)`,
    ),
    // Retirada não tem frete nem zona: o banco recusa "frete" em pedido que ninguém leva.
    check(
      "pedidos_retirada_sem_frete",
      sql`${tabela.modalidade}::text <> 'retirada' or (${tabela.freteOriginalCentavos} = 0 and ${tabela.descontoFreteCentavos} = 0 and ${tabela.freteFinalCentavos} = 0 and ${tabela.zonaEntregaId} is null and ${tabela.zonaEntregaNome} is null)`,
    ),
    check("pedidos_conversa_por_origem", sql`${tabela.origem}::text <> 'conversa' or ${tabela.conversaId} is not null`),
    // Compra Rápida: sem conversa, sempre retirada e sempre Pix direto (sem troco).
    check(
      "pedidos_compra_rapida_coerente",
      sql`${tabela.origem}::text <> 'compra_rapida' or (${tabela.conversaId} is null and ${tabela.modalidade}::text = 'retirada' and ${tabela.formaPagamentoNaEntrega}::text = 'pix')`,
    ),
    // Pix só na Compra Rápida: o pedido da conversa continua só com dinheiro ou cartão.
    check("pedidos_pix_so_compra_rapida", sql`${tabela.formaPagamentoNaEntrega}::text <> 'pix' or ${tabela.origem}::text = 'compra_rapida'`),
    // Confirmação de pagamento é fato da Compra Rápida; quem confirmou só existe com o quando.
    check(
      "pedidos_pagamento_confirmado_valido",
      sql`(${tabela.pagamentoConfirmadoEm} is null or ${tabela.origem}::text = 'compra_rapida') and (${tabela.pagamentoConfirmadoPorUsuarioId} is null or ${tabela.pagamentoConfirmadoEm} is not null)`,
    ),
    // Entregar a Compra Rápida exige o pagamento confirmado: pedido pago e não pago nunca se confundem.
    check("pedidos_simulado_so_compra_rapida", sql`not ${tabela.simulado} or ${tabela.origem}::text = 'compra_rapida'`),
    check("pedidos_compra_rapida_entregue_pago", sql`${tabela.origem}::text <> 'compra_rapida' or ${tabela.status}::text <> 'entregue' or ${tabela.pagamentoConfirmadoEm} is not null`),
  ],
);
