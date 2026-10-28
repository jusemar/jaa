import type { Banco } from "@jaa/banco";
import { identidades, identidadesOficiais } from "@jaa/banco/schema";
import type { PapelIdentidadeOficial } from "@jaa/contratos";
import { eq, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

/*
 * IDENTIDADES OFICIAIS do Jaaa (ex.: Suporte) — o ÚNICO lugar que sabe o que é "oficial". Por baixo
 * são identidades empresariais (operadas por membros da empresa técnica); a marca em
 * `identidades_oficiais` tira delas o comércio e a vitrine.
 */

type Executor = Banco | Parameters<Parameters<Banco["transaction"]>[0]>[0];

/** Filtro SQL: a identidade NÃO é oficial (para consultas de comércio/vitrine). */
export function naoEhOficial(identidadeId: PgColumn): SQL {
  return sql`not exists (select 1 from ${identidadesOficiais} where ${identidadesOficiais.identidadeId} = ${identidadeId})`;
}

/** A identidade oficial de um papel (só dados públicos), ou null se ainda não foi criada. */
export async function buscarIdentidadeOficial(banco: Executor, papel: PapelIdentidadeOficial) {
  const [linha] = await banco
    .select({ identidadeId: identidades.id, nomeExibicao: identidades.nomeExibicao, nomeUsuario: identidades.nomeUsuario, fotoChave: identidades.fotoChave })
    .from(identidadesOficiais)
    .innerJoin(identidades, eq(identidades.id, identidadesOficiais.identidadeId))
    .where(eq(identidadesOficiais.papel, papel))
    .limit(1);
  return linha ?? null;
}

/** Papel oficial da identidade (null = identidade comum). */
export async function papelOficialDaIdentidade(banco: Executor, identidadeId: string): Promise<PapelIdentidadeOficial | null> {
  const [linha] = await banco.select({ papel: identidadesOficiais.papel }).from(identidadesOficiais).where(eq(identidadesOficiais.identidadeId, identidadeId)).limit(1);
  return linha?.papel ?? null;
}

/** A empresa (técnica) por trás de uma identidade oficial? */
export async function empresaEhOficial(banco: Executor, empresaId: string): Promise<boolean> {
  const [linha] = await banco
    .select({ um: sql<number>`1` })
    .from(identidadesOficiais)
    .innerJoin(identidades, eq(identidades.id, identidadesOficiais.identidadeId))
    .where(eq(identidades.empresaId, empresaId))
    .limit(1);
  return linha !== undefined;
}
