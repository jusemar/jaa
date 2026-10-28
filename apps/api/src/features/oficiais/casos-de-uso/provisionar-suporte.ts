import type { Banco } from "@jaa/banco";
import { empresas, identidades, identidadesOficiais, membrosEmpresa } from "@jaa/banco/schema";
import { sql } from "drizzle-orm";
import { CHAVE_FOTO_SUPORTE } from "../lib/arquivos-oficiais.js";
import { buscarIdentidadeOficial } from "../repositorios/repositorio-identidades-oficiais.js";

/*
 * PROVISIONAR o Suporte oficial — por script controlado (e pelos testes), nunca por rota.
 * Numa transação: empresa técnica (slug reservado "suporte") → identidade empresarial "Suporte"
 * (@suporte, foto oficial) → vínculo do OPERADOR em `membros_empresa` → marca oficial. Se o Suporte já
 * existe, só garante o vínculo do operador (é assim que outra conta autorizada passa a operá-lo).
 * Idempotente. O operador é a conta (`usuarioId`), nunca aparece para quem conversa.
 */
export const SUPORTE = { nome: "Suporte", nomeUsuario: "suporte", slug: "suporte" } as const;

export async function provisionarSuporte(banco: Banco, operadorUsuarioId: string): Promise<{ identidadeId: string; criado: boolean }> {
  return banco.transaction(async (transacao) => {
    // Duas execuções ao mesmo tempo não criam dois Suportes (o banco também impede: um por papel).
    await transacao.execute(sql`select pg_advisory_xact_lock(hashtextextended('jaa:provisionar-suporte', 0))`);
    const existente = await buscarIdentidadeOficial(transacao, "suporte");
    if (existente) {
      const [empresa] = await transacao.select({ id: identidades.empresaId }).from(identidades).where(sql`${identidades.id} = ${existente.identidadeId}`);
      if (!empresa?.id) throw new Error("Identidade oficial sem empresa técnica.");
      await transacao.insert(membrosEmpresa).values({ empresaId: empresa.id, usuarioId: operadorUsuarioId, papel: "proprietario" }).onConflictDoNothing();
      return { identidadeId: existente.identidadeId, criado: false };
    }
    const [empresa] = await transacao.insert(empresas).values({ slug: SUPORTE.slug }).returning({ id: empresas.id });
    if (!empresa) throw new Error("Empresa técnica do Suporte não criada.");
    const [identidade] = await transacao
      .insert(identidades)
      .values({ tipo: "empresarial", empresaId: empresa.id, nomeExibicao: SUPORTE.nome, nomeUsuario: SUPORTE.nomeUsuario, fotoChave: CHAVE_FOTO_SUPORTE })
      .returning({ id: identidades.id });
    if (!identidade) throw new Error("Identidade do Suporte não criada.");
    await transacao.insert(membrosEmpresa).values({ empresaId: empresa.id, usuarioId: operadorUsuarioId, papel: "proprietario" });
    await transacao.insert(identidadesOficiais).values({ identidadeId: identidade.id, papel: "suporte" });
    return { identidadeId: identidade.id, criado: true };
  });
}
