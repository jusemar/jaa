import { agendas, configuracoesAgenda, empresas, identidades, perfisProfissionais, servicosOferecidos, servicosPerfil, servicosProfissionais } from "@jaa/banco/schema";
import { FUSO_HORARIO_PADRAO } from "@jaa/contratos";
import { and, asc, count, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Executor } from "../../profissionais/repositorios/repositorio-perfis-profissionais.js";

/*
 * AGENDA da identidade (transição perfil_id → agenda_id). A relação é PELA IDENTIDADE: a agenda de um
 * perfil é a agenda da identidade dona dele — nunca "a agenda de id igual ao do perfil" (isso só vale
 * para os dados migrados). Resolvida a agenda, o domínio da agenda (motor, ocupação, configuração,
 * bloqueios, listas, fuso) trabalha por agenda_id; o perfil fica para vitrine, busca e autorização.
 */

export type AgendaResolvida = { id: string; fusoHorario: string; ativa: boolean };

/**
 * DE QUEM é o que se grava na agenda: a agenda (obrigatória) e, quando existe, o Perfil Profissional da
 * mesma identidade (o banco confere). Sem perfil, a agenda vive sozinha.
 */
export type DonoNaAgenda = { agendaId: string; perfilId?: string | null };

/**
 * Uma atividade na agenda: do CATÁLOGO (`servicoId`) ou LIVRE (`nome` próprio, sem perfil). A mesma
 * atividade do catálogo e o mesmo nome livre não se repetem na agenda (índices únicos).
 */
export async function inserirAtividade(banco: Executor, dono: DonoNaAgenda, origem: { servicoId: string } | { nome: string }): Promise<string> {
  const [linha] = await banco
    .insert(servicosPerfil)
    .values({ agendaId: dono.agendaId, perfilId: dono.perfilId ?? null, ...("servicoId" in origem ? { servicoId: origem.servicoId } : { nome: origem.nome }) })
    .returning({ id: servicosPerfil.id });
  if (!linha) throw new Error("Atividade não criada.");
  return linha.id;
}

/* ---------- A agenda da identidade (ativar, desativar, fuso) ---------- */

/**
 * ATIVAR: a agenda da identidade passa a existir (ou volta) ATIVA, numa instrução só — chamar de novo,
 * ou em paralelo, dá a mesma agenda (índice único da identidade). Agenda nova nasce no fuso inicial
 * (`fusoInicialDaIdentidade`); depois o fuso é DELA (reativar não o troca).
 */
export async function ativarAgendaDaIdentidade(banco: Executor, identidadeId: string, fusoHorario: string = FUSO_HORARIO_PADRAO): Promise<string> {
  const [linha] = await banco
    .insert(agendas)
    .values({ identidadeId, fusoHorario, ativa: true })
    .onConflictDoUpdate({ target: agendas.identidadeId, set: { ativa: true, atualizadoEm: new Date() } })
    .returning({ id: agendas.id });
  if (!linha) throw new Error("Agenda não ativada.");
  return linha.id;
}

/**
 * O fuso em que uma agenda NOVA nasce: o da empresa, para a identidade empresarial (`empresas.fuso_horario`,
 * explícito — o mesmo do horário de funcionamento); o padrão do Jaaa, para a pessoal. Só na criação: a
 * agenda não acompanha mudanças da empresa, e o horário de funcionamento NUNCA vira horário da agenda.
 */
export async function fusoInicialDaIdentidade(banco: Executor, identidadeId: string): Promise<string> {
  const [linha] = await banco
    .select({ fusoHorario: empresas.fusoHorario })
    .from(identidades)
    .innerJoin(empresas, eq(empresas.id, identidades.empresaId))
    .where(eq(identidades.id, identidadeId));
  return linha?.fusoHorario ?? FUSO_HORARIO_PADRAO;
}

/** A configuração da agenda nos padrões (as colunas), se ainda não houver. */
export async function garantirConfiguracaoDaAgenda(banco: Executor, dono: DonoNaAgenda): Promise<void> {
  await banco.insert(configuracoesAgenda).values({ agendaId: dono.agendaId, perfilId: dono.perfilId ?? null }).onConflictDoNothing({ target: configuracoesAgenda.agendaId });
}

export async function atualizarAgenda(banco: Executor, agendaId: string, dados: { ativa?: boolean; fusoHorario?: string }): Promise<void> {
  await banco.update(agendas).set(dados).where(eq(agendas.id, agendaId));
}

/* ---------- Atividades da agenda ---------- */

/** Todas as atividades da agenda (do catálogo e livres), na ordem de criação. */
export function listarAtividadesDaAgenda(banco: Executor, agendaId: string) {
  return banco
    .select({
      id: servicosPerfil.id,
      nome: sql<string>`coalesce(${servicosPerfil.nome}, ${servicosProfissionais.nome})`,
      livre: sql<boolean>`${servicosPerfil.servicoId} is null`,
      permiteAgendamento: servicosPerfil.permiteAgendamento,
    })
    .from(servicosPerfil)
    .leftJoin(servicosProfissionais, eq(servicosProfissionais.id, servicosPerfil.servicoId))
    .where(eq(servicosPerfil.agendaId, agendaId))
    .orderBy(asc(servicosPerfil.id));
}

export async function contarAtividadesLivres(banco: Executor, agendaId: string): Promise<number> {
  const [linha] = await banco.select({ total: count() }).from(servicosPerfil).where(and(eq(servicosPerfil.agendaId, agendaId), isNull(servicosPerfil.servicoId)));
  return linha?.total ?? 0;
}

/** A atividade DESTA agenda (de outra = inexistente), e se é livre. */
export async function buscarAtividadeDaAgenda(banco: Executor, agendaId: string, atividadeId: string): Promise<{ id: string; livre: boolean } | null> {
  const [linha] = await banco
    .select({ id: servicosPerfil.id, livre: sql<boolean>`${servicosPerfil.servicoId} is null` })
    .from(servicosPerfil)
    .where(and(eq(servicosPerfil.id, atividadeId), eq(servicosPerfil.agendaId, agendaId)));
  return linha ?? null;
}

// Só a atividade LIVRE é renomeada ou removida por aqui (a do catálogo é do Perfil Profissional).
export async function renomearAtividadeLivre(banco: Executor, agendaId: string, atividadeId: string, nome: string): Promise<void> {
  await banco.update(servicosPerfil).set({ nome }).where(and(eq(servicosPerfil.id, atividadeId), eq(servicosPerfil.agendaId, agendaId), isNotNull(servicosPerfil.nome)));
}

export async function removerAtividadeLivre(banco: Executor, agendaId: string, atividadeId: string): Promise<boolean> {
  const removidas = await banco
    .delete(servicosPerfil)
    .where(and(eq(servicosPerfil.id, atividadeId), eq(servicosPerfil.agendaId, agendaId), isNotNull(servicosPerfil.nome)))
    .returning({ id: servicosPerfil.id });
  return removidas.length > 0;
}

/** A agenda da identidade (uma por identidade, por enquanto), ou null. */
export async function buscarAgendaDaIdentidade(banco: Executor, identidadeId: string): Promise<AgendaResolvida | null> {
  const [linha] = await banco.select({ id: agendas.id, fusoHorario: agendas.fusoHorario, ativa: agendas.ativa }).from(agendas).where(eq(agendas.identidadeId, identidadeId));
  return linha ?? null;
}

/**
 * A agenda de quem tem Perfil Profissional. Todo perfil tem a da sua identidade (garantida na criação e
 * pela 0066): faltar é quebra de invariante, não "sem agenda".
 */
export async function agendaDoPerfil(banco: Executor, perfil: { identidadeId: string }): Promise<AgendaResolvida> {
  const agenda = await buscarAgendaDaIdentidade(banco, perfil.identidadeId);
  if (!agenda) throw new Error("Perfil profissional sem a agenda da identidade.");
  return agenda;
}

/**
 * A agenda da identidade do perfil, criada se ainda não houver: o id, o fuso e a identidade do perfil
 * (`ativa`). Já existindo, é ELA, com o fuso que tiver. Idempotente e segura em paralelo: o índice
 * único da identidade decide quem cria, e quem chega depois só lê a mesma.
 */
export async function garantirAgendaDoPerfil(banco: Executor, perfilId: string): Promise<string> {
  await banco.execute(sql`
    insert into agendas (id, identidade_id, fuso_horario)
    select id, identidade_id, fuso_horario from perfis_profissionais where id = ${perfilId}
    on conflict (identidade_id) do nothing
  `);
  const [linha] = await banco
    .select({ id: agendas.id })
    .from(agendas)
    .innerJoin(perfisProfissionais, eq(perfisProfissionais.identidadeId, agendas.identidadeId))
    .where(eq(perfisProfissionais.id, perfilId));
  if (!linha) throw new Error("Agenda do perfil não encontrada.");
  return linha.id;
}

/*
 * O serviço oferecido é da agenda (e do perfil, se houver) da SUA atividade; o agendamento, os do seu
 * serviço. Vêm da origem no próprio comando: nunca de quem chama (as FKs compostas e o trigger
 * `perfil_igual_ao_da_origem` conferem).
 */
export const agendaDaAtividade = (servicoPerfilId: string) => sql`(select ${servicosPerfil.agendaId} from ${servicosPerfil} where ${servicosPerfil.id} = ${servicoPerfilId})`;
export const perfilDaAtividade = (servicoPerfilId: string) => sql`(select ${servicosPerfil.perfilId} from ${servicosPerfil} where ${servicosPerfil.id} = ${servicoPerfilId})`;
export const agendaDoServico = (servicoOferecidoId: string) => sql`(select ${servicosOferecidos.agendaId} from ${servicosOferecidos} where ${servicosOferecidos.id} = ${servicoOferecidoId})`;
export const perfilDoServico = (servicoOferecidoId: string) => sql`(select ${servicosOferecidos.perfilId} from ${servicosOferecidos} where ${servicosOferecidos.id} = ${servicoOferecidoId})`;

/**
 * O fuso do perfil é o fuso da agenda dele (a grade e os bloqueios são lidos nele): mudar um muda o
 * outro, enquanto os dois existirem. A agenda é a da identidade do perfil.
 */
export async function acompanharFusoDoPerfil(banco: Executor, perfilId: string, fusoHorario: string): Promise<void> {
  const agendaId = await garantirAgendaDoPerfil(banco, perfilId);
  await banco.update(agendas).set({ fusoHorario }).where(eq(agendas.id, agendaId));
}
