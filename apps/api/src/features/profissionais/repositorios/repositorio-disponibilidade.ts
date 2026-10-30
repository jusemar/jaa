import { agendas, bloqueiosAgenda, perfisProfissionais, servicosOferecidos, servicosPerfil, servicosProfissionais } from "@jaa/banco/schema";
import { and, asc, eq, gte, isNull, lte, or, sql } from "drizzle-orm";
import type { Executor } from "./repositorio-perfis-profissionais.js";

/*
 * LEITURA para a disponibilidade. "Agendável" é UMA condição só, usada por todas as consultas (agenda
 * pública, horários, dias, confirmação e reagendamento): a AGENDA da identidade está ATIVA, a atividade
 * tem `permite_agendamento` e o serviço oferecido está ATIVO. Além disso, conforme a atividade:
 * - do catálogo: a atividade do catálogo está ativa; - livre: não há catálogo;
 * - do Perfil Profissional: o perfil está ativo (a vitrine); - sem perfil: a agenda basta.
 * Fora disso o serviço não existe para quem pergunta. `agendaId` e o `fusoHorario` da agenda são o
 * escopo do motor (configuração, bloqueios, ocupação).
 */

const agendavel = (identidadeId: string) =>
  and(
    eq(agendas.identidadeId, identidadeId),
    eq(agendas.ativa, true),
    eq(servicosPerfil.permiteAgendamento, true),
    eq(servicosOferecidos.ativo, true),
    or(isNull(servicosPerfil.servicoId), eq(servicosProfissionais.ativo, true)),
    or(isNull(servicosPerfil.perfilId), eq(perfisProfissionais.ativo, true)),
  );

function consultaAgendaveis(banco: Executor) {
  return banco
    .select({
      agendaId: servicosPerfil.agendaId,
      fusoHorario: agendas.fusoHorario,
      servicoPerfilId: servicosPerfil.id,
      // O nome próprio (atividade livre) ou o do catálogo.
      atividadeNome: sql<string>`coalesce(${servicosPerfil.nome}, ${servicosProfissionais.nome})`,
      id: servicosOferecidos.id,
      nome: servicosOferecidos.nome,
      descricao: servicosOferecidos.descricao,
      precoCentavos: servicosOferecidos.precoCentavos,
      duracaoMinutos: servicosOferecidos.duracaoMinutos,
    })
    .from(servicosOferecidos)
    .innerJoin(servicosPerfil, eq(servicosPerfil.id, servicosOferecidos.servicoPerfilId))
    .innerJoin(agendas, eq(agendas.id, servicosPerfil.agendaId))
    .leftJoin(servicosProfissionais, eq(servicosProfissionais.id, servicosPerfil.servicoId))
    .leftJoin(perfisProfissionais, eq(perfisProfissionais.id, servicosPerfil.perfilId));
}

export type ServicoAgendavelRegistro = Awaited<ReturnType<typeof listarServicosAgendaveis>>[number];

/** Serviços agendáveis da identidade, na ordem dela (atividade, depois a ordem de exibição). */
export function listarServicosAgendaveis(banco: Executor, identidadeId: string) {
  return consultaAgendaveis(banco)
    .where(agendavel(identidadeId))
    .orderBy(asc(servicosPerfil.id), asc(servicosOferecidos.ordem), asc(servicosOferecidos.id));
}

export async function buscarServicoAgendavel(banco: Executor, identidadeId: string, servicoOferecidoId: string): Promise<ServicoAgendavelRegistro | null> {
  const [linha] = await consultaAgendaveis(banco).where(and(agendavel(identidadeId), eq(servicosOferecidos.id, servicoOferecidoId)));
  return linha ?? null;
}

/** Perfil ATIVO da identidade (para a agenda pública), mesmo que ainda sem serviço agendável — com a agenda dela. */
export async function buscarPerfilAtivoPorIdentidade(banco: Executor, identidadeId: string) {
  const [perfil] = await banco
    .select({ id: perfisProfissionais.id, agenda: { id: agendas.id, fusoHorario: agendas.fusoHorario } })
    .from(perfisProfissionais)
    .innerJoin(agendas, eq(agendas.identidadeId, perfisProfissionais.identidadeId))
    .where(and(eq(perfisProfissionais.identidadeId, identidadeId), eq(perfisProfissionais.ativo, true)));
  return perfil ?? null;
}

/** Bloqueios que alcançam a data local — ou as datas de `data` a `ultimaData` (dia inteiro, período de dias ou horário). */
export async function listarBloqueiosDaData(banco: Executor, agendaId: string, data: string, ultimaData = data, vinculoId?: string) {
  return banco
    .select({ dataInicio: bloqueiosAgenda.dataInicio, dataFim: bloqueiosAgenda.dataFim, horaInicio: bloqueiosAgenda.horaInicio, horaFim: bloqueiosAgenda.horaFim })
    .from(bloqueiosAgenda)
    // Bloqueio de UM profissional na agenda da empresa só pesa para ele.
    .where(and(eq(bloqueiosAgenda.agendaId, agendaId), lte(bloqueiosAgenda.dataInicio, ultimaData), gte(bloqueiosAgenda.dataFim, data), or(isNull(bloqueiosAgenda.vinculoId), vinculoId ? eq(bloqueiosAgenda.vinculoId, vinculoId) : undefined)))
    .then((linhas) => linhas.map((linha) => ({ ...linha, horaInicio: linha.horaInicio?.slice(0, 5) ?? null, horaFim: linha.horaFim?.slice(0, 5) ?? null })));
}
