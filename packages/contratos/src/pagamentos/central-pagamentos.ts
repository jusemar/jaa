import * as z from "zod";

/*
 * CENTRAL DE PAGAMENTOS — contratos públicos do módulo (docs/pagamentos.md).
 *
 * A Web desenha o que o SERVIDOR devolve: não existe lista fixa de provedores na interface. Um provedor
 * só entra nestas enumerações quando o adaptador dele existe e foi liberado — provedor planejado não
 * aparece em lugar nenhum (nem como "em breve"). Acrescentar um valor aqui é sempre aditivo.
 */

// Provedores IMPLEMENTADOS. Os planejados (Mercado Pago, Efí, Asaas…) entram só com o adaptador pronto.
export const IDS_PROVEDOR_PAGAMENTO = ["pix_direto"] as const;
export const idProvedorPagamentoSchema = z.enum(IDS_PROVEDOR_PAGAMENTO);
export type IdProvedorPagamento = z.infer<typeof idProvedorPagamentoSchema>;

/*
 * O que um provedor FAZ, declarado explicitamente: nem todo provedor suporta tudo, e quem consome
 * pergunta pela capacidade em vez de comparar o id do provedor.
 */
export const CAPACIDADES_PROVEDOR_PAGAMENTO = ["pix", "qr_code", "copia_e_cola", "confirmacao_manual"] as const;
export const capacidadeProvedorPagamentoSchema = z.enum(CAPACIDADES_PROVEDOR_PAGAMENTO);
export type CapacidadeProvedorPagamento = z.infer<typeof capacidadeProvedorPagamentoSchema>;

export const ROTULO_CAPACIDADE_PROVEDOR_PAGAMENTO: Readonly<Record<CapacidadeProvedorPagamento, string>> = {
  pix: "Pix",
  qr_code: "QR Code",
  copia_e_cola: "Pix Copia e Cola",
  confirmacao_manual: "Confirmação manual",
};

/*
 * COMO a empresa liga o provedor à conta dela. A Web conhece TIPOS de conexão, não provedores: um
 * provedor novo com um tipo já conhecido aparece sem mudar a Central. `chave_pix`: a chave Pix própria
 * (formulário do Pix direto).
 */
export const TIPOS_CONEXAO_PAGAMENTO = ["chave_pix"] as const;
export const tipoConexaoPagamentoSchema = z.enum(TIPOS_CONEXAO_PAGAMENTO);
export type TipoConexaoPagamento = z.infer<typeof tipoConexaoPagamentoSchema>;

// A ATIVAÇÃO individual (a empresa configurou?), separada da disponibilidade global do provedor.
export const SITUACOES_CONEXAO_PAGAMENTO = ["nao_configurada", "configurada"] as const;
export const situacaoConexaoPagamentoSchema = z.enum(SITUACOES_CONEXAO_PAGAMENTO);
export type SituacaoConexaoPagamento = z.infer<typeof situacaoConexaoPagamentoSchema>;

export const provedorPagamentoDisponivelSchema = z
  .object({
    id: idProvedorPagamentoSchema,
    nome: z.string().min(1),
    descricao: z.string().min(1),
    capacidades: z.array(capacidadeProvedorPagamentoSchema),
    tipoConexao: tipoConexaoPagamentoSchema,
    /*
     * Já pode ser usado nas vendas desta empresa? Liberação gradual decidida no servidor (ex.: Pix direto
     * por `COMPRA_RAPIDA_PIX_EMPRESAS`). Disponível e configurado, mas sem liberação, não recebe ainda.
     */
    liberadoParaUso: z.boolean(),
    conexao: z
      .object({
        situacao: situacaoConexaoPagamentoSchema,
        atualizadaEm: z.iso.datetime().nullable(),
      })
      .strict(),
  })
  .strict();

export type ProvedorPagamentoDisponivel = z.infer<typeof provedorPagamentoDisponivelSchema>;

// Só os provedores DISPONÍVEIS para esta empresa; lista vazia = a Central não aparece.
export const centralPagamentosSchema = z
  .object({
    provedores: z.array(provedorPagamentoDisponivelSchema),
  })
  .strict();

export type CentralPagamentos = z.infer<typeof centralPagamentosSchema>;
