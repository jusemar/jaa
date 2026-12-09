import { clientePodeCancelar, situacaoCompraRapida, type PedidoCompraRapida } from "@jaa/contratos";

/*
 * "MEUS PEDIDOS" da Compra Rápida (barra inferior e folha): regras puras de apresentação. Quem decide se o
 * pedido pode mesmo ser cancelado é o servidor (que confere a cobrança no provedor); aqui só não se oferece
 * um botão que certamente seria recusado.
 */

/** Indicador do ícone "Pedidos": quantos ainda estão em andamento e se algum espera pagamento (tom de atenção). */
export function indicadorDosPedidos(pedidos: readonly PedidoCompraRapida[]): { emAndamento: number; aguardandoPagamento: number } {
  let emAndamento = 0;
  let aguardandoPagamento = 0;
  for (const pedido of pedidos) {
    const situacao = situacaoCompraRapida(pedido);
    if (situacao === "aguardando_pagamento") aguardandoPagamento += 1;
    if (situacao === "aguardando_pagamento" || situacao === "pagamento_confirmado") emAndamento += 1;
  }
  return { emAndamento, aguardandoPagamento };
}

/**
 * A etapa do BALCÃO, separada da situação do pagamento (que tem o seu selo). Só existe para pedido pago e
 * ainda não entregue — antes de pagar não há preparo, e entregue/cancelado já diz tudo no selo.
 */
export function etapaNoBalcao(pedido: PedidoCompraRapida): string | null {
  if (situacaoCompraRapida(pedido) !== "pagamento_confirmado") return null;
  if (pedido.status === "em_preparacao") return "Em preparação";
  if (pedido.status === "pronto") return "Pronto para retirar";
  return "Aguardando retirada no balcão";
}

export type AcaoDeCancelamento = "cancelar" | "falar-com-o-balcao" | "nenhuma";

/**
 * O que a pessoa pode fazer para cancelar: aguardando pagamento → cancelar aqui (com confirmação); pago e
 * ainda não entregue → falar com o balcão (não há estorno automático, então nada de botão que aparente
 * devolver o dinheiro); entregue ou cancelado → nada.
 */
export function acaoDeCancelamento(pedido: PedidoCompraRapida): AcaoDeCancelamento {
  if (clientePodeCancelar(pedido) && !pedido.simulado) return "cancelar";
  return situacaoCompraRapida(pedido) === "pagamento_confirmado" ? "falar-com-o-balcao" : "nenhuma";
}

/** "2 itens" / "1 item": a soma das quantidades do pedido. */
export function quantidadeDeItens(pedido: Pick<PedidoCompraRapida, "itens">): string {
  const total = pedido.itens.reduce((soma, item) => soma + item.quantidade, 0);
  return `${total} ${total === 1 ? "item" : "itens"}`;
}
