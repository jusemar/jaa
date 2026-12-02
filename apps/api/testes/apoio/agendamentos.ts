import type { Banco } from "@jaa/banco";
import { agendamentos, historicoAgendamento, mensagens } from "@jaa/banco/schema";
import { inArray, sql } from "drizzle-orm";
import { gravarCardDoAgendamento } from "../../src/features/agendamentos/lib/card-na-conversa.js";
import { agendaDoServico } from "../../src/features/agendas/repositorios/repositorio-agendas.js";

/** A agenda da identidade dona do perfil (gravações diretas de teste: o mesmo dono que o servidor usa). */
export const agendaDoPerfil = (perfilId: string) =>
  sql`(select agenda.id from agendas agenda join perfis_profissionais perfil on perfil.identidade_id = agenda.identidade_id where perfil.id = ${perfilId})`;

/**
 * Agendamento gravado DIRETO no banco (ex.: um que já começou — a API nunca aceita horário passado),
 * com o que a confirmação grava junto: histórico e o card na conversa (o banco exige o card no commit).
 * A agenda é a do serviço, como na confirmação.
 */
export async function gravarAgendamentoDireto(banco: Banco, valores: Omit<typeof agendamentos.$inferInsert, "agendaId">, profissionalIdentidadeId: string): Promise<string> {
  return banco.transaction(async (transacao) => {
    const [linha] = await transacao.insert(agendamentos).values({ ...valores, agendaId: agendaDoServico(valores.servicoOferecidoId ?? "") }).returning({ id: agendamentos.id });
    if (!linha) throw new Error("Agendamento não gravado.");
    const clienteIdentidadeId = valores.clienteIdentidadeId ?? null;
    // Cliente sem conta (0078): quem marca é o profissional e não há card.
    await transacao.insert(historicoAgendamento).values({ agendamentoId: linha.id, evento: "confirmado", autorIdentidadeId: clienteIdentidadeId ?? profissionalIdentidadeId, autorPapel: clienteIdentidadeId ? "cliente" : "profissional" });
    if (clienteIdentidadeId) {
      const card = await gravarCardDoAgendamento(transacao, { agendamentoId: linha.id, clienteIdentidadeId, profissionalIdentidadeId, idCliente: valores.idCliente });
      if (card !== "gravado") throw new Error("Card do agendamento bloqueado.");
    }
    return linha.id;
  });
}

/** Limpeza: os cards (que referenciam o agendamento) antes dos agendamentos. */
export async function apagarAgendamentosDosPerfis(banco: Banco, perfilIds: string[]): Promise<void> {
  if (perfilIds.length === 0) return;
  const dosPerfis = banco.select({ id: agendamentos.id }).from(agendamentos).where(inArray(agendamentos.perfilId, perfilIds));
  await banco.delete(mensagens).where(inArray(mensagens.agendamentoId, dosPerfis));
  await banco.delete(agendamentos).where(inArray(agendamentos.perfilId, perfilIds));
}
