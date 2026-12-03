import type { Banco } from "@jaa/banco";
import { empresas, identidades, identidadesOficiais, limitesEmpresasConta, membrosEmpresa, tiposEmpresa } from "@jaa/banco/schema";
import { CAPACIDADES_SEM_TIPO, type CapacidadeEmpresa, type PapelIdentidadeOficial, type PapelMembroEmpresa, type SegmentoEmpresa } from "@jaa/contratos";
import { and, asc, count, eq, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { capacidadesDaEmpresaSql, inserirCapacidades } from "./repositorio-tipos-empresa.js";

// A empresa NÃO é a empresa técnica de uma identidade oficial (ex.: Suporte).
const naoEhEmpresaOficial = (empresaId: PgColumn): SQL =>
  sql`not exists (select 1 from ${identidadesOficiais} join ${identidades} oficial_identidade on oficial_identidade.id = ${identidadesOficiais.identidadeId} where oficial_identidade.empresa_id = ${empresaId})`;

// Empresa como vista por um membro: dados da empresa + identidade empresarial + papel do membro.
export interface EmpresaDoMembroRegistro {
  id: string;
  slug: string;
  status: "ativa";
  criadoEm: Date;
  atualizadoEm: Date;
  identidadeId: string;
  nome: string;
  nomeUsuario: string;
  papel: PapelMembroEmpresa;
  // Identidade OFICIAL do Jaaa (ex.: "suporte"): a empresa é só técnica. null = empresa comum.
  oficial: PapelIdentidadeOficial | null;
  // Tipo principal (null = anterior aos tipos) e as capacidades EFETIVAS.
  tipo: { id: string; segmento: SegmentoEmpresa; codigo: string; nome: string; exigeDescricao: boolean } | null;
  tipoDescricao: string | null;
  capacidades: CapacidadeEmpresa[];
}

export type ViolacaoUnicaEmpresa = "slug" | "nomeUsuario";

const RESTRICOES_UNICAS = new Map<string, ViolacaoUnicaEmpresa>([
  ["empresas_slug_unico", "slug"],
  ["identidades_nome_usuario_unico", "nomeUsuario"],
]);

export class ErroViolacaoUnicaEmpresa extends Error {
  constructor(readonly violacao: ViolacaoUnicaEmpresa) {
    super(`Violação de unicidade ao gravar empresa: ${violacao}`);
  }
}

function violacaoUnica(erro: unknown): ViolacaoUnicaEmpresa | null {
  for (const candidato of [erro, erro instanceof Error ? erro.cause : undefined]) {
    if (typeof candidato === "object" && candidato !== null && "code" in candidato && candidato.code === "23505" && "constraint" in candidato) {
      return typeof candidato.constraint === "string" ? (RESTRICOES_UNICAS.get(candidato.constraint) ?? null) : null;
    }
  }
  return null;
}

const colunasEmpresaDoMembro = {
  id: empresas.id,
  slug: empresas.slug,
  status: empresas.status,
  criadoEm: empresas.criadoEm,
  atualizadoEm: empresas.atualizadoEm,
  identidadeId: identidades.id,
  nome: identidades.nomeExibicao,
  nomeUsuario: identidades.nomeUsuario,
  papel: membrosEmpresa.papel,
  oficial: identidadesOficiais.papel,
  tipoId: tiposEmpresa.id,
  tipoSegmento: tiposEmpresa.segmento,
  tipoCodigo: tiposEmpresa.codigo,
  tipoNome: tiposEmpresa.nome,
  tipoExigeDescricao: tiposEmpresa.exigeDescricao,
  tipoDescricao: empresas.tipoDescricao,
  capacidades: capacidadesDaEmpresaSql(empresas.id),
};

function paraRegistro(linha: Omit<EmpresaDoMembroRegistro, "tipo"> & { tipoId: string | null; tipoSegmento: SegmentoEmpresa | null; tipoCodigo: string | null; tipoNome: string | null; tipoExigeDescricao: boolean | null }): EmpresaDoMembroRegistro {
  const { tipoId, tipoSegmento, tipoCodigo, tipoNome, tipoExigeDescricao, ...resto } = linha;
  return {
    ...resto,
    tipo: tipoId && tipoSegmento && tipoCodigo && tipoNome ? { id: tipoId, segmento: tipoSegmento, codigo: tipoCodigo, nome: tipoNome, exigeDescricao: tipoExigeDescricao ?? false } : null,
  };
}

/**
 * Fundação da empresa numa ÚNICA transação: empresa → identidade empresarial → vínculo de proprietário.
 * Qualquer falha desfaz tudo; o banco ainda confere no commit (trigger diferido) que a empresa tem
 * identidade e proprietário. `usuarioId` vem da sessão.
 */
/**
 * Teto EFETIVO de empresas criadas por esta conta: a regra (`padrao`) ou, se maior, a exceção da operação
 * em `limites_empresas_conta`. Mesma conta que a criação faz dentro da transação.
 */
export async function maximoEmpresasCriadasDaConta(banco: Banco, usuarioId: string, padrao: number): Promise<number> {
  const [excecao] = await banco
    .select({ maximo: limitesEmpresasConta.maximoEmpresasCriadas })
    .from(limitesEmpresasConta)
    .where(eq(limitesEmpresasConta.usuarioId, usuarioId));
  return Math.max(padrao, excecao?.maximo ?? 0);
}

/** A conta já é proprietária de `maximo` empresas: não cria outra. */
export class ErroLimiteDeEmpresas extends Error {}

/**
 * `maximoCriadas`: teto de empresas de que a conta pode ser PROPRIETÁRIA. Conferido DENTRO da transação,
 * com uma trava por conta — duas criações simultâneas da mesma pessoa não passam as duas. Sem o teto
 * (infraestrutura e preparação de testes) a inserção é direta.
 */
export async function inserirEmpresaComProprietario(
  banco: Banco,
  {
    usuarioId,
    nome,
    nomeUsuario,
    slug,
    tipoEmpresaId = null,
    tipoDescricao = null,
    // Sem lista explícita: o que toda empresa sempre teve (cliente antigo, testes, infraestrutura).
    capacidades = CAPACIDADES_SEM_TIPO.map((capacidade) => ({ capacidade, origem: "padrao" as const })),
  }: {
    usuarioId: string;
    nome: string;
    nomeUsuario: string;
    slug: string;
    tipoEmpresaId?: string | null;
    tipoDescricao?: string | null;
    capacidades?: readonly { capacidade: CapacidadeEmpresa; origem: "padrao" | "manual" }[];
  },
  { maximoCriadas }: { maximoCriadas?: number } = {},
): Promise<string> {
  try {
    return await banco.transaction(async (transacao) => {
      if (maximoCriadas !== undefined) {
        await transacao.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`jaa:criar-empresa:${usuarioId}`}, 0))`);
        const [criadas] = await transacao
          .select({ total: count() })
          .from(membrosEmpresa)
          // A empresa técnica de uma identidade OFICIAL (ex.: Suporte) não conta no teto de quem a opera.
          .where(and(eq(membrosEmpresa.usuarioId, usuarioId), eq(membrosEmpresa.papel, "proprietario"), naoEhEmpresaOficial(membrosEmpresa.empresaId)));
        // Exceção da operação para ESTA conta (`limites_empresas_conta`): só amplia, nunca reduz a regra.
        const [excecao] = await transacao
          .select({ maximo: limitesEmpresasConta.maximoEmpresasCriadas })
          .from(limitesEmpresasConta)
          .where(eq(limitesEmpresasConta.usuarioId, usuarioId));
        if ((criadas?.total ?? 0) >= Math.max(maximoCriadas, excecao?.maximo ?? 0)) throw new ErroLimiteDeEmpresas();
      }
      const [empresa] = await transacao.insert(empresas).values({ slug, tipoEmpresaId, tipoDescricao }).returning({ id: empresas.id });
      if (!empresa) throw new Error("Inserção de empresa não retornou registro.");
      await transacao.insert(identidades).values({ tipo: "empresarial", empresaId: empresa.id, nomeExibicao: nome, nomeUsuario });
      await transacao.insert(membrosEmpresa).values({ empresaId: empresa.id, usuarioId, papel: "proprietario" });
      // Na MESMA transação: a empresa já nasce com as capacidades coerentes (o banco confere no commit).
      await inserirCapacidades(transacao, empresa.id, capacidades);
      return empresa.id;
    });
  } catch (erro) {
    const violacao = violacaoUnica(erro);
    if (violacao) throw new ErroViolacaoUnicaEmpresa(violacao);
    throw erro;
  }
}

// Empresas que a conta pode operar (qualquer papel), da mais antiga para a mais nova.
export async function listarEmpresasDoUsuario(banco: Banco, usuarioId: string): Promise<EmpresaDoMembroRegistro[]> {
  const linhas = await banco
    .select(colunasEmpresaDoMembro)
    .from(membrosEmpresa)
    .innerJoin(empresas, eq(empresas.id, membrosEmpresa.empresaId))
    .innerJoin(identidades, eq(identidades.empresaId, empresas.id))
    .leftJoin(identidadesOficiais, eq(identidadesOficiais.identidadeId, identidades.id))
    .leftJoin(tiposEmpresa, eq(tiposEmpresa.id, empresas.tipoEmpresaId))
    .where(eq(membrosEmpresa.usuarioId, usuarioId))
    .orderBy(asc(empresas.criadoEm), asc(empresas.id));
  return linhas.map(paraRegistro);
}

// Só devolve a empresa se a conta for membro dela; caso contrário null (sem revelar existência).
export async function buscarEmpresaDoUsuario(banco: Banco, usuarioId: string, empresaId: string): Promise<EmpresaDoMembroRegistro | null> {
  const [empresa] = await banco
    .select(colunasEmpresaDoMembro)
    .from(membrosEmpresa)
    .innerJoin(empresas, eq(empresas.id, membrosEmpresa.empresaId))
    .innerJoin(identidades, eq(identidades.empresaId, empresas.id))
    .leftJoin(identidadesOficiais, eq(identidadesOficiais.identidadeId, identidades.id))
    .leftJoin(tiposEmpresa, eq(tiposEmpresa.id, empresas.tipoEmpresaId))
    .where(and(eq(membrosEmpresa.usuarioId, usuarioId), eq(membrosEmpresa.empresaId, empresaId)))
    .limit(1);
  return empresa ? paraRegistro(empresa) : null;
}

export async function buscarPapelDoUsuarioNaEmpresa(banco: Banco, usuarioId: string, empresaId: string): Promise<PapelMembroEmpresa | null> {
  const [membro] = await banco
    .select({ papel: membrosEmpresa.papel })
    .from(membrosEmpresa)
    .where(and(eq(membrosEmpresa.usuarioId, usuarioId), eq(membrosEmpresa.empresaId, empresaId)))
    .limit(1);
  return membro?.papel ?? null;
}

// Identidade empresarial → empresa dona (null se a identidade não for empresarial).
export async function buscarEmpresaDaIdentidade(banco: Banco, identidadeId: string): Promise<string | null> {
  const [identidade] = await banco
    .select({ empresaId: identidades.empresaId })
    .from(identidades)
    .where(and(eq(identidades.id, identidadeId), eq(identidades.tipo, "empresarial")))
    .limit(1);
  return identidade?.empresaId ?? null;
}

// Atualiza dados básicos numa transação: nome (na identidade empresarial) e/ou slug (na empresa).
export async function atualizarDadosBasicosEmpresa(banco: Banco, empresaId: string, dados: { nome?: string | undefined; slug?: string | undefined }) {
  try {
    await banco.transaction(async (transacao) => {
      if (dados.nome !== undefined) {
        await transacao.update(identidades).set({ nomeExibicao: dados.nome }).where(eq(identidades.empresaId, empresaId));
      }
      await transacao
        .update(empresas)
        .set({ ...(dados.slug !== undefined ? { slug: dados.slug } : {}), atualizadoEm: new Date() })
        .where(eq(empresas.id, empresaId));
    });
  } catch (erro) {
    const violacao = violacaoUnica(erro);
    if (violacao) throw new ErroViolacaoUnicaEmpresa(violacao);
    throw erro;
  }
}
