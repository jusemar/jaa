import type { Banco } from "@jaa/banco";
import { notificacoes } from "@jaa/banco/schema";
import {
  DIAS_RETENCAO_NOTIFICACOES,
  MAXIMO_NOTIFICACOES,
  TIPOS_NOTIFICACAO_FILA,
  TIPOS_NOTIFICACAO_OPERACAO,
  TIPOS_NOTIFICACAO_VINCULO,
  type DadosNotificacaoAgendamento,
  type DadosNotificacaoFila,
  type DadosNotificacaoVinculo,
  type TipoNotificacaoAgendamento,
  type TipoNotificacaoVinculo,
} from "@jaa/contratos";
import { and, count, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";

type Transacao = Parameters<Parameters<Banco["transaction"]>[0]>[0];
type Executor = Banco | Transacao;

export type NotificacaoRegistro = typeof notificacoes.$inferSelect;

/*
 * RETENÇÃO: a central guarda avisos RECENTES. Por identidade destinatária (a mesma chave da lista e do
 * contador), só as MAXIMO_NOTIFICACOES mais novas (criado_em, id desempata) e nada com mais de
 * DIAS_RETENCAO_NOTIFICACOES dias (relógio do banco). O que sai é APAGADO — lida ou não; o agendamento e
 * o histórico dele não são tocados (a notificação só aponta para eles).
 */
const vencimento = sql`now() - make_interval(days => ${DIAS_RETENCAO_NOTIFICACOES})`;
const dentroDoPrazo = gte(notificacoes.criadoEm, vencimento);

/**
 * Grava o aviso da OCORRÊNCIA ou, se ele já existe para este destinatário (retry, segunda volta da
 * rotina), não grava nada e devolve null — quem chama só publica o que acabou de nascer. Gravou: aplica
 * a retenção do destinatário no MESMO executor (dentro da transação do fato, quando houver uma).
 */
export async function inserirNotificacao(
  banco: Executor,
  valores: { identidadeId: string; tipo: TipoNotificacaoAgendamento; agendamentoId: string; chave: string; dados: DadosNotificacaoAgendamento },
): Promise<NotificacaoRegistro | null> {
  const [linha] = await banco
    .insert(notificacoes)
    .values(valores)
    .onConflictDoNothing({ target: [notificacoes.identidadeId, notificacoes.agendamentoId, notificacoes.chave] })
    .returning();
  if (linha) await manterRecentes(banco, linha.identidadeId);
  return linha ?? null;
}

/** O mesmo, para um aviso de VÍNCULO (a ocorrência é única por destinatário × vínculo × chave). */
export async function inserirNotificacaoVinculo(
  banco: Executor,
  valores: { identidadeId: string; tipo: TipoNotificacaoVinculo; vinculoId: string; chave: string; dados: DadosNotificacaoVinculo },
): Promise<NotificacaoRegistro | null> {
  const [linha] = await banco
    .insert(notificacoes)
    .values(valores)
    .onConflictDoNothing({ target: [notificacoes.identidadeId, notificacoes.vinculoId, notificacoes.chave], where: sql`${notificacoes.vinculoId} is not null` })
    .returning();
  if (linha) await manterRecentes(banco, linha.identidadeId);
  return linha ?? null;
}

/** O mesmo, para a chamada da fila de espera. */
export async function inserirNotificacaoFila(banco: Executor, valores: { identidadeId: string; filaId: string; chave: string; dados: DadosNotificacaoFila }): Promise<NotificacaoRegistro | null> {
  const [linha] = await banco
    .insert(notificacoes)
    .values({ ...valores, tipo: "fila_chamada" })
    .onConflictDoNothing({ target: [notificacoes.identidadeId, notificacoes.filaId, notificacoes.chave], where: sql`${notificacoes.filaId} is not null` })
    .returning();
  if (linha) await manterRecentes(banco, linha.identidadeId);
  return linha ?? null;
}

/*
 * Avisos que só os apps a partir da 0072 sabem abrir: os de vínculo e os de agendamento do lado da EMPRESA.
 * Sem `todos`, a lista e o contador são os de sempre (o app 0.7.0 nunca os vê).
 */
const paraAppsAntigos = sql`${notificacoes.tipo}::text not in (${sql.join(
  [...TIPOS_NOTIFICACAO_VINCULO, ...TIPOS_NOTIFICACAO_OPERACAO, ...TIPOS_NOTIFICACAO_FILA].map((tipo) => sql`${tipo}`),
  sql`, `,
)}) and coalesce(${notificacoes.dados} ->> 'papel', '') <> 'empresa'`;

/**
 * Deixa o destinatário com no máximo 20, todas dentro dos 30 dias. A trava (por identidade, da
 * transação) faz dois avisos simultâneos para a mesma pessoa passarem um de cada vez: o `delete` do
 * segundo começa depois do commit do primeiro e enxerga as duas novas (READ COMMITTED) — nunca sobram 21.
 */
export async function manterRecentes(banco: Executor, identidadeId: string): Promise<void> {
  await banco.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`jaa:notificacoes:${identidadeId}`}, 0))`);
  await banco.execute(sql`
    delete from notificacoes
    where identidade_id = ${identidadeId}
      and (
        criado_em < ${vencimento}
        or id not in (
          select id from notificacoes where identidade_id = ${identidadeId}
          order by criado_em desc, id desc limit ${MAXIMO_NOTIFICACOES}
        )
      )
  `);
}

/**
 * A rotina periódica: o mesmo para TODOS os destinatários (o prazo de 30 dias vence sem ninguém agir, e
 * isso também enquadra registros de antes da regra). Devolve quantas apagou.
 */
export async function aplicarRetencaoGeral(banco: Executor): Promise<number> {
  const resultado = await banco.execute(sql`
    delete from notificacoes
    where criado_em < ${vencimento}
      or id in (
        select id from (
          select id, row_number() over (partition by identidade_id order by criado_em desc, id desc) as posicao from notificacoes
        ) ordenadas
        where posicao > ${MAXIMO_NOTIFICACOES}
      )
  `);
  return resultado.rowCount ?? 0;
}

/** Da mais nova para a mais antiga (a mesma ordem da retenção). Sempre só as da identidade e no prazo. */
export function listarNotificacoes(banco: Executor, identidadeId: string, limite: number, antesDe?: string, todos = true) {
  return banco
    .select()
    .from(notificacoes)
    .where(and(eq(notificacoes.identidadeId, identidadeId), dentroDoPrazo, antesDe ? lt(notificacoes.id, antesDe) : undefined, todos ? undefined : paraAppsAntigos))
    .orderBy(desc(notificacoes.criadoEm), desc(notificacoes.id))
    .limit(limite);
}

export async function contarNaoLidas(banco: Executor, identidadeId: string, todos = true): Promise<number> {
  const [linha] = await banco
    .select({ total: count() })
    .from(notificacoes)
    .where(and(eq(notificacoes.identidadeId, identidadeId), isNull(notificacoes.lidaEm), dentroDoPrazo, todos ? undefined : paraAppsAntigos));
  return linha?.total ?? 0;
}

/** Marca como lidas (só as DA identidade; ids de outra pessoa simplesmente não casam). */
export async function marcarLidas(banco: Executor, identidadeId: string, ids?: string[]): Promise<void> {
  await banco
    .update(notificacoes)
    .set({ lidaEm: new Date() })
    .where(and(eq(notificacoes.identidadeId, identidadeId), isNull(notificacoes.lidaEm), ids ? inArray(notificacoes.id, ids) : undefined));
}
