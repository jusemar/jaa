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
  // Conexão OAuth com credencial do ambiente de TESTE do provedor (null = não se aplica).
  modoTeste: boolean | null;
}

// O que o recebedor vê do provedor, já calculado — base para o aviso curto de cada adaptador.
export interface EstadoNoRecebedor {
  liberadoParaUso: boolean;
  ativo: boolean;
  conexao: ConexaoDoRecebedor;
}

// Credenciais devolvidas pelo provedor ao concluir o OAuth (vão CIFRADAS para o banco, nunca ao cliente).
export interface CredenciaisOauth {
  contaExternaId: string;
  accessToken: string;
  refreshToken: string | null;
  escopo: string | null;
  modoTeste: boolean;
  expiraEm: Date | null;
}

/*
 * CONEXÃO OAUTH do provedor (só os de `tipoConexao: "oauth"`). O `state` e o PKCE são do módulo (gerados,
 * guardados e conferidos em `casos-de-uso/conexao-oauth.ts`); o adaptador só monta a URL e troca o código.
 */
export interface OauthDoProvedor {
  urlAutorizacao(parametros: { estado: string; codeChallenge: string }): string;
  trocarCodigo(parametros: { codigo: string; codeVerifier: string }): Promise<CredenciaisOauth>;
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
  /** A configuração individual: o recebedor já ligou a conta dele a este provedor? */
  conexao(recebedor: RecebedorPagamento): Promise<ConexaoDoRecebedor>;
  /** Uma frase curta quando há algo a fazer ou a saber; null = nada a dizer. */
  aviso(estado: EstadoNoRecebedor): string | null;
  /** Presente só nos provedores conectados por OAuth. */
  readonly oauth?: OauthDoProvedor;
}
