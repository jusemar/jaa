import * as z from "zod";
import { funcionamentoPublicoSchema } from "../empresas/funcionamento.ts";
import { idProvedorPagamentoSchema } from "../pagamentos/central-pagamentos.ts";
import { MAXIMO_ITENS_POR_PEDIDO, QUANTIDADE_MAXIMA_POR_ITEM } from "./pedido.ts";
import { statusPedidoSchema, type StatusPedido } from "./status-pedido.ts";

/*
 * COMPRA RÁPIDA — RETIRADA NO LOCAL (migration 0082).
 *
 * O cliente abre o link público da empresa (`/@usuario`, direto ou pelo QR Code do balcão), escolhe as
 * quantidades, toca "Pagar", recebe o NÚMERO do pedido e o Pix da cobrança, paga e diz o número no
 * balcão. Quem cobra (Pix direto ou um provedor da Central de Pagamentos) é decisão do SERVIDOR: o
 * cliente nunca escolhe instituição. Não há carrinho, endereço, frete, conversa nem cadastro obrigatório.
 *
 * É o MESMO domínio Pedido: origem `compra_rapida`, modalidade `retirada`, forma `pix`. O Jaa nunca
 * recebe o dinheiro: no Pix direto quem confirma é a EMPRESA, depois de conferir o banco dela; num
 * provedor da Central (Mercado Pago), a confirmação vem do provedor. Pagamento confirmado é situação
 * FINANCEIRA, separada do status operacional (pago não conclui o pedido).
 */

/* ---------- Aparência (escolha do gestor) ---------- */

/*
 * COMO os produtos aparecem na Compra Rápida e no Autoatendimento, escolhido pela empresa (Perfil →
 * Recursos): "lista" = cartões largos, foto ao lado do nome (padrão); "grade" = duas colunas no celular,
 * foto em cima. Só apresentação: a oferta, os preços e o pagamento são os mesmos nos dois.
 * Mantido em sincronia com o enum `layout_compra_rapida` (migration 0088).
 */
export const LAYOUTS_COMPRA_RAPIDA = ["lista", "grade"] as const;
export const layoutCompraRapidaSchema = z.enum(LAYOUTS_COMPRA_RAPIDA);
export type LayoutCompraRapida = z.infer<typeof layoutCompraRapidaSchema>;
export const LAYOUT_COMPRA_RAPIDA_PADRAO: LayoutCompraRapida = "lista";

// Leitura e gravação pelo gestor (`/empresas/:empresaId/compra-rapida/aparencia`).
export const aparenciaCompraRapidaSchema = z.object({ layout: layoutCompraRapidaSchema }).strict();
export type AparenciaCompraRapida = z.infer<typeof aparenciaCompraRapidaSchema>;

/* ---------- Página pública ---------- */

// Produto como a Compra Rápida o mostra: o MESMO cadastro do catálogo, só o necessário para comprar.
export const produtoCompraRapidaSchema = z
  .object({
    id: z.uuid(),
    nome: z.string(),
    descricao: z.string().nullable(),
    precoCentavos: z.number().int().positive(),
    imagemUrl: z.url().nullable(),
    // A categoria REAL do catálogo (uma das `categorias` da página); null = "Sem categoria".
    categoriaId: z.uuid().nullable(),
  })
  .strict();

export type ProdutoCompraRapida = z.infer<typeof produtoCompraRapidaSchema>;

/**
 * O que o link público precisa para abrir direto na Compra Rápida: a empresa (foto, nome, @usuario),
 * se está aberta agora e os produtos oferecidos. Só existe quando a empresa tem a capacidade e o Pix
 * direto está disponível para ela; fora disso a consulta responde 404 e o link segue o caminho de sempre.
 */
export const compraRapidaPublicaSchema = z
  .object({
    empresa: z
      .object({
        identidadeId: z.uuid(),
        nome: z.string(),
        nomeUsuario: z.string(),
        fotoUrl: z.url().nullable(),
      })
      .strict(),
    funcionamento: funcionamentoPublicoSchema,
    // Escolha do gestor; opcional (ausente = LAYOUT_COMPRA_RAPIDA_PADRAO).
    layout: layoutCompraRapidaSchema.optional(),
    /*
     * As abas da página: só as categorias que TÊM produto oferecido, na ordem escolhida pela empresa.
     * Produto sem categoria não tem aba própria aqui (a tela o agrupa em "Outros", por último).
     * Contrato lido só pela Web (o app mobile não abre a Compra Rápida pública).
     */
    categorias: z.array(
      z
        .object({
          id: z.uuid(),
          nome: z.string(),
          /*
           * Todos os produtos oferecidos HOJE nesta categoria têm disponibilidade semanal (dias
           * específicos): a tela a apresenta como "do dia" ("Pratos do dia — Quinta-feira"). Decidido
           * pelo servidor a partir dos dados do catálogo; opcional (ausente = não).
           */
          doDia: z.boolean().optional(),
        })
        .strict(),
    ),
    produtos: z.array(produtoCompraRapidaSchema),
  })
  .strict();

export type CompraRapidaPublica = z.infer<typeof compraRapidaPublicaSchema>;

/* ---------- Criação ---------- */

/**
 * Só produto e quantidade (sem opções, observação, endereço, troco ou forma de pagamento: é sempre
 * Pix direto, retirada no local). Preço e total são relidos do banco. `idCliente` é a chave de
 * idempotência da tentativa: tocar duas vezes ou repetir após queda de rede devolve o MESMO pedido.
 */
export const itemCompraRapidaEntradaSchema = z
  .object({
    produtoId: z.uuid(),
    quantidade: z.number().int().min(1).max(QUANTIDADE_MAXIMA_POR_ITEM),
  })
  .strict();

export const criarCompraRapidaEntradaSchema = z
  .object({
    idCliente: z.uuid(),
    empresaIdentidadeId: z.uuid(),
    itens: z
      .array(itemCompraRapidaEntradaSchema)
      .min(1, "Escolha ao menos um produto.")
      .max(MAXIMO_ITENS_POR_PEDIDO)
      .refine((itens) => new Set(itens.map((item) => item.produtoId)).size === itens.length, "Cada produto aparece uma vez só."),
    /*
     * IGNORADO: o provedor é sempre escolhido pelo servidor (Central de Pagamentos). Aceito só para a aba
     * aberta na versão anterior da página (que o enviava) não receber "dados inválidos".
     */
    provedorPagamento: idProvedorPagamentoSchema.optional(),
    /*
     * E-mail do comprador, só para o Pix do Mercado Pago (a Orders API exige `payer.email`) e só quando a
     * conta não tem e-mail verificado: a API responde EMAIL_PAGADOR_NECESSARIO e a tela pede. Nunca para o
     * Pix direto. Não altera o cadastro da conta.
     */
    emailPagador: z.string().trim().toLowerCase().max(254).pipe(z.email("E-mail inválido.")).optional(),
  })
  .strict();

export type CriarCompraRapidaEntrada = z.input<typeof criarCompraRapidaEntradaSchema>;

/* ---------- Pedido visto pelo cliente ---------- */

/*
 * Pix da cobrança deste pedido (QR Code e Copia e Cola com o valor do pedido), do provedor escolhido pelo
 * servidor (Pix direto ou Mercado Pago — Central de Pagamentos). `null` = sem cobrança disponível: a tela
 * nunca inventa um código. Campos novos OPCIONAIS (quem não os conhece continua funcionando):
 * - `confirmacaoAutomatica`: o pagamento é confirmado sozinho (Mercado Pago), sem o balcão conferir;
 * - `expiraEm`: depois disso o código não recebe mais (o servidor gera outro se o pedido continuar aberto).
 */
export const cobrancaPixSchema = z
  .object({
    copiaECola: z.string().min(1),
    confirmacaoAutomatica: z.boolean().optional(),
    expiraEm: z.iso.datetime().nullable().optional(),
  })
  .strict();

export type CobrancaPix = z.infer<typeof cobrancaPixSchema>;

export const pedidoCompraRapidaSchema = z
  .object({
    id: z.uuid(),
    numero: z.number().int().positive(),
    status: statusPedidoSchema,
    // null = aguardando a empresa conferir o recebimento. Nunca é "confirmado" antes disso.
    pagamentoConfirmadoEm: z.iso.datetime().nullable(),
    motivoCancelamento: z.string().nullable(),
    totalCentavos: z.number().int().positive(),
    itens: z.array(
      z
        .object({
          nomeProduto: z.string(),
          quantidade: z.number().int().positive(),
          precoUnitarioCentavos: z.number().int().positive(),
          subtotalCentavos: z.number().int().positive(),
        })
        .strict(),
    ),
    empresa: z.object({ identidadeId: z.uuid(), nome: z.string(), nomeUsuario: z.string() }).strict(),
    cobrancaPix: cobrancaPixSchema.nullable(),
    criadoEm: z.iso.datetime(),
    // Pedido SIMULADO do antigo modo demonstração (histórico): nunca tem Pix e não é venda real. Opcional.
    simulado: z.literal(true).optional(),
  })
  .strict();

export type PedidoCompraRapida = z.infer<typeof pedidoCompraRapidaSchema>;

// Os pedidos desta identidade NESTA empresa (os mais recentes): o histórico que a página mostra.
export const LIMITE_PEDIDOS_COMPRA_RAPIDA_LISTA = 10;

export const listaPedidosCompraRapidaSchema = z.object({ pedidos: z.array(pedidoCompraRapidaSchema) }).strict();

export type ListaPedidosCompraRapida = z.infer<typeof listaPedidosCompraRapidaSchema>;

/* ---------- Limites contra abuso (o servidor confere) ---------- */

/*
 * Pedidos AGUARDANDO PAGAMENTO criados há pouco pela mesma identidade: quem tem pedidos demais sem pagar
 * não cria outro até pagar ou a empresa cancelar. Pedido antigo sem pagamento (abandonado) deixa de contar
 * depois da janela, para um esquecimento não travar a próxima compra.
 */
export const MAXIMO_COMPRAS_RAPIDAS_AGUARDANDO = 3;
export const JANELA_COMPRAS_RAPIDAS_AGUARDANDO_MINUTOS = 60;

/* ---------- Apresentação (Web, Mobile e API usam a mesma regra) ---------- */

export type SituacaoCompraRapida = "aguardando_pagamento" | "pagamento_confirmado" | "entregue" | "cancelado";

/** A situação que as pessoas leem: o status operacional junto com o fato do pagamento confirmado. */
export function situacaoCompraRapida(pedido: { status: StatusPedido; pagamentoConfirmadoEm?: string | null | undefined }): SituacaoCompraRapida {
  if (pedido.status === "cancelado") return "cancelado";
  if (pedido.status === "entregue") return "entregue";
  return pedido.pagamentoConfirmadoEm ? "pagamento_confirmado" : "aguardando_pagamento";
}

export const ROTULO_SITUACAO_COMPRA_RAPIDA: Readonly<Record<SituacaoCompraRapida, string>> = {
  aguardando_pagamento: "Aguardando pagamento",
  pagamento_confirmado: "Pagamento confirmado",
  entregue: "Produto entregue",
  cancelado: "Pedido cancelado",
};

// Frase para o CLIENTE: o que fazer agora. Nunca diz "pago" antes da confirmação registrada no servidor.
export const ORIENTACAO_SITUACAO_COMPRA_RAPIDA: Readonly<Record<SituacaoCompraRapida, string>> = {
  aguardando_pagamento: "Após realizar o pagamento, informe o número do pedido no balcão.",
  // Vale para a confirmação manual e para a automática do provedor: não diz QUEM confirmou.
  // Comprovante bancário nunca é exigido: o balcão vê a confirmação no Jaaa. A tela é só um apoio.
  pagamento_confirmado: "Informe o número do seu pedido no balcão para retirar. Se necessário, apresente esta tela de confirmação.",
  entregue: "Pedido entregue. Bom proveito!",
  // Cancelado pelo estabelecimento ou pelo próprio cliente: o motivo, mostrado junto, diz qual.
  cancelado: "Este pedido foi cancelado.",
};

// Motivo gravado quando o PRÓPRIO cliente cancela (o estabelecimento informa o dele).
export const MOTIVO_CANCELAMENTO_PELO_CLIENTE = "Cancelado pelo cliente";

/**
 * O cliente pode cancelar SOZINHO? Só enquanto aguarda pagamento (nada foi pago, nada foi preparado). Pago e
 * ainda não entregue: só o balcão cancela (não há estorno automático). Entregue ou cancelado: nada a fazer.
 * O servidor confere de novo, com o estado real da cobrança.
 */
export function clientePodeCancelar(pedido: { status: StatusPedido; pagamentoConfirmadoEm?: string | null | undefined }): boolean {
  return pedido.status === "recebido" && !pedido.pagamentoConfirmadoEm;
}

// Número falado no balcão ("#0042"): quatro dígitos ajudam a ler em voz alta; acima disso, o número todo.
export function formatarNumeroCompraRapida(numero: number): string {
  return `#${String(numero).padStart(4, "0")}`;
}
