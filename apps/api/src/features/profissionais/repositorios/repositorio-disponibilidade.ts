import { agendas, bloqueiosAgenda, perfisProfissionais, servicosOferecidos, servicosPerfil, servicosProfissionais } from "@jaa/banco/schema";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import type { Executor } from "./repositorio-perfis-profissionais.js";

/*
 * LEITURA para a disponibilidade. "Agendável" é UMA condição só, usada nas duas consultas: perfil
 * ATIVO, atividade do catálogo ATIVA, atividade do perfil com `permite_agendamento` e serviço oferecido
 * ATIVO. Fora disso o serviço não existe para quem pergunta.
 *
 * O perfil decide se o serviço está À VENDA (vitrine ativa, de quem é); o resto é da AGENDA da
 * atividade: `agendaId` e o `fusoHorario` dela são o escopo do motor (configuração, bloqueios, ocupação).
 */

const agendavel = (identidadeId: string) =>
  and(
    eq(perfisProfissionais.identidadeId, identidadeId),
    eq(perfisProfissionais.ativo, true),
    eq(servicosProfissionais.ativo, true),
    eq(servicosPerfil.permiteAgendamento, true),
    eq(servicosOferecidos.ativo, true),
  );

function consultaAgendaveis(banco: Executor) {
  return banco
    .select({
      // Só para a escrita dupla e a trava de conflito (ainda por perfil até o trigger mudar).
      perfilId: perfisProfissionais.id,
      agendaId: servicosPerfil.agendaId,
      fusoHorario: agendas.fusoHorario,
      servicoPerfilId: servicosPerfil.id,
      atividadeNome: servicosProfissionais.nome,
      id: servicosOferecidos.id,
      nome: servicosOferecidos.nome,
      descricao: servicosOferecidos.descricao,
      precoCentavos: servicosOferecidos.precoCentavos,
      duracaoMinutos: servicosOferecidos.duracaoMinutos,
    })
    .from(servicosOferecidos)
    .innerJoin(servicosPerfil, eq(servicosPerfil.id, servicosOferecidos.servicoPerfilId))
    .innerJoin(servicosProfissionais, eq(servicosProfissionais.id, servicosPerfil.servicoId))
    .innerJoin(perfisProfissionais, eq(perfisProfissionais.id, servicosPerfil.perfilId))
    .innerJoin(agendas, eq(agendas.id, servicosPerfil.agendaId));
}

export type ServicoAgendavelRegistro = Awaited<ReturnType<typeof listarServicosAgendaveis>>[number];

/** Serviços agendáveis do profissional, na ordem dele (atividade, depois a ordem de exibição). */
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
export async function listarBloqueiosDaData(banco: Executor, agendaId: string, data: string, ultimaData = data) {
  return banco
    .select({ dataInicio: bloqueiosAgenda.dataInicio, dataFim: bloqueiosAgenda.dataFim, horaInicio: bloqueiosAgenda.horaInicio, horaFim: bloqueiosAgenda.horaFim })
    .from(bloqueiosAgenda)
    .where(and(eq(bloqueiosAgenda.agendaId, agendaId), lte(bloqueiosAgenda.dataInicio, ultimaData), gte(bloqueiosAgenda.dataFim, data)))
    .then((linhas) => linhas.map((linha) => ({ ...linha, horaInicio: linha.horaInicio?.slice(0, 5) ?? null, horaFim: linha.horaFim?.slice(0, 5) ?? null })));
}
