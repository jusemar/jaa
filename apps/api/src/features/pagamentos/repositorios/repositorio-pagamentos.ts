import type { Banco } from "@jaa/banco";
import { ativacoesProvedorPagamento, autorizacoesOauthPagamento, conexoesProvedorPagamento, eventosProvedorPagamento } from "@jaa/banco/schema";
import type { IdProvedorPagamento } from "@jaa/contratos";
import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";

export type ConexaoProvedorRegistro = typeof conexoesProvedorPagamento.$inferSelect;
export type AutorizacaoOauthRegistro = typeof autorizacoesOauthPagamento.$inferSelect;

// Sem linha = ATIVO (o Pix direto já funcionava antes da Central). Uma leitura pela chave primária.
export async function provedorEstaAtivo(banco: Banco, empresaId: string, provedor: IdProvedorPagamento): Promise<boolean> {
  const [linha] = await banco
    .select({ ativo: ativacoesProvedorPagamento.ativo })
    .from(ativacoesProvedorPagamento)
    .where(and(eq(ativacoesProvedorPagamento.empresaId, empresaId), eq(ativacoesProvedorPagamento.provedor, provedor)))
    .limit(1);
  return linha?.ativo ?? true;
}

// Grava a ativação e o rastro na mesma transação; repetir o estado atual não gera evento.
export async function definirAtivacaoProvedor(banco: Banco, dados: { empresaId: string; provedor: IdProvedorPagamento; ativo: boolean; usuarioId: string }): Promise<void> {
  await banco.transaction(async (tx) => {
    const [anterior] = await tx
      .select({ ativo: ativacoesProvedorPagamento.ativo })
      .from(ativacoesProvedorPagamento)
      .where(and(eq(ativacoesProvedorPagamento.empresaId, dados.empresaId), eq(ativacoesProvedorPagamento.provedor, dados.provedor)))
      .for("update");
    if ((anterior?.ativo ?? true) === dados.ativo) return;
    await tx
      .insert(ativacoesProvedorPagamento)
      .values({ empresaId: dados.empresaId, provedor: dados.provedor, ativo: dados.ativo, atualizadoPorUsuarioId: dados.usuarioId })
      .onConflictDoUpdate({
        target: [ativacoesProvedorPagamento.empresaId, ativacoesProvedorPagamento.provedor],
        set: { ativo: dados.ativo, atualizadoPorUsuarioId: dados.usuarioId, atualizadoEm: new Date() },
      });
    await tx.insert(eventosProvedorPagamento).values({ empresaId: dados.empresaId, provedor: dados.provedor, acao: dados.ativo ? "ativado" : "desativado", usuarioId: dados.usuarioId });
  });
}

export async function buscarConexaoProvedor(banco: Banco, empresaId: string, provedor: IdProvedorPagamento): Promise<ConexaoProvedorRegistro | null> {
  const [linha] = await banco
    .select()
    .from(conexoesProvedorPagamento)
    .where(and(eq(conexoesProvedorPagamento.empresaId, empresaId), eq(conexoesProvedorPagamento.provedor, provedor)))
    .limit(1);
  return linha ?? null;
}

// Início do OAuth: guarda só o HASH do `state`. Aproveita para apagar as autorizações vencidas da empresa.
export async function registrarAutorizacaoOauth(
  banco: Banco,
  dados: { estadoHash: string; empresaId: string; provedor: IdProvedorPagamento; usuarioId: string; codeVerifierCifrado: string; expiraEm: Date },
): Promise<void> {
  await banco.transaction(async (tx) => {
    await tx.delete(autorizacoesOauthPagamento).where(and(eq(autorizacoesOauthPagamento.empresaId, dados.empresaId), lt(autorizacoesOauthPagamento.expiraEm, new Date())));
    await tx.insert(autorizacoesOauthPagamento).values(dados);
  });
}

/*
 * CONSOME o `state`: marca como usado e devolve a autorização numa única instrução, só se ainda não foi
 * usada e não venceu. Dois retornos com o mesmo `state` (clique duplo, repetição maliciosa): só um passa.
 */
export async function consumirAutorizacaoOauth(banco: Banco, estadoHash: string, provedor: IdProvedorPagamento): Promise<AutorizacaoOauthRegistro | null> {
  const [linha] = await banco
    .update(autorizacoesOauthPagamento)
    .set({ usadoEm: sql`now()` })
    .where(
      and(
        eq(autorizacoesOauthPagamento.estadoHash, estadoHash),
        eq(autorizacoesOauthPagamento.provedor, provedor),
        isNull(autorizacoesOauthPagamento.usadoEm),
        gt(autorizacoesOauthPagamento.expiraEm, sql`now()`),
      ),
    )
    .returning();
  return linha ?? null;
}

export async function gravarConexaoProvedor(
  banco: Banco,
  dados: {
    empresaId: string;
    provedor: IdProvedorPagamento;
    contaExternaId: string;
    accessTokenCifrado: string;
    refreshTokenCifrado: string | null;
    escopo: string | null;
    modoTeste: boolean;
    expiraEm: Date | null;
    usuarioId: string;
  },
): Promise<"conectado" | "reconectado"> {
  return banco.transaction(async (tx) => {
    const [anterior] = await tx
      .select({ empresaId: conexoesProvedorPagamento.empresaId })
      .from(conexoesProvedorPagamento)
      .where(and(eq(conexoesProvedorPagamento.empresaId, dados.empresaId), eq(conexoesProvedorPagamento.provedor, dados.provedor)))
      .for("update");
    const { usuarioId, ...valores } = dados;
    const agora = new Date();
    // Reconectar limpa a revogação: é uma autorização nova da empresa.
    await tx
      .insert(conexoesProvedorPagamento)
      .values({ ...valores, revogadaEm: null, conectadoPorUsuarioId: usuarioId })
      .onConflictDoUpdate({
        target: [conexoesProvedorPagamento.empresaId, conexoesProvedorPagamento.provedor],
        set: { ...valores, revogadaEm: null, conectadoPorUsuarioId: usuarioId, conectadoEm: agora, atualizadoEm: agora },
      });
    const acao = anterior ? "reconectado" : "conectado";
    await tx.insert(eventosProvedorPagamento).values({ empresaId: dados.empresaId, provedor: dados.provedor, acao, usuarioId });
    return acao;
  });
}

// Apaga os tokens (nada de "desconectado" com token guardado). Devolve se havia conexão.
export async function removerConexaoProvedor(banco: Banco, dados: { empresaId: string; provedor: IdProvedorPagamento; usuarioId: string }): Promise<boolean> {
  return banco.transaction(async (tx) => {
    const removidas = await tx
      .delete(conexoesProvedorPagamento)
      .where(and(eq(conexoesProvedorPagamento.empresaId, dados.empresaId), eq(conexoesProvedorPagamento.provedor, dados.provedor)))
      .returning({ empresaId: conexoesProvedorPagamento.empresaId });
    if (removidas.length === 0) return false;
    await tx.insert(eventosProvedorPagamento).values({ empresaId: dados.empresaId, provedor: dados.provedor, acao: "desconectado", usuarioId: dados.usuarioId });
    return true;
  });
}
