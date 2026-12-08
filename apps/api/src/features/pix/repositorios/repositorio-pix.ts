import type { Banco } from "@jaa/banco";
import { alteracoesRecebimentoPix, basesEmpresa, cobrancasPix, identidades, recebimentosPixEmpresa } from "@jaa/banco/schema";
import type { TipoChavePix } from "@jaa/contratos";
import { and, eq } from "drizzle-orm";

export type RecebimentoPixRegistro = typeof recebimentosPixEmpresa.$inferSelect;
export type CobrancaPixRegistro = typeof cobrancasPix.$inferSelect;

export async function buscarRecebimentoPix(banco: Banco, empresaId: string): Promise<RecebimentoPixRegistro | null> {
  const [linha] = await banco.select().from(recebimentosPixEmpresa).where(eq(recebimentosPixEmpresa.empresaId, empresaId)).limit(1);
  return linha ?? null;
}

// Só a existência (página pública e criação da Compra Rápida): uma leitura pela chave primária.
export async function empresaTemRecebimentoPix(banco: Banco, empresaId: string): Promise<boolean> {
  const [linha] = await banco.select({ empresaId: recebimentosPixEmpresa.empresaId }).from(recebimentosPixEmpresa).where(eq(recebimentosPixEmpresa.empresaId, empresaId)).limit(1);
  return Boolean(linha);
}

// Só o FINAL da chave vai ao histórico: basta para reconhecer a troca sem guardar a chave de novo.
export function finalDaChave(chave: string): string {
  return chave.slice(-4);
}

/*
 * Gravar e registrar a alteração são UMA transação: não existe chave trocada sem rastro. A trava da linha
 * (`for update`) decide "cadastrada" × "alterada" sem corrida entre duas gravações simultâneas.
 */
export async function salvarRecebimentoPix(
  banco: Banco,
  dados: { empresaId: string; tipoChave: TipoChavePix; chave: string; nomeRecebedor: string; cidade: string; usuarioId: string },
): Promise<RecebimentoPixRegistro> {
  const valores = { tipoChave: dados.tipoChave, chave: dados.chave, nomeRecebedor: dados.nomeRecebedor, cidade: dados.cidade, atualizadoPorUsuarioId: dados.usuarioId };
  return banco.transaction(async (tx) => {
    const [anterior] = await tx.select({ empresaId: recebimentosPixEmpresa.empresaId }).from(recebimentosPixEmpresa).where(eq(recebimentosPixEmpresa.empresaId, dados.empresaId)).for("update");
    const [linha] = await tx
      .insert(recebimentosPixEmpresa)
      .values({ empresaId: dados.empresaId, ...valores })
      .onConflictDoUpdate({ target: recebimentosPixEmpresa.empresaId, set: { ...valores, atualizadoEm: new Date() } })
      .returning();
    if (!linha) throw new Error("recebimento Pix não gravado");
    await tx.insert(alteracoesRecebimentoPix).values({
      empresaId: dados.empresaId,
      usuarioId: dados.usuarioId,
      acao: anterior ? "alterada" : "cadastrada",
      tipoChave: dados.tipoChave,
      finalChave: finalDaChave(dados.chave),
    });
    return linha;
  });
}

export async function removerRecebimentoPix(banco: Banco, empresaId: string, usuarioId: string): Promise<void> {
  await banco.transaction(async (tx) => {
    const [removido] = await tx.delete(recebimentosPixEmpresa).where(eq(recebimentosPixEmpresa.empresaId, empresaId)).returning({ tipoChave: recebimentosPixEmpresa.tipoChave, chave: recebimentosPixEmpresa.chave });
    if (removido) await tx.insert(alteracoesRecebimentoPix).values({ empresaId, usuarioId, acao: "removida", tipoChave: removido.tipoChave, finalChave: finalDaChave(removido.chave) });
  });
}

/*
 * Sugestão para o primeiro cadastro: o nome da empresa (identidade empresarial) e a cidade do perfil dela
 * ou, sem ela, a da base. Só leitura; quem decide o que grava é a pessoa, no formulário.
 */
export async function dadosParaSugestaoPix(banco: Banco, empresaId: string): Promise<{ nome: string; cidade: string | null } | null> {
  const [linha] = await banco
    .select({ nome: identidades.nomeExibicao, cidadePerfil: identidades.cidade, cidadeBase: basesEmpresa.cidade })
    .from(identidades)
    .leftJoin(basesEmpresa, eq(basesEmpresa.empresaId, identidades.empresaId))
    .where(and(eq(identidades.empresaId, empresaId), eq(identidades.tipo, "empresarial")))
    .limit(1);
  return linha ? { nome: linha.nome, cidade: linha.cidadePerfil ?? linha.cidadeBase ?? null } : null;
}

export async function buscarCobrancaPix(banco: Banco, empresaId: string, pedidoId: string): Promise<CobrancaPixRegistro | null> {
  const [linha] = await banco
    .select()
    .from(cobrancasPix)
    .where(and(eq(cobrancasPix.pedidoId, pedidoId), eq(cobrancasPix.empresaId, empresaId)))
    .limit(1);
  return linha ?? null;
}

/*
 * Grava a cobrança do pedido UMA vez. Duas leituras simultâneas do mesmo pedido não geram dois códigos:
 * quem chega depois perde no `on conflict` e lê a que ficou.
 */
export async function congelarCobrancaPix(
  banco: Banco,
  dados: { pedidoId: string; empresaId: string; txid: string; valorCentavos: number; copiaECola: string },
): Promise<CobrancaPixRegistro | null> {
  await banco.insert(cobrancasPix).values(dados).onConflictDoNothing({ target: cobrancasPix.pedidoId });
  return buscarCobrancaPix(banco, dados.empresaId, dados.pedidoId);
}
