import { palavrasChavePerfil, servicosOferecidos } from "@jaa/banco/schema";
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import { agendaDaAtividade, perfilDaAtividade } from "../../agendas/repositorios/repositorio-agendas.js";
import type { Executor } from "./repositorio-perfis-profissionais.js";

/*
 * PERSISTÊNCIA do que o profissional OFERECE além do catálogo: serviços oferecidos (por atividade do
 * perfil) e palavras-chave livres (do perfil). Escopo sempre pelo perfil/atividade do dono, já
 * resolvidos pelo caso de uso a partir da sessão.
 */

export type ServicoOferecidoRegistro = typeof servicosOferecidos.$inferSelect;

// O Drizzle encapsula o erro do driver `pg` em `cause`. Devolve o nome da restrição violada, se houver.
// 23505 = valor repetido; 23514 = CHECK; 23001 = FK com ON DELETE RESTRICT; 23P01 = conflito (exclusion_violation).
export function restricaoViolada(erro: unknown, codigo: "23505" | "23514" | "23001" | "23P01"): string | null {
  for (const candidato of [erro, erro instanceof Error ? erro.cause : undefined]) {
    if (typeof candidato === "object" && candidato !== null && "code" in candidato && candidato.code === codigo && "constraint" in candidato && typeof candidato.constraint === "string") {
      return candidato.constraint;
    }
  }
  return null;
}

/* ---------- Serviços oferecidos ---------- */

export function contarServicosOferecidosDaAtividade(banco: Executor, servicoPerfilId: string): Promise<number> {
  return banco
    .select({ total: count() })
    .from(servicosOferecidos)
    .where(eq(servicosOferecidos.servicoPerfilId, servicoPerfilId))
    .then(([linha]) => linha?.total ?? 0);
}

export async function proximaOrdemDaAtividade(banco: Executor, servicoPerfilId: string): Promise<number> {
  const [linha] = await banco
    .select({ maior: sql<number | null>`max(${servicosOferecidos.ordem})` })
    .from(servicosOferecidos)
    .where(eq(servicosOferecidos.servicoPerfilId, servicoPerfilId));
  return linha?.maior === null || linha?.maior === undefined ? 0 : Number(linha.maior) + 1;
}

export async function inserirServicoOferecido(
  banco: Executor,
  dados: Pick<ServicoOferecidoRegistro, "servicoPerfilId" | "nome" | "descricao" | "precoCentavos" | "duracaoMinutos" | "ordem">,
): Promise<string> {
  // Agenda e perfil (se houver) são os da atividade: quem chama só diz qual atividade.
  const [linha] = await banco.insert(servicosOferecidos).values({ ...dados, agendaId: agendaDaAtividade(dados.servicoPerfilId), perfilId: perfilDaAtividade(dados.servicoPerfilId) }).returning({ id: servicosOferecidos.id });
  if (!linha) throw new Error("Serviço oferecido não criado.");
  return linha.id;
}

// Só existe se for DESTA atividade (que já é do perfil do dono).
export async function buscarServicoOferecidoDaAtividade(banco: Executor, servicoPerfilId: string, servicoOferecidoId: string) {
  const [linha] = await banco
    .select({ id: servicosOferecidos.id })
    .from(servicosOferecidos)
    .where(and(eq(servicosOferecidos.id, servicoOferecidoId), eq(servicosOferecidos.servicoPerfilId, servicoPerfilId)));
  return linha ?? null;
}

export async function atualizarServicoOferecido(
  banco: Executor,
  servicoOferecidoId: string,
  dados: Partial<Pick<ServicoOferecidoRegistro, "nome" | "descricao" | "precoCentavos" | "duracaoMinutos" | "ativo" | "ordem">>,
): Promise<void> {
  await banco.update(servicosOferecidos).set(dados).where(eq(servicosOferecidos.id, servicoOferecidoId));
}

export async function removerServicoOferecido(banco: Executor, servicoPerfilId: string, servicoOferecidoId: string): Promise<boolean> {
  const removidos = await banco
    .delete(servicosOferecidos)
    .where(and(eq(servicosOferecidos.id, servicoOferecidoId), eq(servicosOferecidos.servicoPerfilId, servicoPerfilId)))
    .returning({ id: servicosOferecidos.id });
  return removidos.length > 0;
}

export async function listarIdsServicosOferecidosDaAtividade(banco: Executor, servicoPerfilId: string): Promise<string[]> {
  const linhas = await banco.select({ id: servicosOferecidos.id }).from(servicosOferecidos).where(eq(servicosOferecidos.servicoPerfilId, servicoPerfilId));
  return linhas.map((linha) => linha.id);
}

/** Leitura do DONO: serviços oferecidos das atividades, na ordem de exibição (uma consulta). */
export async function listarServicosOferecidosDasAtividades(banco: Executor, servicoPerfilIds: string[]) {
  if (servicoPerfilIds.length === 0) return [];
  return banco
    .select({
      id: servicosOferecidos.id,
      servicoPerfilId: servicosOferecidos.servicoPerfilId,
      nome: servicosOferecidos.nome,
      descricao: servicosOferecidos.descricao,
      precoCentavos: servicosOferecidos.precoCentavos,
      duracaoMinutos: servicosOferecidos.duracaoMinutos,
      ativo: servicosOferecidos.ativo,
    })
    .from(servicosOferecidos)
    .where(inArray(servicosOferecidos.servicoPerfilId, servicoPerfilIds))
    .orderBy(asc(servicosOferecidos.ordem), asc(servicosOferecidos.id));
}

/* ---------- Palavras-chave ---------- */

export async function substituirPalavrasChave(banco: Executor, perfilId: string, palavras: readonly string[]): Promise<void> {
  await banco.delete(palavrasChavePerfil).where(eq(palavrasChavePerfil.perfilId, perfilId));
  if (palavras.length === 0) return;
  await banco.insert(palavrasChavePerfil).values(palavras.map((termo) => ({ perfilId, termo })));
}

// Na ordem em que foram cadastradas (uuidv7 é cronológico; a lista é gravada de uma vez, em ordem).
export async function listarPalavrasChave(banco: Executor, perfilId: string): Promise<string[]> {
  const linhas = await banco
    .select({ termo: palavrasChavePerfil.termo })
    .from(palavrasChavePerfil)
    .where(eq(palavrasChavePerfil.perfilId, perfilId))
    .orderBy(asc(palavrasChavePerfil.id));
  return linhas.map((linha) => linha.termo);
}
