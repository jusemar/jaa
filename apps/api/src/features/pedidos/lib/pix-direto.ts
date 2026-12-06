import type { CobrancaPix } from "@jaa/contratos";

/*
 * FRONTEIRA COM O PIX DIRETO (implementação: `features/pix/lib/pix-direto-banco.ts`).
 *
 * A Compra Rápida não gera BR Code, não guarda chave Pix nem decide TxId: tudo isso é do módulo de Pix
 * direto (Pix estático do Banco Central, valor do pedido, TxId individual ligado ao número do pedido,
 * sem gateway, sem API bancária, sem o dinheiro passar pelo Jaa). Aqui fica só o que a Compra Rápida
 * PRECISA dele, para não existir uma segunda estrutura de Pix:
 *
 * - `empresaRecebe`: a empresa tem o Pix direto pronto para receber? Sem isso a Compra Rápida dela não
 *   abre ao público (o link segue o caminho de sempre) e a criação do pedido é recusada;
 * - `cobranca`: o Pix Copia e Cola (de onde sai também o QR Code) deste pedido, ou null.
 *
 * Confirmar o recebimento continua sendo da EMPRESA, à mão: nada aqui confirma pagamento.
 */
export interface PixDireto {
  empresaRecebe(empresaId: string): Promise<boolean>;
  cobranca(pedido: { empresaId: string; pedidoId: string; numero: number; totalCentavos: number }): Promise<CobrancaPix | null>;
  /** Estabelecimento de demonstração: Compra Rápida aberta SEM Pix (pagamento simulado). */
  demonstracao(empresaId: string): boolean;
}

// Padrão (e PRODUÇÃO até a liberação aprovada): Pix direto desligado = Compra Rápida fechada ao público.
export const pixDiretoIndisponivel: PixDireto = {
  empresaRecebe: async () => false,
  cobranca: async () => null,
  demonstracao: () => false,
};

/*
 * DEMONSTRAÇÕES COMERCIAIS (`COMPRA_RAPIDA_DEMONSTRACOES`): só as empresas listadas abrem a Compra
 * Rápida sem chave Pix e NUNCA recebem cobrança (nenhum BR Code é gerado nem congelado). As demais
 * seguem o Pix direto de base — em produção, indisponível. A confirmação continua manual da empresa.
 */
export function comDemonstracoes(base: PixDireto, empresaIds: readonly string[]): PixDireto {
  if (empresaIds.length === 0) return base;
  const demonstracoes = new Set(empresaIds);
  return {
    empresaRecebe: async (empresaId) => demonstracoes.has(empresaId) || base.empresaRecebe(empresaId),
    cobranca: async (pedido) => (demonstracoes.has(pedido.empresaId) ? null : base.cobranca(pedido)),
    demonstracao: (empresaId) => demonstracoes.has(empresaId),
  };
}
