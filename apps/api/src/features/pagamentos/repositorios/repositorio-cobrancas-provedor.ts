import type { Banco } from "@jaa/banco";
import { cobrancasProvedorPagamento, conexoesProvedorPagamento, eventosProvedorPagamento, identidades, notificacoesProvedorPagamento, pedidos, users } from "@jaa/banco/schema";
import type { IdProvedorPagamento } from "@jaa/contratos";
import { and, asc, desc, eq, gt, inArray, isNull, lt, lte, min, or, sql } from "drizzle-orm";
import { emailVerdadeiroDaConta } from "../../autenticacao/lib/email.js";
import type { SituacaoCobranca } from "../lib/situacao-order-mercado-pago.js";

export type CobrancaProvedorRegistro = typeof cobrancasProvedorPagamento.$inferSelect;
export type NotificacaoProvedorRegistro = typeof notificacoesProvedorPagamento.$inferSelect;

/* ---------- Cobranças ---------- */

// A cobrança mais recente do pedido (aberta ou não): decide se o pedido "pertence" a este provedor.
export async function ultimaCobrancaDoPedido(banco: Banco, pedidoId: string): Promise<CobrancaProvedorRegistro | null> {
  const [linha] = await banco.select().from(cobrancasProvedorPagamento).where(eq(cobrancasProvedorPagamento.pedidoId, pedidoId)).orderBy(desc(cobrancasProvedorPagamento.id)).limit(1);
  return linha ?? null;
}

export async function buscarCobrancaPorId(banco: Banco, id: string): Promise<CobrancaProvedorRegistro | null> {
  const [linha] = await banco.select().from(cobrancasProvedorPagamento).where(eq(cobrancasProvedorPagamento.id, id)).limit(1);
  return linha ?? null;
}

export async function buscarCobrancaPorIdExterno(banco: Banco, provedor: IdProvedorPagamento, idExterno: string): Promise<CobrancaProvedorRegistro | null> {
  const [linha] = await banco
    .select()
    .from(cobrancasProvedorPagamento)
    .where(and(eq(cobrancasProvedorPagamento.provedor, provedor), eq(cobrancasProvedorPagamento.idExterno, idExterno)))
    .limit(1);
  return linha ?? null;
}

/* ---------- E-mail do comprador (payer.email do Mercado Pago) ---------- */

// E-mail verdadeiro (verificado, não técnico) da conta dona da identidade pessoal. Não altera o cadastro.
export async function emailVerdadeiroDoUsuario(banco: Banco, usuarioId: string): Promise<string | null> {
  const [conta] = await banco.select({ email: users.email, emailVerified: users.emailVerified }).from(users).where(eq(users.id, usuarioId)).limit(1);
  return conta ? emailVerdadeiroDaConta(conta) : null;
}

// O mesmo, a partir do pedido (o cliente é a identidade pessoal de uma conta, ou de um visitante).
export async function emailVerdadeiroDoClienteDoPedido(banco: Banco, pedidoId: string): Promise<string | null> {
  const [conta] = await banco
    .select({ email: users.email, emailVerified: users.emailVerified })
    .from(pedidos)
    .innerJoin(identidades, eq(identidades.id, pedidos.clienteIdentidadeId))
    .innerJoin(users, eq(users.id, identidades.usuarioId))
    .where(eq(pedidos.id, pedidoId))
    .limit(1);
  return conta ? emailVerdadeiroDaConta(conta) : null;
}

/*
 * Reserva a cobrança ANTES de chamar o provedor (o id vira a chave de idempotência). Já existe uma em
 * aberto para o pedido (outra requisição ao mesmo tempo): o índice único recusa e a existente volta.
 */
export async function reservarCobranca(
  banco: Banco,
  dados: { empresaId: string; pedidoId: string; provedor: IdProvedorPagamento; contaExternaId: string; modoTeste: boolean; valorCentavos: number; emailPagadorCifrado: string },
): Promise<CobrancaProvedorRegistro | null> {
  const [criada] = await banco.insert(cobrancasProvedorPagamento).values(dados).onConflictDoNothing().returning();
  if (criada) return criada;
  const [aberta] = await banco
    .select()
    .from(cobrancasProvedorPagamento)
    .where(and(eq(cobrancasProvedorPagamento.pedidoId, dados.pedidoId), inArray(cobrancasProvedorPagamento.situacao, ["criando", "pendente"])))
    .limit(1);
  return aberta ?? null;
}

export async function registrarCobrancaCriada(
  banco: Banco,
  id: string,
  dados: { idExterno: string; copiaECola: string | null; expiraEm: Date; statusExterno: string; detalheExterno: string | null },
): Promise<CobrancaProvedorRegistro | null> {
  const [linha] = await banco
    .update(cobrancasProvedorPagamento)
    .set({ ...dados, situacao: "pendente", consultadaEm: sql`now()`, atualizadoEm: sql`now()` })
    .where(and(eq(cobrancasProvedorPagamento.id, id), eq(cobrancasProvedorPagamento.situacao, "criando")))
    .returning();
  return linha ?? (await buscarCobrancaPorId(banco, id));
}

// O provedor RECUSOU criar (4xx definitivo): nada existe lá; a reserva é encerrada.
export async function marcarCobrancaRecusada(banco: Banco, id: string): Promise<void> {
  await banco
    .update(cobrancasProvedorPagamento)
    .set({ situacao: "falhou", detalheExterno: "recusada_na_criacao", emailPagadorCifrado: null, atualizadoEm: sql`now()` })
    .where(and(eq(cobrancasProvedorPagamento.id, id), eq(cobrancasProvedorPagamento.situacao, "criando")));
}

export async function marcarCobrancaConsultada(banco: Banco, id: string, detalhe?: string): Promise<void> {
  await banco
    .update(cobrancasProvedorPagamento)
    .set({ consultadaEm: sql`now()`, ...(detalhe ? { detalheExterno: detalhe } : {}) })
    .where(eq(cobrancasProvedorPagamento.id, id));
}

/*
 * Muda a situação SÓ se ela ainda for a lida (`de`): duas consultas simultâneas (webhook + conciliação)
 * nunca aplicam a mesma transição duas vezes. Devolve a linha nova, ou null se outra chegou antes.
 */
export async function aplicarSituacaoCobranca(
  banco: Banco,
  id: string,
  de: SituacaoCobranca | "criando",
  para: { situacao: SituacaoCobranca; statusExterno: string; detalheExterno: string | null; idExterno: string; pagamentoExcedente?: boolean },
): Promise<CobrancaProvedorRegistro | null> {
  const [linha] = await banco
    .update(cobrancasProvedorPagamento)
    .set({
      situacao: para.situacao,
      statusExterno: para.statusExterno,
      detalheExterno: para.detalheExterno,
      idExterno: para.idExterno,
      ...(para.situacao === "paga" ? { pagaEm: sql`now()` } : {}),
      // Pago ou estornado: não haverá outro Pix desta cobrança — o e-mail do comprador não fica guardado.
      ...(para.situacao === "paga" || para.situacao === "estornada" ? { emailPagadorCifrado: null } : {}),
      ...(para.pagamentoExcedente ? { pagamentoExcedente: true } : {}),
      consultadaEm: sql`now()`,
      atualizadoEm: sql`now()`,
    })
    .where(and(eq(cobrancasProvedorPagamento.id, id), eq(cobrancasProvedorPagamento.situacao, de)))
    .returning();
  return linha ?? null;
}

// Excedente descoberto DEPOIS de marcada paga (o pedido foi pago por outra cobrança ou cancelado antes).
export async function marcarPagamentoExcedente(banco: Banco, id: string): Promise<void> {
  await banco.update(cobrancasProvedorPagamento).set({ pagamentoExcedente: true, atualizadoEm: sql`now()` }).where(eq(cobrancasProvedorPagamento.id, id));
}

/*
 * CONCILIAÇÃO SOB DEMANDA: cobranças em aberto não consultadas há `intervaloMs`, criadas há menos de
 * `janelaMs` (uma cobrança Pix vive 1 h; depois disso só o webhook ou a conciliação manual voltam nela).
 */
export async function listarCobrancasParaConciliar(banco: Banco, { intervaloMs, janelaMs, limite, empresaId }: { intervaloMs: number; janelaMs: number; limite: number; empresaId?: string }) {
  const agora = Date.now();
  const filtros = [
    inArray(cobrancasProvedorPagamento.situacao, ["criando", "pendente"]),
    or(isNull(cobrancasProvedorPagamento.consultadaEm), lt(cobrancasProvedorPagamento.consultadaEm, new Date(agora - intervaloMs))),
  ];
  if (empresaId) filtros.push(eq(cobrancasProvedorPagamento.empresaId, empresaId));
  else filtros.push(gt(cobrancasProvedorPagamento.criadoEm, new Date(agora - janelaMs)));
  return banco.select().from(cobrancasProvedorPagamento).where(and(...filtros)).orderBy(asc(cobrancasProvedorPagamento.consultadaEm)).limit(limite);
}

// Reservas `criando` de uma conta (webhook de uma order cujo id ainda não foi gravado: queda no meio).
export async function listarCobrancasCriandoDaConta(banco: Banco, provedor: IdProvedorPagamento, contaExternaId: string): Promise<CobrancaProvedorRegistro[]> {
  return banco
    .select()
    .from(cobrancasProvedorPagamento)
    .where(and(eq(cobrancasProvedorPagamento.provedor, provedor), eq(cobrancasProvedorPagamento.contaExternaId, contaExternaId), eq(cobrancasProvedorPagamento.situacao, "criando")))
    .limit(20);
}

/*
 * RECUPERAÇÃO: cobrança marcada PAGA cujo pedido ainda não registrou a confirmação nem foi marcada
 * excedente (a API caiu entre as duas gravações). A rotina termina o que faltou.
 */
export async function listarPagasSemConfirmacao(banco: Banco, limite: number): Promise<CobrancaProvedorRegistro[]> {
  const linhas = await banco
    .select({ cobranca: cobrancasProvedorPagamento })
    .from(cobrancasProvedorPagamento)
    .innerJoin(pedidos, eq(pedidos.id, cobrancasProvedorPagamento.pedidoId))
    .where(and(eq(cobrancasProvedorPagamento.situacao, "paga"), eq(cobrancasProvedorPagamento.pagamentoExcedente, false), isNull(pedidos.pagamentoConfirmadoEm)))
    .limit(limite);
  return linhas.map((linha) => linha.cobranca);
}

/* ---------- Notificações (webhooks) ---------- */

/*
 * Grava ANTES de responder. Repetição (o provedor reenvia até receber 200; ou um evento novo com a mesma
 * chave, como um segundo estorno): a linha volta a ficar PENDENTE — processar de novo é inofensivo, porque
 * a verdade vem da consulta ao provedor e as transições só avançam.
 */
export async function gravarNotificacao(
  banco: Banco,
  dados: { provedor: IdProvedorPagamento; chave: string; tipo: string; acao: string | null; recursoId: string | null; contaExternaId: string | null },
): Promise<NotificacaoProvedorRegistro> {
  const [linha] = await banco
    .insert(notificacoesProvedorPagamento)
    .values(dados)
    .onConflictDoUpdate({
      target: [notificacoesProvedorPagamento.provedor, notificacoesProvedorPagamento.chave],
      set: { processadaEm: null, proximaTentativaEm: sql`now()`, recebidaEm: sql`now()` },
    })
    .returning();
  if (!linha) throw new Error("Notificação não gravada.");
  return linha;
}

export async function listarNotificacoesVencidas(banco: Banco, limite: number): Promise<NotificacaoProvedorRegistro[]> {
  return banco
    .select()
    .from(notificacoesProvedorPagamento)
    .where(and(isNull(notificacoesProvedorPagamento.processadaEm), lte(notificacoesProvedorPagamento.proximaTentativaEm, sql`now()`)))
    .orderBy(asc(notificacoesProvedorPagamento.proximaTentativaEm))
    .limit(limite);
}

export async function proximaNotificacaoPendente(banco: Banco): Promise<Date | null> {
  const [linha] = await banco
    .select({ proxima: min(notificacoesProvedorPagamento.proximaTentativaEm) })
    .from(notificacoesProvedorPagamento)
    .where(isNull(notificacoesProvedorPagamento.processadaEm));
  return linha?.proxima ?? null;
}

export async function concluirNotificacao(banco: Banco, id: string): Promise<void> {
  await banco.update(notificacoesProvedorPagamento).set({ processadaEm: sql`now()`, ultimoErro: null }).where(eq(notificacoesProvedorPagamento.id, id));
}

/*
 * Falhou (provedor fora, token vencido…): tenta de novo em 1, 2, 4… min (teto 6 h). Depois de 12 tentativas
 * para de tentar sozinha (a conciliação manual e um novo aviso do provedor ainda a reabrem).
 */
export const MAXIMO_TENTATIVAS_NOTIFICACAO = 12;
export async function adiarNotificacao(banco: Banco, notificacao: NotificacaoProvedorRegistro, motivo: string): Promise<void> {
  const tentativas = notificacao.tentativas + 1;
  const esperaMs = Math.min(60_000 * 2 ** (tentativas - 1), 6 * 60 * 60 * 1000);
  await banco
    .update(notificacoesProvedorPagamento)
    .set({
      tentativas,
      ultimoErro: motivo.slice(0, 200),
      proximaTentativaEm: new Date(Date.now() + esperaMs),
      ...(tentativas >= MAXIMO_TENTATIVAS_NOTIFICACAO ? { processadaEm: sql`now()` } : {}),
    })
    .where(eq(notificacoesProvedorPagamento.id, notificacao.id));
}

/* ---------- Conexões: renovação e revogação ---------- */

// A empresa desfez a autorização no provedor: todas as conexões com essa conta param de cobrar.
export async function revogarConexoesDaConta(banco: Banco, provedor: IdProvedorPagamento, contaExternaId: string): Promise<number> {
  return banco.transaction(async (tx) => {
    const revogadas = await tx
      .update(conexoesProvedorPagamento)
      .set({ revogadaEm: sql`now()`, atualizadoEm: sql`now()` })
      .where(and(eq(conexoesProvedorPagamento.provedor, provedor), eq(conexoesProvedorPagamento.contaExternaId, contaExternaId), isNull(conexoesProvedorPagamento.revogadaEm)))
      .returning({ empresaId: conexoesProvedorPagamento.empresaId });
    for (const { empresaId } of revogadas) await tx.insert(eventosProvedorPagamento).values({ empresaId, provedor, acao: "revogado" });
    return revogadas.length;
  });
}
