import type { Banco } from "@jaa/banco";
import { notificacoes } from "@jaa/banco/schema";
import type { DadosNotificacaoAgendamento, TipoNotificacao } from "@jaa/contratos";
import { and, count, desc, eq, inArray, isNull, lt } from "drizzle-orm";

type Transacao = Parameters<Parameters<Banco["transaction"]>[0]>[0];
type Executor = Banco | Transacao;

export type NotificacaoRegistro = typeof notificacoes.$inferSelect;

/**
 * Grava o aviso da OCORRÊNCIA ou, se ele já existe para este destinatário (retry, segunda volta da
 * rotina), não grava nada e devolve null — quem chama só publica o que acabou de nascer.
 */
export async function inserirNotificacao(
  banco: Executor,
  valores: { identidadeId: string; tipo: TipoNotificacao; agendamentoId: string; chave: string; dados: DadosNotificacaoAgendamento },
): Promise<NotificacaoRegistro | null> {
  const [linha] = await banco
    .insert(notificacoes)
    .values(valores)
    .onConflictDoNothing({ target: [notificacoes.identidadeId, notificacoes.agendamentoId, notificacoes.chave] })
    .returning();
  return linha ?? null;
}

/** Da mais nova para a mais antiga, por cursor (UUIDv7). Sempre só as da identidade. */
export function listarNotificacoes(banco: Executor, identidadeId: string, limite: number, antesDe?: string) {
  return banco
    .select()
    .from(notificacoes)
    .where(and(eq(notificacoes.identidadeId, identidadeId), antesDe ? lt(notificacoes.id, antesDe) : undefined))
    .orderBy(desc(notificacoes.id))
    .limit(limite);
}

export async function contarNaoLidas(banco: Executor, identidadeId: string): Promise<number> {
  const [linha] = await banco
    .select({ total: count() })
    .from(notificacoes)
    .where(and(eq(notificacoes.identidadeId, identidadeId), isNull(notificacoes.lidaEm)));
  return linha?.total ?? 0;
}

/** Marca como lidas (só as DA identidade; ids de outra pessoa simplesmente não casam). */
export async function marcarLidas(banco: Executor, identidadeId: string, ids?: string[]): Promise<void> {
  await banco
    .update(notificacoes)
    .set({ lidaEm: new Date() })
    .where(and(eq(notificacoes.identidadeId, identidadeId), isNull(notificacoes.lidaEm), ids ? inArray(notificacoes.id, ids) : undefined));
}
