import type { Banco } from "@jaa/banco";
import { identidades } from "@jaa/banco/schema";
import { nomeUsuarioSchema, type DisponibilidadeNomeUsuarioEmpresa } from "@jaa/contratos";
import { eq } from "drizzle-orm";

/*
 * O @usuario escolhido para a NOVA empresa está livre? Só ORIENTA quem cria (o Link do Jaa da empresa é
 * `<site>/@usuario`): a palavra final é do índice único do banco na criação, inclusive em corrida. Não diz
 * de QUEM é o @usuario em uso — só que não dá para usar —, a mesma informação que a criação já devolveria.
 */
export async function disponibilidadeDoNomeUsuario(banco: Banco, digitado: string): Promise<DisponibilidadeNomeUsuarioEmpresa> {
  const lido = nomeUsuarioSchema.safeParse(digitado);
  if (!lido.success) return { nomeUsuario: digitado.trim(), situacao: "invalido", mensagem: lido.error.issues[0]?.message ?? "@usuario inválido." };
  const [existente] = await banco.select({ id: identidades.id }).from(identidades).where(eq(identidades.nomeUsuario, lido.data)).limit(1);
  return existente
    ? { nomeUsuario: lido.data, situacao: "em-uso", mensagem: "Este @usuario já está em uso. Escolha outro." }
    : { nomeUsuario: lido.data, situacao: "disponivel", mensagem: null };
}
