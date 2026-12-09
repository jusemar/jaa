import type { Banco } from "@jaa/banco";
import type { CentralPagamentos, ProvedorPagamentoDisponivel } from "@jaa/contratos";
import { autorizarEmpresa } from "../../empresas/lib/autorizacao-empresas.js";
import type { EstadoNoRecebedor, RecebedorPagamento } from "../provedores/provedor.js";
import { provedorEstaAtivo } from "../repositorios/repositorio-pagamentos.js";
import type { RegistroProvedoresPagamento } from "../registro-provedores.js";

/*
 * O que a Central mostra para esta empresa: conta da sessão → permissão `ver-pagamentos` (sem acesso = null,
 * a rota responde 404) → só os provedores do registro DISPONÍVEIS para ela, com a situação da conexão.
 * Nenhum dado da conta no provedor (chave, token, identificador) sai daqui.
 */
export async function consultarCentralPagamentos(
  { banco, provedoresPagamento }: { banco: Banco; provedoresPagamento: RegistroProvedoresPagamento },
  usuarioId: string,
  empresaId: string,
): Promise<CentralPagamentos | null> {
  if (!(await autorizarEmpresa(banco, usuarioId, empresaId, "ver-pagamentos"))) return null;
  const recebedor: RecebedorPagamento = { tipo: "empresa", empresaId };
  const itens = await Promise.all(
    provedoresPagamento.listar().map(async (provedor): Promise<ProvedorPagamentoDisponivel | null> => {
      if (!(await provedor.disponivelPara(recebedor))) return null;
      const [conexao, ativo] = await Promise.all([provedor.conexao(recebedor), provedorEstaAtivo(banco, empresaId, provedor.id)]);
      const estado: EstadoNoRecebedor = { liberadoParaUso: provedor.liberadoParaUso(recebedor), ativo, conexao };
      return {
        id: provedor.id,
        nome: provedor.nome,
        descricao: provedor.descricao,
        capacidades: [...provedor.capacidades],
        tipoConexao: provedor.tipoConexao,
        liberadoParaUso: estado.liberadoParaUso,
        ativo,
        aviso: provedor.aviso(estado),
        conexao: { situacao: conexao.situacao, atualizadaEm: conexao.atualizadaEm?.toISOString() ?? null, modoTeste: conexao.modoTeste },
      };
    }),
  );
  return { provedores: itens.filter((item): item is ProvedorPagamentoDisponivel => item !== null) };
}
