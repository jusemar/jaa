import type { Banco } from "@jaa/banco";
import { preferenciasPush } from "@jaa/banco/schema";
import { PREFERENCIAS_PUSH_PADRAO, type AtualizarPreferenciasPushEntrada, type PreferenciasPush } from "@jaa/contratos";
import { eq, sql } from "drizzle-orm";

// Sem linha gravada = os padrões (som ligado): a conta só ganha linha quando muda alguma escolha.
export async function lerPreferenciasPush(banco: Banco, usuarioId: string): Promise<PreferenciasPush> {
  const [linha] = await banco
    .select({ somMensagens: preferenciasPush.somMensagens, somAgendamentos: preferenciasPush.somAgendamentos })
    .from(preferenciasPush)
    .where(eq(preferenciasPush.usuarioId, usuarioId));
  return linha ?? PREFERENCIAS_PUSH_PADRAO;
}

// Grava só o que veio: mudar o som de Mensagens não mexe no de Agendamentos.
export async function salvarPreferenciasPush(banco: Banco, usuarioId: string, entrada: AtualizarPreferenciasPushEntrada): Promise<PreferenciasPush> {
  const alteradas = {
    ...(entrada.somMensagens === undefined ? {} : { somMensagens: entrada.somMensagens }),
    ...(entrada.somAgendamentos === undefined ? {} : { somAgendamentos: entrada.somAgendamentos }),
  };
  const [linha] = await banco
    .insert(preferenciasPush)
    .values({ usuarioId, ...PREFERENCIAS_PUSH_PADRAO, ...alteradas })
    .onConflictDoUpdate({ target: preferenciasPush.usuarioId, set: { ...alteradas, atualizadoEm: sql`now()` } })
    .returning({ somMensagens: preferenciasPush.somMensagens, somAgendamentos: preferenciasPush.somAgendamentos });
  if (!linha) throw new Error("Preferências de push não gravadas.");
  return linha;
}
