import { agendamentos, entradasFilaEspera, eventosFilaEspera, identidades, observacoesAtendimento, ofertasAtendimento, servicosExtrasAtendimento, vinculosProfissionais } from "@jaa/banco/schema";
import type { PapelNoAgendamento } from "@jaa/contratos";
import { and, asc, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { fimOcupado, type Executor } from "../../agendamentos/repositorios/repositorio-agendamentos.js";

/*
 * PERSISTÊNCIA da operação. O que não pode falhar mora no banco (0073): fatos gravados uma vez, conflito na
 * agenda física, uma oferta pendente por atendimento, uma entrada aberta por cliente em cada fila.
 */

/** O que ocupa a agenda perto do instante (sem o próprio atendimento). */
export function ocupacoesPerto(banco: Executor, agendaId: string, de: Date, ate: Date, ignorarId?: string) {
  return banco
    // Iniciado antes do previsto (dentro da tolerância): já está ocupado desde o início REAL.
    .select({ inicio: sql<Date>`least(${agendamentos.inicio}, coalesce(${agendamentos.inicioRealEm}, ${agendamentos.inicio}))`.mapWith(agendamentos.inicio), fim: fimOcupado, emAndamento: sql<boolean>`${agendamentos.status} = 'confirmado' and ${agendamentos.inicioRealEm} is not null` })
    .from(agendamentos)
    .where(and(eq(agendamentos.agendaId, agendaId), ne(agendamentos.status, "cancelado"), lt(agendamentos.inicio, ate), gt(agendamentos.fim, de), ignorarId ? ne(agendamentos.id, ignorarId) : undefined));
}

/* ---------- Extras ---------- */

export async function inserirExtra(banco: Executor, dados: typeof servicosExtrasAtendimento.$inferInsert): Promise<string> {
  const [linha] = await banco.insert(servicosExtrasAtendimento).values(dados).returning({ id: servicosExtrasAtendimento.id });
  if (!linha) throw new Error("Serviço extra não gravado.");
  return linha.id;
}

export async function extraPendente(banco: Executor, agendamentoId: string, extraId: string) {
  const [linha] = await banco
    .select()
    .from(servicosExtrasAtendimento)
    .where(and(eq(servicosExtrasAtendimento.id, extraId), eq(servicosExtrasAtendimento.agendamentoId, agendamentoId), eq(servicosExtrasAtendimento.situacao, "pendente")));
  return linha ?? null;
}

export async function responderExtra(banco: Executor, extraId: string, situacao: "autorizado" | "recusado", em: Date): Promise<void> {
  await banco.update(servicosExtrasAtendimento).set({ situacao, autorizacao: situacao === "autorizado" ? "jaaa" : null, respondidoEm: em }).where(eq(servicosExtrasAtendimento.id, extraId));
}

/* ---------- Ofertas ao cliente ---------- */

/** A nova pendente tira a anterior da mesa (uma por atendimento). */
export async function inserirOferta(banco: Executor, dados: typeof ofertasAtendimento.$inferInsert): Promise<string> {
  await banco
    .update(ofertasAtendimento)
    .set({ situacao: "substituida", respondidaEm: new Date() })
    .where(and(eq(ofertasAtendimento.agendamentoId, dados.agendamentoId), eq(ofertasAtendimento.situacao, "pendente")));
  const [linha] = await banco.insert(ofertasAtendimento).values(dados).returning({ id: ofertasAtendimento.id });
  if (!linha) throw new Error("Oferta não gravada.");
  return linha.id;
}

export async function retirarOfertaPendente(banco: Executor, agendamentoId: string): Promise<void> {
  await banco
    .update(ofertasAtendimento)
    .set({ situacao: "substituida", respondidaEm: new Date() })
    .where(and(eq(ofertasAtendimento.agendamentoId, agendamentoId), eq(ofertasAtendimento.situacao, "pendente")));
}

export async function ofertaPendente(banco: Executor, agendamentoId: string, ofertaId: string) {
  const [linha] = await banco
    .select()
    .from(ofertasAtendimento)
    .where(and(eq(ofertasAtendimento.id, ofertaId), eq(ofertasAtendimento.agendamentoId, agendamentoId), eq(ofertasAtendimento.situacao, "pendente")));
  return linha ?? null;
}

export async function responderOferta(banco: Executor, ofertaId: string, situacao: "aceita" | "recusada", em: Date): Promise<void> {
  await banco.update(ofertasAtendimento).set({ situacao, respondidaEm: em }).where(eq(ofertasAtendimento.id, ofertaId));
}

/* ---------- Observações ---------- */

export async function inserirObservacao(banco: Executor, dados: { agendamentoId: string; texto: string; autorPapel: PapelNoAgendamento; operadorUsuarioId: string }): Promise<void> {
  await banco.insert(observacoesAtendimento).values(dados);
}

export function listarObservacoes(banco: Executor, agendamentoIds: string[]) {
  if (agendamentoIds.length === 0) return Promise.resolve([]);
  return banco
    .select({ id: observacoesAtendimento.id, agendamentoId: observacoesAtendimento.agendamentoId, texto: observacoesAtendimento.texto, por: observacoesAtendimento.autorPapel, em: observacoesAtendimento.criadoEm })
    .from(observacoesAtendimento)
    .where(inArray(observacoesAtendimento.agendamentoId, agendamentoIds))
    .orderBy(asc(observacoesAtendimento.id));
}

/* ---------- Fila de espera ---------- */

const desejado = alias(identidades, "profissional_desejado");
const cliente = alias(identidades, "cliente_fila");

const emAberto = inArray(entradasFilaEspera.situacao, ["aguardando", "chamado"]);

export function consultaFila(banco: Executor) {
  return banco
    .select({
      entrada: entradasFilaEspera,
      cliente: { identidadeId: cliente.id, nomeExibicao: cliente.nomeExibicao, nomeUsuario: cliente.nomeUsuario },
      desejadoNome: desejado.nomeExibicao,
    })
    .from(entradasFilaEspera)
    .innerJoin(cliente, eq(cliente.id, entradasFilaEspera.clienteIdentidadeId))
    .leftJoin(vinculosProfissionais, eq(vinculosProfissionais.id, entradasFilaEspera.vinculoDesejadoId))
    .leftJoin(desejado, eq(desejado.id, vinculosProfissionais.profissionalIdentidadeId));
}

export const listarFilaEmAberto = (banco: Executor, agendaId: string) => consultaFila(banco).where(and(eq(entradasFilaEspera.agendaId, agendaId), emAberto)).orderBy(asc(entradasFilaEspera.id));

export async function buscarEntradaFila(banco: Executor, id: string) {
  const [linha] = await consultaFila(banco).where(eq(entradasFilaEspera.id, id));
  return linha ?? null;
}

/** As entradas em aberto de um cliente, com a posição na fila de cada uma (sem revelar quem está na frente). */
export function minhasEntradasFila(banco: Executor, clienteIdentidadeId: string) {
  return banco
    .select({
      entrada: entradasFilaEspera,
      desejadoNome: desejado.nomeExibicao,
      prestador: sql<{ identidadeId: string; nomeExibicao: string }>`(select json_build_object('identidadeId', dono.id, 'nomeExibicao', dono.nome_exibicao) from agendas agenda join identidades dono on dono.id = agenda.identidade_id where agenda.id = ${entradasFilaEspera.agendaId})`,
      aFrente: sql<number>`(select count(*)::int from entradas_fila_espera outra where outra.agenda_id = ${entradasFilaEspera.agendaId} and outra.situacao in ('aguardando', 'chamado') and outra.id < ${entradasFilaEspera.id})`,
    })
    .from(entradasFilaEspera)
    .leftJoin(vinculosProfissionais, eq(vinculosProfissionais.id, entradasFilaEspera.vinculoDesejadoId))
    .leftJoin(desejado, eq(desejado.id, vinculosProfissionais.profissionalIdentidadeId))
    .where(and(eq(entradasFilaEspera.clienteIdentidadeId, clienteIdentidadeId), emAberto))
    .orderBy(asc(entradasFilaEspera.id));
}

export async function inserirEntradaFila(banco: Executor, dados: { agendaId: string; clienteIdentidadeId: string; servicoOferecidoId: string; servicoNome: string; vinculoDesejadoId: string | null }): Promise<string> {
  const [linha] = await banco.insert(entradasFilaEspera).values(dados).returning({ id: entradasFilaEspera.id });
  if (!linha) throw new Error("Entrada na fila não gravada.");
  return linha.id;
}

export async function atualizarEntradaFila(banco: Executor, id: string, dados: Partial<Pick<typeof entradasFilaEspera.$inferSelect, "situacao" | "chamadoEm" | "vinculoDesejadoId" | "agendamentoId" | "encerradoEm">>): Promise<void> {
  await banco.update(entradasFilaEspera).set(dados).where(eq(entradasFilaEspera.id, id));
}

export async function registrarEventoFila(banco: Executor, dados: typeof eventosFilaEspera.$inferInsert): Promise<string> {
  const [linha] = await banco.insert(eventosFilaEspera).values(dados).returning({ id: eventosFilaEspera.id });
  if (!linha) throw new Error("Evento da fila não gravado.");
  return linha.id;
}
