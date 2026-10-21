import { agendas, perfisProfissionais, servicosOferecidos, servicosPerfil } from "@jaa/banco/schema";
import { eq, sql } from "drizzle-orm";
import type { Executor } from "../../profissionais/repositorios/repositorio-perfis-profissionais.js";

/*
 * AGENDA da identidade (transição perfil_id → agenda_id). A relação é PELA IDENTIDADE: a agenda de um
 * perfil é a agenda da identidade dona dele — nunca "a agenda de id igual ao do perfil" (isso só vale
 * para os dados migrados). Resolvida a agenda, o domínio da agenda (motor, ocupação, configuração,
 * bloqueios, listas, fuso) trabalha por agenda_id; o perfil fica para vitrine, busca e autorização.
 */

export type AgendaResolvida = { id: string; fusoHorario: string };

/**
 * DE QUEM é o que se grava na agenda: a agenda (obrigatória) e, quando existe, o Perfil Profissional da
 * mesma identidade (o banco confere). Sem perfil, a agenda vive sozinha.
 */
export type DonoNaAgenda = { agendaId: string; perfilId?: string | null };

/** Uma atividade (do catálogo) na agenda. A mesma atividade não se repete na agenda (índice único). */
export async function inserirAtividade(banco: Executor, dono: DonoNaAgenda, servicoId: string): Promise<string> {
  const [linha] = await banco.insert(servicosPerfil).values({ agendaId: dono.agendaId, perfilId: dono.perfilId ?? null, servicoId }).returning({ id: servicosPerfil.id });
  if (!linha) throw new Error("Atividade não criada.");
  return linha.id;
}

/** A agenda da identidade (uma por identidade, por enquanto), ou null. */
export async function buscarAgendaDaIdentidade(banco: Executor, identidadeId: string): Promise<AgendaResolvida | null> {
  const [linha] = await banco.select({ id: agendas.id, fusoHorario: agendas.fusoHorario }).from(agendas).where(eq(agendas.identidadeId, identidadeId));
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
