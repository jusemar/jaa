import type { CapacidadeProvedorPagamento, IdProvedorPagamento, SituacaoConexaoPagamento, TipoConexaoPagamento } from "@jaa/contratos";

/*
 * QUEM RECEBE. Hoje só empresas; o tipo é do módulo (não de pedidos nem de empresas) para que, no futuro,
 * profissionais autônomos e agendamentos entrem como outra variante sem mudar a Central (docs/pagamentos.md,
 * decisão 1). Quem chama já autorizou o acesso a este recebedor.
 */
export type RecebedorPagamento = { tipo: "empresa"; empresaId: string };

export interface ConexaoDoRecebedor {
  situacao: SituacaoConexaoPagamento;
  atualizadaEm: Date | null;
}

/*
 * ADAPTADOR DE PROVEDOR. Cada provedor é independente: incluir, remover ou atualizar um não mexe nos
 * outros nem nos domínios consumidores. As operações financeiras (cobrar, consultar, webhook, cancelar,
 * estornar) entram aqui com a etapa que as usa, sempre atrás de uma capacidade declarada.
 */
export interface ProvedorPagamento {
  readonly id: IdProvedorPagamento;
  readonly nome: string;
  readonly descricao: string;
  readonly capacidades: readonly CapacidadeProvedorPagamento[];
  readonly tipoConexao: TipoConexaoPagamento;
  /** O provedor existe PARA este recebedor? Não disponível = invisível na Central. */
  disponivelPara(recebedor: RecebedorPagamento): Promise<boolean>;
  /** Liberação gradual: disponível e configurado, mas ainda sem poder receber nas vendas. */
  liberadoParaUso(recebedor: RecebedorPagamento): boolean;
  /** A ativação individual: o recebedor já ligou a conta dele a este provedor? */
  conexao(recebedor: RecebedorPagamento): Promise<ConexaoDoRecebedor>;
}
