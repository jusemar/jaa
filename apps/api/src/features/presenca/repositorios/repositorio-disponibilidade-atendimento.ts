import type { Banco } from "@jaa/banco";
import { identidades } from "@jaa/banco/schema";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { buscarFuncionamentoDaEmpresa, type ConfiguracaoFuncionamento } from "../../empresas/repositorios/repositorio-funcionamento.js";
import { buscarAlvosPush } from "../../push/repositorios/repositorio-dispositivos-push.js";

export interface ConfiguracaoAtendimento {
  funcionamento: ConfiguracaoFuncionamento;
  /*
   * Alguém AUTORIZADO a operar a identidade será avisado de uma mensagem agora: existe aparelho com push
   * válido de uma conta que pode operá-la (a MESMA regra de quem recebe o push — `buscarAlvosPush`).
   */
  operadorAlcancavel: boolean;
}

/**
 * O que a disponibilidade para ATENDIMENTO precisa saber das identidades EMPRESARIAIS informadas.
 * Pessoais não entram (presença de pessoa continua sendo só a conexão realtime).
 */
export async function buscarConfiguracoesAtendimento(banco: Banco, identidadeIds: readonly string[]): Promise<Map<string, ConfiguracaoAtendimento>> {
  const configuracoes = new Map<string, ConfiguracaoAtendimento>();
  if (identidadeIds.length === 0) return configuracoes;

  const empresariais = await banco
    .select({ identidadeId: identidades.id, empresaId: identidades.empresaId })
    .from(identidades)
    .where(and(inArray(identidades.id, [...identidadeIds]), eq(identidades.tipo, "empresarial"), isNotNull(identidades.empresaId)));
  if (empresariais.length === 0) return configuracoes;

  const alcancaveis = new Set((await buscarAlvosPush(banco, empresariais.map((linha) => linha.identidadeId))).map((alvo) => alvo.identidadeId));
  for (const { identidadeId, empresaId } of empresariais) {
    if (!empresaId) continue;
    const funcionamento = await buscarFuncionamentoDaEmpresa(banco, empresaId);
    if (funcionamento) configuracoes.set(identidadeId, { funcionamento, operadorAlcancavel: alcancaveis.has(identidadeId) });
  }
  return configuracoes;
}
