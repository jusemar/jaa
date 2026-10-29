import type { ModalidadePedido } from "@jaa/contratos";
import type { FreteEntrega } from "./frete-entrega";

/*
 * MODALIDADE no checkout — regras de TELA (o servidor decide de novo ao criar o pedido):
 * - uma modalidade só: ela já vem escolhida, sem pergunta desnecessária;
 * - duas: "Como você quer receber?" ANTES de endereço e taxa; nada vem marcado;
 * - nenhuma: a empresa não recebe pedidos pelo Jaaa (só vitrine).
 * Cópia no app em apps/mobile/src/features/carrinho/lib/modalidade-checkout.ts: os apps não importam
 * código um do outro — mudou aqui, muda lá.
 */

export function perguntarModalidade(modalidades: readonly ModalidadePedido[]): boolean {
  return modalidades.length > 1;
}

/** A modalidade valendo depois de as opções da empresa chegarem (ou mudarem). */
export function modalidadeVigente(modalidades: readonly ModalidadePedido[] | null, escolhida: ModalidadePedido | null): ModalidadePedido | null {
  if (!modalidades) return escolhida;
  if (modalidades.length === 1) return modalidades[0] ?? null;
  return escolhida && modalidades.includes(escolhida) ? escolhida : null;
}

export const OPCOES_MODALIDADE: readonly { modalidade: ModalidadePedido; titulo: string; descricao: string }[] = [
  { modalidade: "entrega", titulo: "Entrega", descricao: "Receber no endereço" },
  { modalidade: "retirada", titulo: "Retirada", descricao: "Retirar no estabelecimento" },
];

/**
 * A linha de "taxa" e o total. Na RETIRADA não existe entrega — logo não existe taxa nem "grátis":
 * a linha diz "Retirada no local" e o total é o subtotal.
 */
export function fechamentoDoPedido(
  modalidade: ModalidadePedido | null,
  subtotalCentavos: number,
  frete: FreteEntrega,
): { rotuloLinha: string; valorLinha: "frete" | null; totalCentavos: number | null } {
  if (modalidade === "retirada") return { rotuloLinha: "Retirada no local", valorLinha: null, totalCentavos: subtotalCentavos };
  if (modalidade === null) return { rotuloLinha: "Taxa de entrega", valorLinha: null, totalCentavos: null };
  return { rotuloLinha: "Taxa de entrega", valorLinha: "frete", totalCentavos: frete.estado === "atendido" ? subtotalCentavos + frete.freteCentavos : null };
}

// Títulos que mudam com a modalidade (aba do painel e momento do pagamento).
export function rotuloAbaRecebimento(modalidade: ModalidadePedido | null): string {
  return modalidade === "retirada" ? "Retirada e pagamento" : modalidade === "entrega" ? "Entrega e pagamento" : "Recebimento e pagamento";
}

// O pagamento é presencial: na entrega ou no balcão. Antes da escolha, só "Pagamento".
export function tituloDoPagamento(modalidade: ModalidadePedido | null): string {
  return modalidade === "retirada" ? "Pagamento na retirada" : modalidade === "entrega" ? "Pagamento na entrega" : "Pagamento";
}
