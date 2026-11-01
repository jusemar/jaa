import type { Banco } from "@jaa/banco";
import { itensSnapshotFinanceiro, lancamentosFinanceiros, pedidosCorrecaoFinanceira, propostasVinculo, snapshotsFinanceirosAtendimento, vinculosProfissionais } from "@jaa/banco/schema";
import type { FiltroLancamento } from "@jaa/contratos";
import { and, asc, desc, eq, gte, inArray, isNotNull, lte, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

export type Transacao = Parameters<Parameters<Banco["transaction"]>[0]>[0];
export type Executor = Banco | Transacao;

export type LancamentoRegistro = typeof lancamentosFinanceiros.$inferSelect;

const original = alias(lancamentosFinanceiros, "original");

/** O saldo do vínculo é SEMPRE a soma dos lançamentos: nunca há um número guardado para divergir. */
export async function saldoDoVinculo(banco: Executor, vinculoId: string): Promise<number> {
  const [linha] = await banco.select({ saldo: sql<string>`coalesce(sum(${lancamentosFinanceiros.efeitoCentavos}), 0)` }).from(lancamentosFinanceiros).where(eq(lancamentosFinanceiros.vinculoId, vinculoId));
  return Number(linha?.saldo ?? 0);
}

export type TotaisBrutos = {
  vinculoId: string;
  atendimentos: number;
  bruto: number;
  desconto: number;
  cobrado: number;
  comissao: number;
  profissional: number;
  recebidoEmpresa: number;
  recebidoProfissional: number;
  acertado: number;
  ajustes: number;
  saldoPeriodo: number;
  saldoTotal: number;
};

/** Uma linha por vínculo, numa consulta só. `escopo` já limita aos vínculos de quem pergunta. */
export async function totaisPorVinculo(banco: Executor, escopo: SQL, de: string, ate: string): Promise<TotaisBrutos[]> {
  const noPeriodo = sql`${lancamentosFinanceiros.referencia} between ${de} and ${ate}`;
  const doAtendimento = sql`${noPeriodo} and ${lancamentosFinanceiros.tipo} = 'atendimento'`;
  const somaDo = (coluna: SQL) => sql<string>`coalesce(sum(${coluna}) filter (where ${doAtendimento}), 0)`;
  const linhas = await banco
    .select({
      vinculoId: vinculosProfissionais.id,
      atendimentos: sql<string>`count(*) filter (where ${doAtendimento})`,
      bruto: somaDo(sql`${snapshotsFinanceirosAtendimento.brutoCentavos}`),
      desconto: somaDo(sql`${snapshotsFinanceirosAtendimento.descontoCentavos}`),
      cobrado: somaDo(sql`${snapshotsFinanceirosAtendimento.cobradoCentavos}`),
      comissao: somaDo(sql`${snapshotsFinanceirosAtendimento.comissaoCentavos}`),
      profissional: somaDo(sql`${snapshotsFinanceirosAtendimento.profissionalCentavos}`),
      recebidoEmpresa: somaDo(sql`case when ${snapshotsFinanceirosAtendimento.recebedor} = 'empresa' then ${snapshotsFinanceirosAtendimento.cobradoCentavos} else 0 end`),
      recebidoProfissional: somaDo(sql`case when ${snapshotsFinanceirosAtendimento.recebedor} = 'profissional' then ${snapshotsFinanceirosAtendimento.cobradoCentavos} else 0 end`),
      // Acerto soma; estorno de acerto desconta o que tinha sido dado como acertado.
      acertado: sql<string>`coalesce(sum(case when ${lancamentosFinanceiros.tipo} = 'acerto' then abs(${lancamentosFinanceiros.efeitoCentavos}) when ${lancamentosFinanceiros.tipo} = 'estorno' and ${original.tipo} = 'acerto' then -abs(${lancamentosFinanceiros.efeitoCentavos}) else 0 end) filter (where ${noPeriodo}), 0)`,
      ajustes: sql<string>`coalesce(sum(case when ${lancamentosFinanceiros.tipo} = 'ajuste' or (${lancamentosFinanceiros.tipo} = 'estorno' and ${original.tipo} <> 'acerto') then ${lancamentosFinanceiros.efeitoCentavos} else 0 end) filter (where ${noPeriodo}), 0)`,
      saldoPeriodo: sql<string>`coalesce(sum(${lancamentosFinanceiros.efeitoCentavos}) filter (where ${noPeriodo}), 0)`,
      saldoTotal: sql<string>`coalesce(sum(${lancamentosFinanceiros.efeitoCentavos}), 0)`,
    })
    .from(vinculosProfissionais)
    .innerJoin(lancamentosFinanceiros, eq(lancamentosFinanceiros.vinculoId, vinculosProfissionais.id))
    .leftJoin(snapshotsFinanceirosAtendimento, eq(snapshotsFinanceirosAtendimento.id, lancamentosFinanceiros.snapshotId))
    .leftJoin(original, eq(original.id, lancamentosFinanceiros.originalId))
    .where(escopo)
    .groupBy(vinculosProfissionais.id);
  return linhas.map((linha) => ({
    vinculoId: linha.vinculoId,
    atendimentos: Number(linha.atendimentos),
    bruto: Number(linha.bruto),
    desconto: Number(linha.desconto),
    cobrado: Number(linha.cobrado),
    comissao: Number(linha.comissao),
    profissional: Number(linha.profissional),
    recebidoEmpresa: Number(linha.recebidoEmpresa),
    recebidoProfissional: Number(linha.recebidoProfissional),
    acertado: Number(linha.acertado),
    ajustes: Number(linha.ajustes),
    saldoPeriodo: Number(linha.saldoPeriodo),
    saldoTotal: Number(linha.saldoTotal),
  }));
}

/** O filtro dos totais tocáveis: estorno vai junto de quem ele corrige. */
function doFiltro(filtro: FiltroLancamento | undefined): SQL | undefined {
  if (filtro === "atendimento") return or(eq(lancamentosFinanceiros.tipo, "atendimento"), and(eq(lancamentosFinanceiros.tipo, "estorno"), eq(original.tipo, "atendimento")));
  if (filtro === "acerto") return or(eq(lancamentosFinanceiros.tipo, "acerto"), and(eq(lancamentosFinanceiros.tipo, "estorno"), eq(original.tipo, "acerto")));
  if (filtro === "ajuste") return or(eq(lancamentosFinanceiros.tipo, "ajuste"), and(eq(lancamentosFinanceiros.tipo, "estorno"), eq(original.tipo, "ajuste")));
  return undefined;
}

/** Os lançamentos do período, do mais recente ao mais antigo, com o snapshot, os itens e quanto já foi estornado. */
export async function listarLancamentos(banco: Executor, escopo: SQL, periodo: { de: string; ate: string } | null, filtro: FiltroLancamento | undefined, limite: number, deslocamento: number, apenasId?: string) {
  const linhas = await banco
    .select({ lancamento: lancamentosFinanceiros, originalTipo: original.tipo, vinculoEmpresaId: vinculosProfissionais.empresaId, aceitoPor: pedidosCorrecaoFinanceira.respondidoPorLado, aceitoEm: pedidosCorrecaoFinanceira.respondidoEm })
    .from(lancamentosFinanceiros)
    .innerJoin(vinculosProfissionais, eq(vinculosProfissionais.id, lancamentosFinanceiros.vinculoId))
    .leftJoin(original, eq(original.id, lancamentosFinanceiros.originalId))
    .leftJoin(pedidosCorrecaoFinanceira, eq(pedidosCorrecaoFinanceira.lancamentoId, lancamentosFinanceiros.id))
    .where(and(escopo, periodo ? and(gte(lancamentosFinanceiros.referencia, periodo.de), lte(lancamentosFinanceiros.referencia, periodo.ate)) : undefined, doFiltro(filtro), apenasId ? eq(lancamentosFinanceiros.id, apenasId) : undefined))
    .orderBy(desc(lancamentosFinanceiros.referencia), desc(lancamentosFinanceiros.id))
    .limit(limite)
    .offset(deslocamento);
  const ids = linhas.map((linha) => linha.lancamento.id);
  const snapshotIds = linhas.map((linha) => linha.lancamento.snapshotId).filter((id): id is string => Boolean(id));
  const [estornos, snapshots, itens] = await Promise.all([
    ids.length === 0
      ? Promise.resolve([])
      : banco
          .select({ originalId: lancamentosFinanceiros.originalId, total: sql<string>`sum(abs(${lancamentosFinanceiros.efeitoCentavos}))` })
          .from(lancamentosFinanceiros)
          .where(and(isNotNull(lancamentosFinanceiros.originalId), inArray(lancamentosFinanceiros.originalId, ids)))
          .groupBy(lancamentosFinanceiros.originalId),
    snapshotIds.length === 0 ? Promise.resolve([]) : lerSnapshots(banco, inArray(snapshotsFinanceirosAtendimento.id, snapshotIds)),
    snapshotIds.length === 0 ? Promise.resolve([]) : banco.select().from(itensSnapshotFinanceiro).where(inArray(itensSnapshotFinanceiro.snapshotId, snapshotIds)).orderBy(asc(itensSnapshotFinanceiro.id)),
  ]);
  return { linhas, estornos, snapshots, itens };
}

/** O snapshot com a versão das condições usada e como veio o desconto. */
export function lerSnapshots(banco: Executor, filtro: SQL) {
  return banco
    .select({
      snapshot: snapshotsFinanceirosAtendimento,
      versao: propostasVinculo.versao,
      desconto: sql<{ por: "empresa" | "profissional"; aprovadoPor: "empresa" | "profissional" | null; em: string; motivo: string | null } | null>`(
        select json_build_object('por', d.autor_lado, 'aprovadoPor', d.respondido_por_lado, 'em', d.criado_em, 'motivo', d.motivo)
        from descontos_atendimento d where d.id = ${snapshotsFinanceirosAtendimento.descontoId}
      )`,
    })
    .from(snapshotsFinanceirosAtendimento)
    .innerJoin(propostasVinculo, eq(propostasVinculo.id, snapshotsFinanceirosAtendimento.propostaId))
    .where(filtro);
}

export const lerItensDoSnapshot = (banco: Executor, snapshotId: string) => banco.select().from(itensSnapshotFinanceiro).where(eq(itensSnapshotFinanceiro.snapshotId, snapshotId)).orderBy(asc(itensSnapshotFinanceiro.id));

export async function lancamentoPorTentativa(banco: Executor, vinculoId: string, idCliente: string): Promise<LancamentoRegistro | null> {
  const [linha] = await banco.select().from(lancamentosFinanceiros).where(and(eq(lancamentosFinanceiros.vinculoId, vinculoId), eq(lancamentosFinanceiros.idCliente, idCliente)));
  return linha ?? null;
}

export async function inserirLancamento(banco: Executor, dados: typeof lancamentosFinanceiros.$inferInsert): Promise<LancamentoRegistro> {
  const [linha] = await banco.insert(lancamentosFinanceiros).values(dados).returning();
  if (!linha) throw new Error("Lançamento não gravado.");
  return linha;
}

/** Quanto do lançamento já foi estornado (sempre positivo). */
export async function jaEstornado(banco: Executor, originalId: string): Promise<number> {
  const [linha] = await banco.select({ total: sql<string>`coalesce(sum(abs(${lancamentosFinanceiros.efeitoCentavos})), 0)` }).from(lancamentosFinanceiros).where(eq(lancamentosFinanceiros.originalId, originalId));
  return Number(linha?.total ?? 0);
}

export async function buscarLancamentoDoVinculo(banco: Executor, vinculoId: string, id: string): Promise<LancamentoRegistro | null> {
  const [linha] = await banco.select().from(lancamentosFinanceiros).where(and(eq(lancamentosFinanceiros.id, id), eq(lancamentosFinanceiros.vinculoId, vinculoId)));
  return linha ?? null;
}

/* ---------- Pedidos de correção ---------- */

export type PedidoCorrecaoRegistro = typeof pedidosCorrecaoFinanceira.$inferSelect;

export async function pedidoPorTentativa(banco: Executor, vinculoId: string, idCliente: string): Promise<PedidoCorrecaoRegistro | null> {
  const [linha] = await banco.select().from(pedidosCorrecaoFinanceira).where(and(eq(pedidosCorrecaoFinanceira.vinculoId, vinculoId), eq(pedidosCorrecaoFinanceira.idCliente, idCliente)));
  return linha ?? null;
}

export async function pedidoDoVinculo(banco: Executor, vinculoId: string, id: string): Promise<PedidoCorrecaoRegistro | null> {
  const [linha] = await banco.select().from(pedidosCorrecaoFinanceira).where(and(eq(pedidosCorrecaoFinanceira.id, id), eq(pedidosCorrecaoFinanceira.vinculoId, vinculoId)));
  return linha ?? null;
}

export async function inserirPedidoCorrecao(banco: Executor, dados: typeof pedidosCorrecaoFinanceira.$inferInsert): Promise<PedidoCorrecaoRegistro> {
  const [linha] = await banco.insert(pedidosCorrecaoFinanceira).values(dados).returning();
  if (!linha) throw new Error("Pedido de correção não gravado.");
  return linha;
}

export async function responderPedidoCorrecao(banco: Executor, id: string, resposta: Pick<PedidoCorrecaoRegistro, "situacao" | "respondidoEm" | "respondidoPorLado" | "respondidoPorIdentidadeId" | "respondidoPorUsuarioId" | "lancamentoId">): Promise<PedidoCorrecaoRegistro> {
  const [linha] = await banco.update(pedidosCorrecaoFinanceira).set(resposta).where(eq(pedidosCorrecaoFinanceira.id, id)).returning();
  if (!linha) throw new Error("Pedido de correção não encontrado.");
  return linha;
}

/** Os pedidos em aberto dos vínculos de quem pergunta, do mais antigo ao mais novo. */
export function listarPedidosPendentes(banco: Executor, escopo: SQL) {
  return banco
    .select({ pedido: pedidosCorrecaoFinanceira })
    .from(pedidosCorrecaoFinanceira)
    .innerJoin(vinculosProfissionais, eq(vinculosProfissionais.id, pedidosCorrecaoFinanceira.vinculoId))
    .where(and(escopo, eq(pedidosCorrecaoFinanceira.situacao, "pendente")))
    .orderBy(asc(pedidosCorrecaoFinanceira.id));
}
