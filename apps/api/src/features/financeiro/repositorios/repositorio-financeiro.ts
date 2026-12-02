import type { Banco } from "@jaa/banco";
import { itensSnapshotFinanceiro, lancamentosFinanceiros, pedidosCorrecaoFinanceira, propostasVinculo, snapshotsFinanceirosAtendimento, vinculosProfissionais } from "@jaa/banco/schema";
import type { FiltroLancamento } from "@jaa/contratos";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, or, sql, type SQL } from "drizzle-orm";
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
      // Acerto soma; correção de acerto (estorno ou ajuste ligado) mexe no que foi dado como pago, no sentido do original.
      acertado: sql<string>`coalesce(sum(case when ${lancamentosFinanceiros.tipo} = 'acerto' then abs(${lancamentosFinanceiros.efeitoCentavos}) when ${lancamentosFinanceiros.tipo} in ('estorno', 'ajuste') and ${original.tipo} = 'acerto' then ${lancamentosFinanceiros.efeitoCentavos} * sign(${original.efeitoCentavos}) else 0 end) filter (where ${noPeriodo}), 0)`,
      ajustes: sql<string>`coalesce(sum(case when ${lancamentosFinanceiros.tipo} in ('ajuste', 'estorno') and coalesce(${original.tipo}::text, '') <> 'acerto' then ${lancamentosFinanceiros.efeitoCentavos} else 0 end) filter (where ${noPeriodo}), 0)`,
      // Ajuste de remuneração: pagamento por fora que move a divisão (comissão ↔ remuneração) sem mexer no saldo.
      remuneracao: sql<string>`coalesce(sum(${lancamentosFinanceiros.ajusteRemuneracaoCentavos}) filter (where ${noPeriodo}), 0)`,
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
    comissao: Number(linha.comissao) - Number(linha.remuneracao),
    profissional: Number(linha.profissional) + Number(linha.remuneracao),
    recebidoEmpresa: Number(linha.recebidoEmpresa),
    recebidoProfissional: Number(linha.recebidoProfissional),
    acertado: Number(linha.acertado) + Number(linha.remuneracao),
    ajustes: Number(linha.ajustes),
    saldoPeriodo: Number(linha.saldoPeriodo),
    saldoTotal: Number(linha.saldoTotal),
  }));
}

/** O filtro dos totais tocáveis: estorno vai junto de quem ele corrige. */
function doFiltro(filtro: FiltroLancamento | undefined): SQL | undefined {
  if (filtro === "atendimento") return or(eq(lancamentosFinanceiros.tipo, "atendimento"), and(eq(lancamentosFinanceiros.tipo, "estorno"), eq(original.tipo, "atendimento")));
  // Pagamentos: o acerto, a correção dele e o ajuste de remuneração (que também é um pagamento feito por fora).
  if (filtro === "acerto") return or(eq(lancamentosFinanceiros.tipo, "acerto"), and(eq(lancamentosFinanceiros.tipo, "estorno"), eq(original.tipo, "acerto")), sql`${lancamentosFinanceiros.ajusteRemuneracaoCentavos} <> 0`);
  if (filtro === "ajuste") return or(eq(lancamentosFinanceiros.tipo, "ajuste"), and(eq(lancamentosFinanceiros.tipo, "estorno"), eq(original.tipo, "ajuste")));
  return undefined;
}

/** Os lançamentos do período, do mais recente ao mais antigo, com o snapshot, os itens e a soma (com sinal) do que foi ajustado neles. */
export async function listarLancamentos(banco: Executor, escopo: SQL, periodo: { de: string; ate: string } | null, filtro: FiltroLancamento | undefined, limite: number, deslocamento: number, apenasId?: string) {
  const linhas = await banco
    .select({ lancamento: lancamentosFinanceiros, originalTipo: original.tipo, originalPagador: original.pagador, vinculoEmpresaId: vinculosProfissionais.empresaId, aceitoPor: pedidosCorrecaoFinanceira.respondidoPorLado, aceitoEm: pedidosCorrecaoFinanceira.respondidoEm })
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
          .select({ originalId: lancamentosFinanceiros.originalId, total: sql<string>`sum(${lancamentosFinanceiros.efeitoCentavos} + ${lancamentosFinanceiros.ajusteRemuneracaoCentavos})`, efeitos: sql<string>`sum(${lancamentosFinanceiros.efeitoCentavos})` })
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

/** A soma, COM SINAL, do que foi ligado ao lançamento (estornos, ajustes e remuneração): o efetivo é o original mais isso. */
export async function ajustadoNoLancamento(banco: Executor, originalId: string): Promise<number> {
  const [linha] = await banco.select({ total: sql<string>`coalesce(sum(${lancamentosFinanceiros.efeitoCentavos} + ${lancamentosFinanceiros.ajusteRemuneracaoCentavos}), 0)` }).from(lancamentosFinanceiros).where(eq(lancamentosFinanceiros.originalId, originalId));
  return Number(linha?.total ?? 0);
}

/**
 * A divisão ACUMULADA dos atendimentos recebidos pela empresa no vínculo, base do ajuste da conta: o recebido dos
 * clientes e a remuneração vigente (originais + o que foi ligado a eles + os ajustes da conta). A mesma conta do banco.
 */
export async function remuneracaoDaConta(banco: Executor, vinculoId: string): Promise<{ cobradoCentavos: number; remuneracaoCentavos: number }> {
  const doVinculo = eq(lancamentosFinanceiros.vinculoId, vinculoId);
  const [[atendimentos], [ligados], [daConta]] = await Promise.all([
    banco
      .select({ cobrado: sql<string>`coalesce(sum(${snapshotsFinanceirosAtendimento.cobradoCentavos}), 0)`, remuneracao: sql<string>`coalesce(sum(${lancamentosFinanceiros.efeitoCentavos}), 0)` })
      .from(lancamentosFinanceiros)
      .innerJoin(snapshotsFinanceirosAtendimento, eq(snapshotsFinanceirosAtendimento.id, lancamentosFinanceiros.snapshotId))
      .where(and(doVinculo, eq(lancamentosFinanceiros.tipo, "atendimento"), eq(snapshotsFinanceirosAtendimento.recebedor, "empresa"))),
    banco
      .select({ total: sql<string>`coalesce(sum(${lancamentosFinanceiros.efeitoCentavos} + ${lancamentosFinanceiros.ajusteRemuneracaoCentavos}), 0)` })
      .from(lancamentosFinanceiros)
      .innerJoin(original, eq(original.id, lancamentosFinanceiros.originalId))
      .innerJoin(snapshotsFinanceirosAtendimento, eq(snapshotsFinanceirosAtendimento.id, original.snapshotId))
      .where(and(doVinculo, eq(snapshotsFinanceirosAtendimento.recebedor, "empresa"))),
    banco
      .select({ total: sql<string>`coalesce(sum(${lancamentosFinanceiros.ajusteRemuneracaoCentavos}), 0)` })
      .from(lancamentosFinanceiros)
      .where(and(doVinculo, eq(lancamentosFinanceiros.tipo, "ajuste"), isNull(lancamentosFinanceiros.originalId))),
  ]);
  return { cobradoCentavos: Number(atendimentos?.cobrado ?? 0), remuneracaoCentavos: Number(atendimentos?.remuneracao ?? 0) + Number(ligados?.total ?? 0) + Number(daConta?.total ?? 0) };
}

/** Ajuste SOLTO (APK antigo): a soma dos soltos e o recebido de clientes no vínculo, que é o teto deles. */
export async function limiteDoAjusteSolto(banco: Executor, vinculoId: string): Promise<{ soltosCentavos: number; recebidoCentavos: number }> {
  const [linha] = await banco
    .select({
      soltos: sql<string>`coalesce(sum(${lancamentosFinanceiros.efeitoCentavos}) filter (where ${lancamentosFinanceiros.tipo} = 'ajuste' and ${lancamentosFinanceiros.originalId} is null), 0)`,
      recebido: sql<string>`coalesce(sum(${snapshotsFinanceirosAtendimento.cobradoCentavos}), 0)`,
    })
    .from(lancamentosFinanceiros)
    .leftJoin(snapshotsFinanceirosAtendimento, eq(snapshotsFinanceirosAtendimento.id, lancamentosFinanceiros.snapshotId))
    .where(eq(lancamentosFinanceiros.vinculoId, vinculoId));
  return { soltosCentavos: Number(linha?.soltos ?? 0), recebidoCentavos: Number(linha?.recebido ?? 0) };
}

/** Os lançamentos (tipo e efeito) dos vínculos do escopo, em ordem de registro: a base do que dá para pagar. */
export function efeitosEmOrdem(banco: Executor, escopo: SQL) {
  return banco
    .select({ vinculoId: lancamentosFinanceiros.vinculoId, tipo: lancamentosFinanceiros.tipo, efeitoCentavos: lancamentosFinanceiros.efeitoCentavos })
    .from(lancamentosFinanceiros)
    .innerJoin(vinculosProfissionais, eq(vinculosProfissionais.id, lancamentosFinanceiros.vinculoId))
    .where(escopo)
    .orderBy(asc(lancamentosFinanceiros.vinculoId), asc(lancamentosFinanceiros.criadoEm), asc(lancamentosFinanceiros.id));
}

/**
 * Quanto o profissional já recebeu, líquido, no vínculo: pagamentos da empresa a ele menos os dele à empresa, as
 * correções desses pagamentos e os ajustes de remuneração. É o teto de uma devolução.
 */
export async function pagoAoProfissional(banco: Executor, vinculoId: string): Promise<number> {
  const [linha] = await banco
    .select({
      total: sql<string>`coalesce(sum(case when ${lancamentosFinanceiros.tipo} = 'acerto' or ${original.tipo} = 'acerto' then -${lancamentosFinanceiros.efeitoCentavos} else 0 end + ${lancamentosFinanceiros.ajusteRemuneracaoCentavos}), 0)`,
    })
    .from(lancamentosFinanceiros)
    .leftJoin(original, eq(original.id, lancamentosFinanceiros.originalId))
    .where(eq(lancamentosFinanceiros.vinculoId, vinculoId));
  return Number(linha?.total ?? 0);
}

/**
 * Para cada ajuste de remuneração: o atendimento que ele corrige e a remuneração vigente ANTES dele (o original mais
 * tudo o que foi ligado ao atendimento antes, em ordem de registro). É o "anterior → após" do accordion e do PDF.
 */
export async function remuneracaoAntesDosAjustes(banco: Executor, ajustes: readonly LancamentoRegistro[]) {
  const doAjuste = ajustes.filter((item) => item.ajusteRemuneracaoCentavos !== 0 && item.originalId);
  const originais = [...new Set(doAjuste.map((item) => item.originalId as string))];
  const resultado = new Map<string, { snapshotId: string; remuneracaoAntesCentavos: number }>();
  if (originais.length === 0) return resultado;
  const [atendimentos, ligados] = await Promise.all([
    banco.select({ id: lancamentosFinanceiros.id, efeito: lancamentosFinanceiros.efeitoCentavos, snapshotId: lancamentosFinanceiros.snapshotId }).from(lancamentosFinanceiros).where(inArray(lancamentosFinanceiros.id, originais)),
    banco
      .select({ id: lancamentosFinanceiros.id, originalId: lancamentosFinanceiros.originalId, valor: sql<string>`${lancamentosFinanceiros.efeitoCentavos} + ${lancamentosFinanceiros.ajusteRemuneracaoCentavos}` })
      .from(lancamentosFinanceiros)
      .where(inArray(lancamentosFinanceiros.originalId, originais))
      .orderBy(asc(lancamentosFinanceiros.criadoEm), asc(lancamentosFinanceiros.id)),
  ]);
  for (const ajuste of doAjuste) {
    const atendimento = atendimentos.find((item) => item.id === ajuste.originalId);
    if (!atendimento?.snapshotId) continue;
    let remuneracao = atendimento.efeito;
    for (const ligado of ligados.filter((item) => item.originalId === ajuste.originalId)) {
      if (ligado.id === ajuste.id) break;
      remuneracao += Number(ligado.valor);
    }
    resultado.set(ajuste.id, { snapshotId: atendimento.snapshotId, remuneracaoAntesCentavos: remuneracao });
  }
  return resultado;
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
