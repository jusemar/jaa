import * as z from "zod";

/*
 * CENTRAL DE PAGAMENTOS — contratos públicos do módulo (docs/pagamentos.md).
 *
 * A Web desenha o que o SERVIDOR devolve: não existe lista fixa de provedores na interface. Um provedor
 * só entra nestas enumerações quando o adaptador dele existe e foi liberado — provedor planejado não
 * aparece em lugar nenhum (nem como "em breve"). Acrescentar um valor aqui é sempre aditivo.
 */

/*
 * Provedores IMPLEMENTADOS (em sincronia com o enum `provedor_pagamento`, 0086). Os planejados (Efí,
 * Asaas…) entram só com o adaptador pronto. Estar aqui não basta para aparecer: o servidor só devolve o
 * provedor registrado e disponível para a empresa (o Mercado Pago, por exemplo, só com as credenciais
 * da aplicação configuradas e fora de produção nesta etapa).
 */
export const IDS_PROVEDOR_PAGAMENTO = ["pix_direto", "mercado_pago"] as const;
export const idProvedorPagamentoSchema = z.enum(IDS_PROVEDOR_PAGAMENTO);
export type IdProvedorPagamento = z.infer<typeof idProvedorPagamentoSchema>;

// Nome do provedor para QUEM ADMINISTRA (pedidos, Central). O cliente que paga nunca escolhe provedor.
export const NOME_PROVEDOR_PAGAMENTO: Readonly<Record<IdProvedorPagamento, string>> = {
  pix_direto: "Pix direto",
  mercado_pago: "Mercado Pago",
};

/*
 * O que um provedor FAZ, declarado explicitamente: nem todo provedor suporta tudo, e quem consome
 * pergunta pela capacidade em vez de comparar o id do provedor.
 */
export const CAPACIDADES_PROVEDOR_PAGAMENTO = ["pix", "qr_code", "copia_e_cola", "confirmacao_manual", "confirmacao_automatica"] as const;
export const capacidadeProvedorPagamentoSchema = z.enum(CAPACIDADES_PROVEDOR_PAGAMENTO);
export type CapacidadeProvedorPagamento = z.infer<typeof capacidadeProvedorPagamentoSchema>;

export const ROTULO_CAPACIDADE_PROVEDOR_PAGAMENTO: Readonly<Record<CapacidadeProvedorPagamento, string>> = {
  pix: "Pix",
  qr_code: "QR Code",
  copia_e_cola: "Pix Copia e Cola",
  confirmacao_manual: "Confirmação manual",
  confirmacao_automatica: "Confirmação automática",
};

/*
 * COMO a empresa liga o provedor à conta dela. A Web conhece TIPOS de conexão, não provedores: um
 * provedor novo com um tipo já conhecido aparece sem mudar a Central. `chave_pix`: a chave Pix própria
 * (formulário do Pix direto); `oauth`: a empresa autoriza o Jaaa na conta dela no provedor.
 */
export const TIPOS_CONEXAO_PAGAMENTO = ["chave_pix", "oauth"] as const;
export const tipoConexaoPagamentoSchema = z.enum(TIPOS_CONEXAO_PAGAMENTO);
export type TipoConexaoPagamento = z.infer<typeof tipoConexaoPagamentoSchema>;

/*
 * CONFIGURAÇÃO individual (a empresa ligou a conta dela?), separada da disponibilidade do provedor no
 * sistema e de estar ATIVO. `expirada`: a autorização venceu e não pôde ser renovada; `revogada`: a empresa
 * desfez a autorização no provedor. Nas duas é preciso reconectar.
 */
export const SITUACOES_CONEXAO_PAGAMENTO = ["nao_configurada", "configurada", "expirada", "revogada"] as const;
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
    // A empresa deixou o provedor ATIVO? Desativado não é usado nas vendas, mas a configuração continua.
    ativo: z.boolean(),
    // Uma frase curta, decidida no servidor, quando há algo a fazer ou a saber (null = nada).
    aviso: z.string().nullable(),
    conexao: z
      .object({
        situacao: situacaoConexaoPagamentoSchema,
        atualizadaEm: z.iso.datetime().nullable(),
        // Conexão OAuth: credencial do ambiente de TESTE do provedor? (null = não se aplica / sem conexão)
        modoTeste: z.boolean().nullable(),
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

// Ativar ou desativar um provedor nesta empresa (a configuração dele é preservada).
export const alterarAtivacaoProvedorEntradaSchema = z.object({ ativo: z.boolean() }).strict();
export type AlterarAtivacaoProvedorEntrada = z.infer<typeof alterarAtivacaoProvedorEntradaSchema>;

export const ativacaoProvedorSchema = z.object({ provedor: idProvedorPagamentoSchema, ativo: z.boolean() }).strict();
export type AtivacaoProvedor = z.infer<typeof ativacaoProvedorSchema>;

// Início da conexão OAuth: o endereço do provedor para a empresa autorizar (aberto numa aba nova).
export const conexaoOauthIniciadaSchema = z.object({ urlAutorizacao: z.url() }).strict();
export type ConexaoOauthIniciada = z.infer<typeof conexaoOauthIniciadaSchema>;
