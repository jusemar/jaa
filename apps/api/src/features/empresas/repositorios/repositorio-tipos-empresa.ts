import type { Banco } from "@jaa/banco";
import { capacidadesEmpresa, empresas, tiposEmpresa, tiposEmpresaCapacidades } from "@jaa/banco/schema";
import { ordenarCapacidades, type CapacidadeEmpresa, type SegmentoEmpresa } from "@jaa/contratos";
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

type Executor = Pick<Banco, "select" | "insert" | "delete" | "update" | "execute">;

export interface TipoEmpresaRegistro {
  id: string;
  segmento: SegmentoEmpresa;
  codigo: string;
  nome: string;
  descricao: string | null;
  exigeDescricao: boolean;
  ativo: boolean;
  capacidadesPadrao: CapacidadeEmpresa[];
}

async function comCapacidadesPadrao(banco: Executor, tipos: Omit<TipoEmpresaRegistro, "capacidadesPadrao">[]): Promise<TipoEmpresaRegistro[]> {
  if (tipos.length === 0) return [];
  const linhas = await banco
    .select({ tipoEmpresaId: tiposEmpresaCapacidades.tipoEmpresaId, capacidade: tiposEmpresaCapacidades.capacidade })
    .from(tiposEmpresaCapacidades)
    .where(inArray(tiposEmpresaCapacidades.tipoEmpresaId, tipos.map((tipo) => tipo.id)));
  return tipos.map((tipo) => ({ ...tipo, capacidadesPadrao: ordenarCapacidades(linhas.filter((linha) => linha.tipoEmpresaId === tipo.id).map((linha) => linha.capacidade)) }));
}

const colunasTipo = {
  id: tiposEmpresa.id,
  segmento: tiposEmpresa.segmento,
  codigo: tiposEmpresa.codigo,
  nome: tiposEmpresa.nome,
  descricao: tiposEmpresa.descricao,
  exigeDescricao: tiposEmpresa.exigeDescricao,
  ativo: tiposEmpresa.ativo,
};

// Tipos que podem ser ESCOLHIDOS agora, na ordem de apresentação.
export async function listarTiposAtivos(banco: Executor): Promise<TipoEmpresaRegistro[]> {
  const tipos = await banco.select(colunasTipo).from(tiposEmpresa).where(eq(tiposEmpresa.ativo, true)).orderBy(asc(tiposEmpresa.ordem), asc(tiposEmpresa.nome));
  return comCapacidadesPadrao(banco, tipos);
}

// Só tipo ATIVO pode ser escolhido (criar ou trocar); empresas antigas mantêm o tipo desativado que já têm.
export async function buscarTipoAtivo(banco: Executor, tipoEmpresaId: string): Promise<TipoEmpresaRegistro | null> {
  const [tipo] = await banco
    .select(colunasTipo)
    .from(tiposEmpresa)
    .where(and(eq(tiposEmpresa.id, tipoEmpresaId), eq(tiposEmpresa.ativo, true)))
    .limit(1);
  return tipo ? ((await comCapacidadesPadrao(banco, [tipo]))[0] ?? null) : null;
}

export async function capacidadesDaEmpresa(banco: Executor, empresaId: string): Promise<CapacidadeEmpresa[]> {
  const linhas = await banco.select({ capacidade: capacidadesEmpresa.capacidade }).from(capacidadesEmpresa).where(eq(capacidadesEmpresa.empresaId, empresaId));
  return ordenarCapacidades(linhas.map((linha) => linha.capacidade));
}

/** O segmento do TIPO da empresa (Alimentação, Comércio, Serviços); null = empresa sem tipo. */
export async function segmentoDaEmpresa(banco: Executor, empresaId: string): Promise<SegmentoEmpresa | null> {
  const [linha] = await banco.select({ segmento: tiposEmpresa.segmento }).from(empresas).innerJoin(tiposEmpresa, eq(tiposEmpresa.id, empresas.tipoEmpresaId)).where(eq(empresas.id, empresaId));
  return linha?.segmento ?? null;
}

export async function empresaTemCapacidade(banco: Executor, empresaId: string, capacidade: CapacidadeEmpresa): Promise<boolean> {
  const [linha] = await banco
    .select({ capacidade: capacidadesEmpresa.capacidade })
    .from(capacidadesEmpresa)
    .where(and(eq(capacidadesEmpresa.empresaId, empresaId), eq(capacidadesEmpresa.capacidade, capacidade)))
    .limit(1);
  return Boolean(linha);
}

// Capacidades da empresa como lista JSON, para leituras em lote (sem N+1).
export const capacidadesDaEmpresaSql = (empresaId: PgColumn): SQL<CapacidadeEmpresa[]> =>
  sql<CapacidadeEmpresa[]>`coalesce((select array_agg(${capacidadesEmpresa.capacidade}::text order by ${capacidadesEmpresa.capacidade}) from ${capacidadesEmpresa} where ${capacidadesEmpresa.empresaId} = ${empresaId}), '{}')`.mapWith(
    (valor: string[] | null) => ordenarCapacidades((valor ?? []) as CapacidadeEmpresa[]),
  );

// Trava a empresa (linha) para mudar tipo/capacidades sem corrida entre dois gestores.
export async function travarEmpresa(banco: Executor, empresaId: string): Promise<void> {
  await banco.execute(sql`select 1 from ${empresas} where ${empresas.id} = ${empresaId} for update`);
}

export async function inserirCapacidades(banco: Executor, empresaId: string, capacidades: readonly { capacidade: CapacidadeEmpresa; origem: "padrao" | "manual" }[]): Promise<void> {
  if (capacidades.length === 0) return;
  await banco
    .insert(capacidadesEmpresa)
    .values(capacidades.map((item) => ({ empresaId, ...item })))
    .onConflictDoNothing();
}

export async function removerCapacidades(banco: Executor, empresaId: string, capacidades: readonly CapacidadeEmpresa[]): Promise<void> {
  if (capacidades.length === 0) return;
  await banco.delete(capacidadesEmpresa).where(and(eq(capacidadesEmpresa.empresaId, empresaId), inArray(capacidadesEmpresa.capacidade, [...capacidades])));
}

export async function gravarTipoDaEmpresa(banco: Executor, empresaId: string, tipoEmpresaId: string, tipoDescricao: string | null): Promise<void> {
  await banco.update(empresas).set({ tipoEmpresaId, tipoDescricao, atualizadoEm: new Date() }).where(eq(empresas.id, empresaId));
}
