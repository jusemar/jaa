import * as z from "zod";
import type { ModalidadePedido } from "../empresas/tipos-empresa.ts";

/*
 * MÁQUINA DE ESTADOS do Pedido Jaa, compartilhada por API e clientes.
 * O servidor é quem decide e valida; o cliente usa isto só para EXIBIR (próxima ação, timeline).
 * Ninguém — nem cliente, nem empresa — envia um status arbitrário: a transição é sempre conferida.
 */

export const statusPedidoSchema = z.enum([
  "recebido",
  "confirmado",
  "em_preparacao",
  "pronto",
  "saiu_para_entrega",
  "em_rota",
  "entregue",
  // Terminal alternativo: o pedido não será atendido (decisão da empresa, com motivo).
  "cancelado",
]);

export type StatusPedido = z.infer<typeof statusPedidoSchema>;

export const ROTULO_STATUS_PEDIDO: Record<StatusPedido, string> = {
  recebido: "Pedido recebido",
  confirmado: "Confirmado (legado)",
  em_preparacao: "Em preparação",
  pronto: "Pronto",
  saiu_para_entrega: "Saiu para entrega",
  em_rota: "Saiu para entrega",
  entregue: "Entregue",
  cancelado: "Pedido cancelado",
};

// Caminho normal, em ordem. Cancelado não entra: é desvio terminal, não etapa do fluxo.
export const FLUXO_STATUS_PEDIDO = ["recebido", "em_preparacao", "pronto", "saiu_para_entrega", "entregue"] as const satisfies readonly StatusPedido[];

// Um passo por vez: nada de saltar (recebido → entregue) nem regredir (em_rota → em_preparacao).
const PROXIMO_STATUS: Record<StatusPedido, StatusPedido | null> = {
  recebido: "em_preparacao",
  confirmado: "em_preparacao",
  em_preparacao: "pronto",
  pronto: "saiu_para_entrega",
  saiu_para_entrega: "entregue",
  em_rota: "entregue",
  entregue: null,
  cancelado: null,
};

// Rótulo da ÚNICA ação de avanço disponível em cada estado (a interface nunca mostra sete botões).
export const ROTULO_ACAO_AVANCAR: Record<StatusPedido, string | null> = {
  recebido: "Iniciar preparação",
  confirmado: "Iniciar preparação",
  em_preparacao: "Marcar como pronto",
  // A saída para entrega é ação do entregador na rota já liberada, não um clique no pedido.
  pronto: null,
  saiu_para_entrega: "Marcar como entregue",
  em_rota: "Marcar como entregue",
  entregue: null,
  cancelado: null,
};

/*
 * RETIRADA usa os MESMOS status, sem as etapas de rua: recebido → em_preparacao → pronto → entregue.
 * "entregue" é o fim normal das duas modalidades (o pedido chegou às mãos do cliente); na retirada ele
 * é exibido como "Retirado". Modalidade ≠ status: a modalidade não muda, o status anda.
 */
export const FLUXO_STATUS_RETIRADA = ["recebido", "em_preparacao", "pronto", "entregue"] as const satisfies readonly StatusPedido[];

/*
 * COMPRA RÁPIDA (origem `compra_rapida`, sempre retirada): recebido → entregue, sem preparação nem
 * "pronto". O PAGAMENTO é situação separada (`pagamentoConfirmadoEm`), não status: "Aguardando
 * pagamento" e "Pagamento confirmado" são o mesmo status `recebido`. Entregar exige o pagamento
 * confirmado — o servidor confere, e o banco também (CHECK `pedidos_compra_rapida_entregue_pago`).
 * O fluxo dos pedidos da conversa (restaurantes, delivery, retirada comum) não muda.
 */
export const FLUXO_STATUS_COMPRA_RAPIDA = ["recebido", "entregue"] as const satisfies readonly StatusPedido[];

// Origem do pedido como a máquina de estados a enxerga (o enum completo vive em pedido.ts).
export type OrigemDoFluxo = "conversa" | "compra_rapida";

export function fluxoStatusPedido(modalidade: ModalidadePedido = "entrega", origem: OrigemDoFluxo = "conversa"): readonly StatusPedido[] {
  if (origem === "compra_rapida") return FLUXO_STATUS_COMPRA_RAPIDA;
  return modalidade === "retirada" ? FLUXO_STATUS_RETIRADA : FLUXO_STATUS_PEDIDO;
}

const PROXIMO_STATUS_RETIRADA: Record<StatusPedido, StatusPedido | null> = {
  ...PROXIMO_STATUS,
  pronto: "entregue",
  // Etapas de rua não existem na retirada: um pedido de retirada nunca chega a elas.
  saiu_para_entrega: null,
  em_rota: null,
};

export function proximoStatusPedido(status: StatusPedido, modalidade: ModalidadePedido = "entrega", origem: OrigemDoFluxo = "conversa"): StatusPedido | null {
  if (origem === "compra_rapida") return status === "recebido" ? "entregue" : null;
  return (modalidade === "retirada" ? PROXIMO_STATUS_RETIRADA : PROXIMO_STATUS)[status];
}

// A ação de avanço de cada estado, conforme a modalidade (na retirada, a EMPRESA marca a retirada).
export function rotuloAcaoAvancar(status: StatusPedido, modalidade: ModalidadePedido = "entrega", origem: OrigemDoFluxo = "conversa"): string | null {
  if (origem === "compra_rapida") return status === "recebido" ? "Entregar pedido" : null;
  if (modalidade === "retirada") return status === "pronto" ? "Marcar como retirado" : status === "saiu_para_entrega" || status === "em_rota" ? null : ROTULO_ACAO_AVANCAR[status];
  return ROTULO_ACAO_AVANCAR[status];
}

const ROTULOS_RETIRADA: Partial<Record<StatusPedido, string>> = { pronto: "Pronto para retirada", entregue: "Retirado" };

// Rótulo do status para a EMPRESA, conforme a modalidade.
export function rotuloStatusPedido(status: StatusPedido, modalidade: ModalidadePedido = "entrega"): string {
  return (modalidade === "retirada" ? ROTULOS_RETIRADA[status] : undefined) ?? ROTULO_STATUS_PEDIDO[status];
}

// Rótulo do status para o CLIENTE, conforme a modalidade.
export function rotuloStatusPedidoCliente(status: StatusPedido, modalidade: ModalidadePedido = "entrega"): string {
  return (modalidade === "retirada" ? ROTULOS_RETIRADA[status] : undefined) ?? ROTULO_STATUS_PEDIDO_CLIENTE[status];
}

const EXPLICACAO_RETIRADA: Partial<Record<StatusPedido, string>> = {
  pronto: "Seu pedido está pronto. Você já pode retirar no local.",
  entregue: "Pedido retirado. Bom proveito!",
};

export function explicacaoStatusPedidoCliente(status: StatusPedido, modalidade: ModalidadePedido = "entrega"): string {
  return (modalidade === "retirada" ? EXPLICACAO_RETIRADA[status] : undefined) ?? EXPLICACAO_STATUS_PEDIDO_CLIENTE[status];
}

// Nome da modalidade como as pessoas leem (cartão, lista e detalhe do pedido).
export const ROTULO_MODALIDADE_PEDIDO: Record<ModalidadePedido, string> = { entrega: "Entrega", retirada: "Retirada no local" };

// Na visão do cliente, PRONTO significa que o pedido já espera a retirada física pelo entregador.
export const ROTULO_STATUS_PEDIDO_CLIENTE: Record<StatusPedido, string> = {
  ...ROTULO_STATUS_PEDIDO,
  confirmado: "Pedido recebido",
  pronto: "Aguardando coleta",
};

/**
 * Frase curta que acompanha o status no acompanhamento do CLIENTE: diz o que está acontecendo agora,
 * sem prometer prazo (não existe ETA). Só apresentação — a máquina de estados não muda.
 */
export const EXPLICACAO_STATUS_PEDIDO_CLIENTE: Record<StatusPedido, string> = {
  recebido: "A empresa recebeu seu pedido e já vai começar a preparar.",
  confirmado: "A empresa recebeu seu pedido e já vai começar a preparar.",
  em_preparacao: "Seu pedido está sendo preparado.",
  pronto: "Seu pedido está separado e aguardando o entregador.",
  saiu_para_entrega: "Seu pedido saiu para entrega.",
  em_rota: "Seu pedido saiu para entrega.",
  entregue: "Pedido entregue. Bom proveito!",
  cancelado: "Este pedido foi cancelado pela empresa.",
};

// Terminais: não avançam, não regridem, não cancelam.
export function statusPedidoTerminal(status: StatusPedido): boolean {
  return status === "entregue" || status === "cancelado";
}

// Só a empresa cancela, e só enquanto o pedido não terminou (entregue não cancela; cancelado não repete).
export function podeCancelarPedido(status: StatusPedido): boolean {
  return !statusPedidoTerminal(status);
}

export const MOTIVO_CANCELAMENTO_TAMANHO_MAXIMO = 200;

// Motivos sugeridos na interface; texto livre curto continua permitido (sem catálogo de motivos).
export const MOTIVOS_CANCELAMENTO_SUGERIDOS = [
  "Produto indisponível",
  "Loja impossibilitada de atender",
  "Pedido duplicado",
] as const;

// Compra Rápida: o caso comum é o pedido ABANDONADO (o Pix não chegou). Cancelar preserva o histórico.
export const MOTIVOS_CANCELAMENTO_COMPRA_RAPIDA = ["Pagamento não identificado", "Cliente desistiu", "Produto indisponível", "Pedido duplicado"] as const;

export const motivoCancelamentoSchema = z.string().trim().min(3, "Informe o motivo do cancelamento.").max(MOTIVO_CANCELAMENTO_TAMANHO_MAXIMO);

// Um evento REAL do pedido: só entra no histórico quando acontece (nunca eventos futuros).
export const eventoStatusPedidoSchema = z.object({
  id: z.uuid(),
  status: statusPedidoSchema,
  ocorridoEm: z.iso.datetime(),
  // Só no cancelamento. Nunca expõe quem operou: a empresa é a entidade visível ao cliente.
  motivo: z.string().nullable(),
});

export type EventoStatusPedido = z.infer<typeof eventoStatusPedidoSchema>;

export type EtapaTimelinePedido = { status: StatusPedido; situacao: "concluida" | "atual" | "futura"; ocorridoEm: string | null };

/**
 * Timeline exibida: etapas concluídas (com o horário REAL do histórico), a atual e as futuras
 * (derivadas da máquina de estados só para visualização — não existem como registro).
 * Pedido cancelado não segue desenhando o fluxo: mostra o que aconteceu e encerra em "Pedido cancelado".
 */
export function montarTimelinePedido(
  status: StatusPedido,
  historico: EventoStatusPedido[],
  modalidade: ModalidadePedido = "entrega",
  origem: OrigemDoFluxo = "conversa",
): EtapaTimelinePedido[] {
  const fluxo = fluxoStatusPedido(modalidade, origem);
  const statusVisual = status === "confirmado" ? "recebido" : status === "em_rota" ? "saiu_para_entrega" : status;
  const ocorridoPorStatus = new Map<StatusPedido, string>();
  for (const evento of historico) {
    // Eventos das etapas removidas continuam legíveis, mas são incorporados à etapa equivalente.
    const etapa = evento.status === "confirmado" ? "recebido" : evento.status === "em_rota" ? "saiu_para_entrega" : evento.status;
    ocorridoPorStatus.set(etapa, evento.ocorridoEm);
  }
  const concluidas = fluxo.filter((etapa) => ocorridoPorStatus.has(etapa)).map(
    (etapa): EtapaTimelinePedido => ({ status: etapa, situacao: etapa === statusVisual ? "atual" : "concluida", ocorridoEm: ocorridoPorStatus.get(etapa) ?? null }),
  );

  if (status === "cancelado") {
    return [...concluidas, { status: "cancelado", situacao: "atual", ocorridoEm: ocorridoPorStatus.get("cancelado") ?? null }];
  }

  const posicaoAtual = fluxo.indexOf(statusVisual);
  const futuras = fluxo.slice(posicaoAtual + 1).map((etapa): EtapaTimelinePedido => ({ status: etapa, situacao: "futura", ocorridoEm: null }));
  return [...concluidas, ...futuras];
}

/**
 * Linha do tempo do ACOMPANHAMENTO DO CLIENTE. É a mesma de `montarTimelinePedido`; a diferença é só
 * enquanto o histórico ainda não chegou (o resumo do pedido já diz o status, o detalhe ainda está
 * sendo lido): as etapas são derivadas do status atual, SEM horário — nenhum horário é inventado.
 */
export function montarTimelineAcompanhamento(
  status: StatusPedido,
  historico: EventoStatusPedido[],
  modalidade: ModalidadePedido = "entrega",
  origem: OrigemDoFluxo = "conversa",
): EtapaTimelinePedido[] {
  const fluxo = fluxoStatusPedido(modalidade, origem);
  const etapas = montarTimelinePedido(status, historico, modalidade, origem);
  if (status === "cancelado" || etapas.some((etapa) => etapa.situacao === "atual")) return etapas;
  const statusVisual = status === "confirmado" ? "recebido" : status === "em_rota" ? "saiu_para_entrega" : status;
  const posicaoAtual = fluxo.indexOf(statusVisual);
  const ocorrido = new Map(etapas.map((etapa) => [etapa.status, etapa.ocorridoEm]));
  return fluxo.map((etapa, indice): EtapaTimelinePedido => ({
    status: etapa,
    situacao: indice < posicaoAtual ? "concluida" : indice === posicaoAtual ? "atual" : "futura",
    ocorridoEm: indice <= posicaoAtual ? (ocorrido.get(etapa) ?? null) : null,
  }));
}
