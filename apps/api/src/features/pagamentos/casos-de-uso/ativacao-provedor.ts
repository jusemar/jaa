import type { Banco } from "@jaa/banco";
import type { AtivacaoProvedor, IdProvedorPagamento } from "@jaa/contratos";
import { autorizarEmpresa } from "../../empresas/lib/autorizacao-empresas.js";
import type { RegistroProvedoresPagamento } from "../registro-provedores.js";
import { definirAtivacaoProvedor } from "../repositorios/repositorio-pagamentos.js";

export type ResultadoAtivacao = { ok: true; ativacao: AtivacaoProvedor } | { ok: false; codigo: "NAO_ENCONTRADO" | "NAO_CONFIGURADO" };

/*
 * ATIVAR ou DESATIVAR um provedor na empresa: permissão `gerenciar-pagamentos` + provedor registrado e
 * DISPONÍVEL para ela (o mesmo que a Central mostra; o resto é 404). Ativar exige o provedor configurado:
 * ativo sem configuração não teria efeito e confundiria quem lê a Central. Desativar sempre pode.
 * A configuração do provedor (chave Pix, conexão) nunca é apagada aqui.
 */
export async function alterarAtivacaoProvedor(
  { banco, provedoresPagamento }: { banco: Banco; provedoresPagamento: RegistroProvedoresPagamento },
  usuarioId: string,
  empresaId: string,
  provedorId: IdProvedorPagamento,
  ativo: boolean,
): Promise<ResultadoAtivacao> {
  if (!(await autorizarEmpresa(banco, usuarioId, empresaId, "gerenciar-pagamentos"))) return { ok: false, codigo: "NAO_ENCONTRADO" };
  const provedor = provedoresPagamento.obter(provedorId);
  const recebedor = { tipo: "empresa", empresaId } as const;
  if (!provedor || !(await provedor.disponivelPara(recebedor))) return { ok: false, codigo: "NAO_ENCONTRADO" };
  if (ativo && (await provedor.conexao(recebedor)).situacao === "nao_configurada") return { ok: false, codigo: "NAO_CONFIGURADO" };
  await definirAtivacaoProvedor(banco, { empresaId, provedor: provedorId, ativo, usuarioId });
  return { ok: true, ativacao: { provedor: provedorId, ativo } };
}
