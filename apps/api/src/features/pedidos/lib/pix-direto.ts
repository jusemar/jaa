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
 * - `cobranca`: o Pix Copia e Cola (de onde sai também o QR Code) deste pedido, ou null;
 * - `liberadoPara`: o Pix direto está LIBERADO para esta empresa (mesmo antes de ela cadastrar a chave)?
 *   Só serve para a área de configuração orientar quem administra.
 *
 * Confirmar o recebimento do Pix direto continua sendo da EMPRESA, à mão.
 *
 * Com a Central de Pagamentos (`features/pagamentos/casos-de-uso/recebimento-compra-rapida.ts`) a MESMA
 * fronteira passa a juntar os provedores ativos (Pix direto e Mercado Pago, este com confirmação
 * automática): `empresaRecebe` = algum provedor pronto; `cobranca` = o Pix do provedor DESTE pedido
 * (o provedor é escolhido pelo SERVIDOR na primeira cobrança; depois o pedido fica preso a ele);
 * `exigeEmailPagador` = a compra vai pelo
 * Mercado Pago e o comprador ainda não tem e-mail verdadeiro (a Orders API exige `payer.email`; o Pix
 * direto nunca pede e-mail). `emailPagador` = o informado na compra (só a primeira cobrança usa).
 */
export interface PixDireto {
  empresaRecebe(empresaId: string): Promise<boolean>;
  cobranca(pedido: {
    empresaId: string;
    pedidoId: string;
    numero: number;
    totalCentavos: number;
    emailPagador?: string | undefined;
  }): Promise<CobrancaPix | null>;
  liberadoPara(empresaId: string): boolean;
  exigeEmailPagador?(compra: { empresaId: string; usuarioId: string; emailPagador?: string | undefined }): Promise<boolean>;
  /*
   * O CLIENTE quer cancelar: encerra a cobrança em aberto do pedido no provedor antes (Mercado Pago: consulta e
   * cancela a order). `livre` = pode cancelar; `paga` = o pagamento entrou; `aguarde` = não deu para garantir.
   * Ausente (só o Pix direto): não há cobrança externa a encerrar.
   */
  encerrarCobranca?(pedido: { empresaId: string; pedidoId: string }): Promise<"livre" | "paga" | "aguarde">;
}

// Padrão (e PRODUÇÃO até a liberação aprovada): Pix direto desligado = Compra Rápida fechada ao público.
export const pixDiretoIndisponivel: PixDireto = {
  empresaRecebe: async () => false,
  cobranca: async () => null,
  liberadoPara: () => false,
};

/*
 * LIBERAÇÃO GRADUAL (`COMPRA_RAPIDA_PIX_EMPRESAS`): com a lista preenchida, só as empresas listadas usam o
 * Pix direto (e abrem a Compra Rápida); as demais continuam fechadas, mesmo com a chave cadastrada.
 * Lista vazia = todas as empresas elegíveis — a liberação geral é tirar a lista, sem mudar código.
 */
export function somenteParaEmpresas(base: PixDireto, empresaIds: readonly string[]): PixDireto {
  if (empresaIds.length === 0) return base;
  const liberadas = new Set(empresaIds);
  return {
    empresaRecebe: async (empresaId) => liberadas.has(empresaId) && base.empresaRecebe(empresaId),
    cobranca: async (pedido) => (liberadas.has(pedido.empresaId) ? base.cobranca(pedido) : null),
    liberadoPara: (empresaId) => liberadas.has(empresaId) && base.liberadoPara(empresaId),
  };
}
