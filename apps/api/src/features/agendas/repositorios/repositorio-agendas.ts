import { agendas, perfisProfissionais, servicosOferecidos, servicosPerfil } from "@jaa/banco/schema";
import { eq, sql } from "drizzle-orm";
import type { Executor } from "../../profissionais/repositorios/repositorio-perfis-profissionais.js";

/*
 * AGENDA da identidade (transição perfil_id → agenda_id). A relação é PELA IDENTIDADE: a agenda de um
 * perfil é a agenda da identidade dona dele — nunca "a agenda de id igual ao do perfil" (isso só vale
 * para os dados migrados). Aqui só a GARANTIA e a escrita dupla; o domínio ainda lê por perfil_id.
 */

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

// O serviço oferecido é da agenda da SUA atividade; o agendamento, da agenda do serviço (as FKs compostas conferem).
export const agendaDaAtividade = (servicoPerfilId: string) => sql`(select ${servicosPerfil.agendaId} from ${servicosPerfil} where ${servicosPerfil.id} = ${servicoPerfilId})`;
export const agendaDoServico = (servicoOferecidoId: string) => sql`(select ${servicosOferecidos.agendaId} from ${servicosOferecidos} where ${servicosOferecidos.id} = ${servicoOferecidoId})`;

/**
 * O fuso do perfil é o fuso da agenda dele (a grade e os bloqueios são lidos nele): mudar um muda o
 * outro, enquanto os dois existirem. A agenda é a da identidade do perfil.
 */
export async function acompanharFusoDoPerfil(banco: Executor, perfilId: string, fusoHorario: string): Promise<void> {
  const agendaId = await garantirAgendaDoPerfil(banco, perfilId);
  await banco.update(agendas).set({ fusoHorario }).where(eq(agendas.id, agendaId));
}
