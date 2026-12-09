import * as z from "zod";
import { empresaPublicaSchema } from "../catalogo/catalogo-publico.ts";
import { coordenadasSchema, ufSchema } from "../enderecos/endereco.ts";
import { participanteConversaSchema } from "../conversas/conversa.ts";
import { eventoStatusPedidoSchema, statusPedidoSchema } from "./status-pedido.ts";
import { modalidadePedidoSchema, type ModalidadePedido } from "../empresas/tipos-empresa.ts";
import { NOME_PROVEDOR_PAGAMENTO, idProvedorPagamentoSchema, type IdProvedorPagamento } from "../pagamentos/central-pagamentos.ts";
import { MAXIMO_ESCOLHAS_POR_GRUPO, MAXIMO_GRUPOS_POR_PRODUTO } from "../produtos/personalizacao.ts";

/*
 * PEDIDO JAA: domínio ÚNICO, qualquer que seja a origem (hoje, a conversa com a empresa; no futuro,
 * loja pública e app). O Jaa NÃO processa pagamento nesta versão: o cliente informa apenas como
 * pretende pagar NA ENTREGA. Preço unitário, subtotais e total são SEMPRE recalculados pelo servidor
 * a partir do banco; o cliente envia só produto e quantidade.
 */

export const QUANTIDADE_MAXIMA_POR_ITEM = 99;
export const MAXIMO_ITENS_POR_PEDIDO = 30;
export const TOTAL_MAXIMO_PEDIDO_CENTAVOS = 999_999_999;

// COMPRA RÁPIDA (0082): pelo link público, sem conversa, sempre retirada e Pix direto.
export const origemPedidoSchema = z.enum(["conversa", "compra_rapida"]);

export type OrigemPedido = z.infer<typeof origemPedidoSchema>;

/*
 * Forma de pagamento combinada. Dinheiro e cartão: PRESENCIAIS, na entrega/retirada. Pix: só na Compra
 * Rápida — Pix direto para a conta da empresa, que confirma o recebimento à mão. O Jaa nunca recebe,
 * guarda nem repassa dinheiro, e nunca há dados de cartão.
 */
export const formaPagamentoEntregaSchema = z.enum(["dinheiro", "cartao", "pix"]);

export type FormaPagamentoEntrega = z.infer<typeof formaPagamentoEntregaSchema>;

export const ROTULO_PAGAMENTO_ENTREGA: Record<FormaPagamentoEntrega, string> = {
  dinheiro: "Dinheiro na entrega",
  cartao: "Cartão na entrega",
  pix: "Pix direto",
};

/*
 * Dinheiro e cartão: presenciais, na entrega ou no balcão quando o cliente retira. Pix (Compra Rápida):
 * com o PROVEDOR que de fato cobrou o pedido (`provedorPagamento`, decidido pelo servidor), para quem
 * administra saber onde conferir. Sem provedor informado (cliente antigo ou pedido ainda sem cobrança): "Pix".
 */
export function rotuloPagamento(forma: FormaPagamentoEntrega, modalidade: ModalidadePedido = "entrega", provedor?: IdProvedorPagamento | undefined): string {
  if (forma === "pix") return provedor === "pix_direto" ? ROTULO_PAGAMENTO_ENTREGA.pix : provedor ? `Pix · ${NOME_PROVEDOR_PAGAMENTO[provedor]}` : "Pix";
  if (modalidade === "retirada") return forma === "dinheiro" ? "Dinheiro na retirada" : "Cartão na retirada";
  return ROTULO_PAGAMENTO_ENTREGA[forma];
}

const centavosPositivos = z.number().int().min(1).max(TOTAL_MAXIMO_PEDIDO_CENTAVOS);

/**
 * Pagamento escolhido:
 * - `cartao`: nada além da forma (payload com troco é RECUSADO, não só escondido na interface);
 * - `dinheiro`: `trocoParaCentavos` só quando o cliente PRECISA de troco. Sem troco → null/ausente.
 *   O servidor ainda valida contra o total (precisa ser maior; igual ao total vira "sem troco").
 */
export const pagamentoNaEntregaEntradaSchema = z.discriminatedUnion("forma", [
  z.object({ forma: z.literal("cartao") }).strict(),
  z.object({ forma: z.literal("dinheiro"), trocoParaCentavos: centavosPositivos.nullable().optional() }),
]);

export type PagamentoNaEntradaEntrada = z.input<typeof pagamentoNaEntregaEntradaSchema>;

// Teto defensivo: mais opções que isso nunca cabem nos grupos de um produto.
export const MAXIMO_OPCOES_POR_ITEM = MAXIMO_GRUPOS_POR_PRODUTO * MAXIMO_ESCOLHAS_POR_GRUPO;

export const OBSERVACAO_ITEM_TAMANHO_MAXIMO = 200;

/*
 * OBSERVAÇÃO DE UMA UNIDADE do item ("sem cebola", "carne bem passada"). Pertence à LINHA do pedido,
 * não ao pedido inteiro: dois pratos montados no mesmo pedido podem ter observações diferentes, e
 * quem prepara precisa ler cada uma junto do prato a que ela se refere.
 *
 * Vazia ou só espaços vira null (o banco não guarda string vazia). É INSTRUÇÃO de preparo: não muda
 * preço, disponibilidade nem qualquer regra comercial.
 */
export const observacaoItemSchema = z
  .string()
  .transform((valor) => {
    const limpa = valor.normalize("NFC").replace(/\s+/g, " ").trim();
    return limpa === "" ? null : limpa;
  })
  .pipe(
    z
      .string()
      .max(OBSERVACAO_ITEM_TAMANHO_MAXIMO, `A observação deve ter no máximo ${OBSERVACAO_ITEM_TAMANHO_MAXIMO} caracteres.`)
      .refine((valor) => !/[\p{Cc}]/u.test(valor), "A observação contém caracteres inválidos.")
      .nullable(),
  )
  .nullable();

/*
 * O cliente envia produto, quantidade e as OPÇÕES que escolheu — jamais preço, subtotal ou total.
 * `opcaoIds` é uma lista simples: o servidor é quem sabe a que grupo cada opção pertence, então o
 * navegador não consegue "reagrupar" nada para burlar mínimo, máximo ou acréscimo.
 * Ausente ou vazio = produto comum, sem personalização.
 */
export const itemPedidoEntradaSchema = z.object({
  produtoId: z.uuid(),
  quantidade: z.number().int().min(1).max(QUANTIDADE_MAXIMA_POR_ITEM),
  opcaoIds: z.array(z.uuid()).max(MAXIMO_OPCOES_POR_ITEM).optional(),
  // Instrução de preparo desta linha; ausente ou vazia = sem observação.
  observacao: observacaoItemSchema.optional(),
});

/**
 * Criação do pedido. A identidade do CLIENTE vem da sessão (identidade atuante), nunca do corpo.
 * `idCliente` é a chave de idempotência da tentativa: confirmar duas vezes devolve o MESMO pedido.
 * Todos os itens precisam ser da empresa informada (o servidor confere; o banco também).
 *
 * MODALIDADE: `entrega` (padrão — é o que um cliente antigo, sem o campo, sempre mandou) exige o
 * endereço; `retirada` NÃO aceita endereço nenhum (o objeto é estrito: retirada com `enderecoId` é
 * recusada, em vez de o servidor adivinhar qual das duas a pessoa queria). Frete nunca vem do cliente.
 */
const camposComunsDoPedido = {
  idCliente: z.uuid(),
  // Empresa pela sua identidade pública (a mesma da conversa e do catálogo).
  empresaIdentidadeId: z.uuid(),
  conversaId: z.uuid(),
  itens: z.array(itemPedidoEntradaSchema).min(1, "Adicione ao menos um produto.").max(MAXIMO_ITENS_POR_PEDIDO),
  pagamento: pagamentoNaEntregaEntradaSchema,
};

export const criarPedidoEntradaSchema = z.union([
  z.object({ ...camposComunsDoPedido, modalidade: z.literal("retirada") }).strict(),
  z.object({
    ...camposComunsDoPedido,
    modalidade: z.literal("entrega").default("entrega"),
    // Endereço de entrega ESCOLHIDO entre os do próprio cliente; o servidor confere dono e confirmação
    // e copia o snapshot do banco. O navegador nunca envia o endereço nem as coordenadas do pedido.
    enderecoId: z.uuid(),
  }),
]);

export type CriarPedidoEntrada = z.input<typeof criarPedidoEntradaSchema>;

/*
 * ESCOLHA do item, também em SNAPSHOT: o nome do grupo, o nome da opção e o acréscimo COMO ESTAVAM
 * na compra. Renomear a opção, mudar o acréscimo ou apagar o grupo depois não altera pedido nenhum —
 * é a mesma regra dos itens.
 */
export const escolhaItemPedidoSchema = z.object({
  grupoNome: z.string(),
  opcaoNome: z.string(),
  precoAdicionalCentavos: z.number().int(),
});

export type EscolhaItemPedido = z.infer<typeof escolhaItemPedidoSchema>;

// Snapshot histórico: nome e preço como estavam na compra (mudanças posteriores não alteram o pedido).
export const itemPedidoSchema = z.object({
  id: z.uuid(),
  // Referência ao produto atual quando ainda existir; o snapshot vale por si.
  produtoId: z.uuid().nullable(),
  nomeProduto: z.string(),
  // Preço do produto JÁ com os acréscimos das opções escolhidas (é o que o cliente pagou por unidade).
  precoUnitarioCentavos: z.number().int(),
  quantidade: z.number().int(),
  subtotalCentavos: z.number().int(),
  // Na ordem em que os grupos são apresentados; vazio = produto comum.
  escolhas: z.array(escolhaItemPedidoSchema),
  // Observação desta linha, como foi escrita na compra; null = sem observação.
  observacao: z.string().nullable(),
});

export type ItemPedido = z.infer<typeof itemPedidoSchema>;

/**
 * DESTINO do pedido: SNAPSHOT do endereço e do ponto confirmado no momento da compra.
 * Editar o endereço salvo depois não muda pedido nenhum. `enderecoId` é referência auxiliar
 * (pode apontar para um endereço já alterado ou arquivado): o histórico não depende dele.
 */
export const destinoPedidoSchema = z.object({
  enderecoId: z.uuid().nullable(),
  cep: z.string(),
  logradouro: z.string(),
  numero: z.string(),
  complemento: z.string().nullable(),
  bairro: z.string(),
  cidade: z.string(),
  uf: ufSchema,
  pontoReferencia: z.string().nullable(),
  // Ponto que o cliente confirmou no mapa (base da futura navegação/rota do entregador).
  ...coordenadasSchema.shape,
  localizacaoConfirmadaEm: z.iso.datetime(),
});

export type DestinoPedido = z.infer<typeof destinoPedidoSchema>;

/*
 * PAGAMENTO EXCEDENTE (só para quem administra): dinheiro que chegou por um provedor com confirmação
 * automática quando o pedido já não o esperava (cancelado antes, ou pago por outra cobrança). Nunca é o
 * pagamento do pedido: não confirma, não reativa e não conta como venda. A devolução é feita pela
 * empresa, fora do Jaaa; o Jaaa não registra devolução, então nunca a mostra como feita.
 */
export const pagamentoExcedenteSchema = z.object({
  provedor: idProvedorPagamentoSchema,
  valorCentavos: z.number().int().nonnegative(),
  recebidoEm: z.iso.datetime().nullable(),
});
export type PagamentoExcedente = z.infer<typeof pagamentoExcedenteSchema>;

/** Orientação de devolução de um pagamento excedente, pelo provedor que recebeu. */
export function orientacaoDevolucaoExcedente(provedor: IdProvedorPagamento): string {
  return provedor === "pix_direto"
    ? "Devolva o valor ao cliente pelo seu banco (Pix de devolução) e guarde o comprovante."
    : `Devolva o valor ao cliente pelo ${NOME_PROVEDOR_PAGAMENTO[provedor]}, na própria venda recebida (opção de devolver o dinheiro).`;
}

export const pedidoSchema = z.object({
  id: z.uuid(),
  numero: z.number().int().positive(),
  origem: origemPedidoSchema,
  conversaId: z.uuid().nullable(),
  empresa: empresaPublicaSchema,
  // Dados públicos do cliente (a empresa precisa saber de quem é o pedido).
  cliente: participanteConversaSchema,
  status: statusPedidoSchema,
  // Como o pedido chega ao cliente, gravado na criação (histórico: mudar as capacidades depois não o altera).
  modalidade: modalidadePedidoSchema,
  // Preenchido só quando a empresa cancela (o cliente vê o motivo; nunca quem operou).
  motivoCancelamento: z.string().nullable(),
  formaPagamentoNaEntrega: formaPagamentoEntregaSchema,
  // Só no dinheiro com troco; sempre > total. Cartão nunca tem troco.
  trocoParaCentavos: z.number().int().nullable(),
  // total = subtotal + freteFinal. Pedidos anteriores ao frete: subtotal = total e frete 0.
  totalCentavos: z.number().int(),
  subtotalCentavos: z.number().int(),
  // Frete em SNAPSHOT (valor da zona na compra): final = original − desconto.
  freteOriginalCentavos: z.number().int(),
  descontoFreteCentavos: z.number().int(),
  freteFinalCentavos: z.number().int(),
  // Zona que classificou o destino: o nome é snapshot; o id some (null) se a zona deixar de existir.
  zonaEntregaId: z.uuid().nullable(),
  zonaEntregaNome: z.string().nullable(),
  itens: z.array(itemPedidoSchema).min(1),
  // null em pedidos de RETIRADA (não há destino) e nos legados anteriores ao endereço; nunca em entrega nova.
  destino: destinoPedidoSchema.nullable(),
  // Append-only, em ordem cronológica: só o que REALMENTE aconteceu (começa em "recebido").
  historico: z.array(eventoStatusPedidoSchema).min(1),
  /*
   * Compra Rápida: quando a EMPRESA confirmou ter recebido o Pix (null = aguardando). Situação
   * financeira, separada do status. Opcional: campo novo, ignorado por clientes antigos.
   */
  pagamentoConfirmadoEm: z.iso.datetime().nullable().optional(),
  // Compra Rápida cobrada por provedor com confirmação AUTOMÁTICA (Mercado Pago): ninguém confirma à mão.
  confirmacaoAutomatica: z.literal(true).optional(),
  // Compra Rápida: o provedor que COBROU o pedido (Central de Pagamentos). Ausente = ainda sem cobrança.
  provedorPagamento: idProvedorPagamentoSchema.optional(),
  // Só nas rotas da EMPRESA e só quando houver: pagamentos a DEVOLVER (ver `pagamentoExcedenteSchema`).
  pagamentosExcedentes: z.array(pagamentoExcedenteSchema).optional(),
  criadoEm: z.iso.datetime(),
  atualizadoEm: z.iso.datetime(),
});

export type Pedido = z.infer<typeof pedidoSchema>;

// Card do pedido na conversa: referencia o Pedido real (id) e traz o resumo para exibir.
export const resumoPedidoSchema = z.object({
  id: z.uuid(),
  numero: z.number().int().positive(),
  // Campos novos e opcionais (clientes antigos os ignoram): a Compra Rápida atualiza a tela do cliente
  // quando a empresa confirma o pagamento, pelo mesmo evento de status.
  origem: origemPedidoSchema.optional(),
  pagamentoConfirmadoEm: z.iso.datetime().nullable().optional(),
  status: statusPedidoSchema,
  modalidade: modalidadePedidoSchema,
  formaPagamentoNaEntrega: formaPagamentoEntregaSchema,
  trocoParaCentavos: z.number().int().nullable(),
  // total = subtotal + freteFinal (o card mostra itens, taxa de entrega e total sem recalcular nada).
  subtotalCentavos: z.number().int(),
  freteFinalCentavos: z.number().int(),
  totalCentavos: z.number().int(),
  itens: z.array(
    z.object({
      nomeProduto: z.string(),
      quantidade: z.number().int(),
      subtotalCentavos: z.number().int(),
      escolhas: z.array(z.string()),
      observacao: z.string().nullable(),
    }),
  ),
});

export type ResumoPedido = z.infer<typeof resumoPedidoSchema>;

// Troco a devolver = valor que o cliente entrega − total. Informativo (o Jaa não movimenta dinheiro).
export function trocoEsperadoCentavos(pedido: { totalCentavos: number; trocoParaCentavos: number | null }): number | null {
  return pedido.trocoParaCentavos === null ? null : pedido.trocoParaCentavos - pedido.totalCentavos;
}
