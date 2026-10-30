import type { Banco } from "@jaa/banco";
import { agendamentos, agendas, bloqueiosAgenda, historicoAgendamento, identidades, identidadesVisitantes, servicosPerfil, vinculosProfissionais } from "@jaa/banco/schema";
import type { EventoAgendamento, PapelNoAgendamento } from "@jaa/contratos";
import { and, asc, count, desc, eq, gt, gte, inArray, lt, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { agendaDoServico, perfilDoServico } from "../../agendas/repositorios/repositorio-agendas.js";

/*
 * PERSISTÊNCIA dos agendamentos. As regras que não podem falhar moram no BANCO: conflito de horário
 * (`agendamentos_sem_conflito`), máquina de estados e snapshot imutável (`agendamentos_alteracao_valida`)
 * e histórico só-acréscimo (`historico_agendamento_imutavel`). Aqui ficam leituras e gravações.
 */

export type Transacao = Parameters<Parameters<Banco["transaction"]>[0]>[0];
export type Executor = Banco | Transacao;

export type AgendamentoRegistro = typeof agendamentos.$inferSelect;

const cliente = alias(identidades, "cliente");
const profissional = alias(identidades, "profissional");
// A empresa pela qual o atendimento foi marcado (vínculo), quando houver.
const empresa = alias(identidades, "empresa");

/**
 * OCUPAÇÕES da AGENDA (todas as atividades dela — hoje, a pessoa) num intervalo de instantes: os
 * agendamentos que ainda prendem horário (todos menos `cancelado`). Sem o intervalo — quem soma é o motor.
 * `ignorarAgendamentoId`: no reagendamento, o próprio agendamento não ocupa o horário que vai trocar.
 * A palavra final é do trigger `agendamentos_sem_conflito`, que confere pela mesma agenda (0067).
 */
export async function listarOcupacoesDaAgenda(banco: Executor, agendaId: string, de: Date, ate: Date, ignorarAgendamentoId?: string): Promise<Array<{ inicio: Date; fim: Date }>> {
  return banco
    .select({ inicio: agendamentos.inicio, fim: agendamentos.fim })
    .from(agendamentos)
    .where(
      and(
        eq(agendamentos.agendaId, agendaId),
        ne(agendamentos.status, "cancelado"),
        lt(agendamentos.inicio, ate),
        gt(agendamentos.fim, de),
        ignorarAgendamentoId ? ne(agendamentos.id, ignorarAgendamentoId) : undefined,
      ),
    );
}

/**
 * A mesma linha que o trigger de conflito trava: a AGENDA. Confirmações e reagendamentos da mesma agenda
 * ficam em fila (a conferência de quem vem depois enxerga o que o anterior gravou); agendas diferentes
 * não se esperam.
 */
export async function travarAgenda(transacao: Transacao, agendaId: string): Promise<void> {
  await transacao.select({ id: agendas.id }).from(agendas).where(eq(agendas.id, agendaId)).for("update");
}

export async function inserirAgendamento(
  banco: Executor,
  dados: Omit<typeof agendamentos.$inferInsert, "id" | "agendaId" | "perfilId" | "status" | "criadoEm" | "atualizadoEm" | "canceladoEm" | "canceladoPor" | "servicoOferecidoId" | "vinculoId" | "servicoVinculoId">,
  // Direto: o serviço da agenda. Pela empresa: a oferta do vínculo e a agenda FÍSICA do profissional.
  origem: { servicoOferecidoId: string } | { vinculoId: string; servicoVinculoId: string; agendaId: string },
): Promise<string> {
  // Agenda e perfil (se houver) são os do serviço reservado: nunca de quem chama.
  const doServico =
    "servicoOferecidoId" in origem
      ? { servicoOferecidoId: origem.servicoOferecidoId, agendaId: agendaDoServico(origem.servicoOferecidoId), perfilId: perfilDoServico(origem.servicoOferecidoId) }
      : { vinculoId: origem.vinculoId, servicoVinculoId: origem.servicoVinculoId, agendaId: origem.agendaId, perfilId: null };
  const [linha] = await banco
    .insert(agendamentos)
    .values({ ...dados, ...doServico, status: "confirmado" }).returning({ id: agendamentos.id });
  if (!linha) throw new Error("Agendamento não criado.");
  return linha.id;
}

export async function buscarAgendamentoPorTentativa(banco: Executor, clienteIdentidadeId: string, idCliente: string): Promise<AgendamentoRegistro | null> {
  const [linha] = await banco
    .select()
    .from(agendamentos)
    .where(and(eq(agendamentos.clienteIdentidadeId, clienteIdentidadeId), eq(agendamentos.idCliente, idCliente)));
  return linha ?? null;
}

/* ---------- Leitura com as partes ---------- */

const colunasComPartes = {
  agendamento: agendamentos,
  profissional: { identidadeId: profissional.id, nomeExibicao: profissional.nomeExibicao, nomeUsuario: profissional.nomeUsuario },
  cliente: { identidadeId: cliente.id, nomeExibicao: cliente.nomeExibicao, nomeUsuario: cliente.nomeUsuario },
  empresa: { identidadeId: empresa.id, nomeExibicao: empresa.nomeExibicao, nomeUsuario: empresa.nomeUsuario },
  vinculo: { id: vinculosProfissionais.id, empresaId: vinculosProfissionais.empresaId, status: vinculosProfissionais.status },
};

// O prestador é a identidade dona da AGENDA do agendamento (a mesma do perfil: o banco confere).
function consultaComPartes(banco: Executor) {
  return banco
    .select(colunasComPartes)
    .from(agendamentos)
    .innerJoin(agendas, eq(agendas.id, agendamentos.agendaId))
    .innerJoin(profissional, eq(profissional.id, agendas.identidadeId))
    .innerJoin(cliente, eq(cliente.id, agendamentos.clienteIdentidadeId))
    .leftJoin(vinculosProfissionais, eq(vinculosProfissionais.id, agendamentos.vinculoId))
    .leftJoin(empresa, eq(empresa.empresaId, vinculosProfissionais.empresaId));
}

export type AgendamentoComPartes = NonNullable<Awaited<ReturnType<typeof buscarAgendamentoComPartes>>>;

/*
 * De que lado a identidade da sessão precisa estar para ver/agir: o cliente dono, o dono da agenda (o
 * profissional — também nos atendimentos marcados por empresa, que ficam na agenda física dele) ou a EMPRESA
 * pela qual o atendimento foi marcado (só os DELA; a rota já conferiu que a conta opera essa empresa).
 */
function doLado(papel: PapelNoAgendamento, identidadeId: string): SQL {
  if (papel === "cliente") return eq(agendamentos.clienteIdentidadeId, identidadeId);
  if (papel === "empresa") return sql`${agendamentos.vinculoId} in (select v.id from vinculos_profissionais v join identidades i on i.empresa_id = v.empresa_id where i.id = ${identidadeId})`;
  return eq(agendas.identidadeId, identidadeId);
}

/** O agendamento com as duas partes; com `lado`, só se a identidade estiver daquele lado (senão null). */
export async function buscarAgendamentoComPartes(banco: Executor, agendamentoId: string, lado?: { papel: PapelNoAgendamento; identidadeId: string }) {
  const [linha] = await consultaComPartes(banco).where(and(eq(agendamentos.id, agendamentoId), lado ? doLado(lado.papel, lado.identidadeId) : undefined));
  return linha ?? null;
}

/** Trava a linha do agendamento (mudanças do MESMO agendamento ficam em fila). */
export async function travarAgendamento(transacao: Transacao, agendamentoId: string): Promise<AgendamentoRegistro | null> {
  const [linha] = await transacao.select().from(agendamentos).where(eq(agendamentos.id, agendamentoId)).for("update");
  return linha ?? null;
}

/**
 * Lista de um LADO. "proximos" = confirmados que ainda não terminaram, do mais cedo ao mais tarde;
 * "anteriores" = todo o resto (terminados, cancelados, finalizados), do mais recente ao mais antigo.
 */
// Quem entra em cada situação: Próximos = confirmados que ainda não terminaram; Anteriores = o resto.
function filtroDaSituacao(lado: { papel: PapelNoAgendamento; identidadeId: string }, situacao: "proximos" | "anteriores", agora: Date) {
  const proximos = and(eq(agendamentos.status, "confirmado"), gte(agendamentos.fim, agora));
  const anteriores = or(ne(agendamentos.status, "confirmado"), lt(agendamentos.fim, agora));
  return and(doLado(lado.papel, lado.identidadeId), situacao === "proximos" ? proximos : anteriores);
}

/**
 * Uma página da lista de um lado. A ORDEM é do banco (quem pagina é quem ordena): `ordem` ausente =
 * Próximos do mais cedo ao mais tarde e Anteriores do mais recente ao mais antigo; o id desempata na
 * mesma direção, então nenhuma linha se repete nem some entre páginas.
 */
export async function listarAgendamentosDoLado(
  banco: Executor,
  lado: { papel: PapelNoAgendamento; identidadeId: string },
  situacao: "proximos" | "anteriores",
  agora: Date,
  limite: number,
  deslocamento: number,
  ordem: "asc" | "desc" = situacao === "proximos" ? "asc" : "desc",
) {
  const direcao = ordem === "asc" ? asc : desc;
  return consultaComPartes(banco)
    .where(filtroDaSituacao(lado, situacao, agora))
    .orderBy(direcao(agendamentos.inicio), direcao(agendamentos.id))
    .limit(limite)
    .offset(deslocamento);
}

/** Quantos agendamentos a mesma lista tem no total (para "página X de Y"). */
export async function contarAgendamentosDoLado(banco: Executor, lado: { papel: PapelNoAgendamento; identidadeId: string }, situacao: "proximos" | "anteriores", agora: Date): Promise<number> {
  const [linha] = await banco
    .select({ total: count() })
    .from(agendamentos)
    .innerJoin(agendas, eq(agendas.id, agendamentos.agendaId))
    .where(filtroDaSituacao(lado, situacao, agora));
  return linha?.total ?? 0;
}

/* ---------- Mudanças ---------- */

export async function atualizarAgendamento(
  transacao: Transacao,
  agendamentoId: string,
  dados: Partial<Pick<AgendamentoRegistro, "status" | "inicio" | "fim" | "canceladoEm" | "canceladoPor">>,
): Promise<void> {
  await transacao.update(agendamentos).set(dados).where(eq(agendamentos.id, agendamentoId));
}

export async function registrarEvento(
  banco: Executor,
  evento: {
    agendamentoId: string;
    evento: EventoAgendamento;
    autorIdentidadeId: string;
    autorPapel: PapelNoAgendamento;
    inicioAnterior?: Date;
    fimAnterior?: Date;
    inicioNovo?: Date;
    fimNovo?: Date;
  },
): Promise<string> {
  const [linha] = await banco.insert(historicoAgendamento).values(evento).returning({ id: historicoAgendamento.id });
  if (!linha) throw new Error("Evento do histórico não gravado.");
  return linha.id;
}

/** Uma PESSOA com conta no Jaaa (identidade pessoal que não é de visitante): quem pode ser cliente. */
export async function ehPessoaComConta(banco: Executor, identidadeId: string): Promise<boolean> {
  const [linha] = await banco
    .select({ id: identidades.id })
    .from(identidades)
    .leftJoin(identidadesVisitantes, eq(identidadesVisitantes.identidadeId, identidades.id))
    .where(and(eq(identidades.id, identidadeId), eq(identidades.tipo, "pessoal"), sql`${identidadesVisitantes.identidadeId} is null`))
    .limit(1);
  return linha !== undefined;
}

/** Nome público de cada identidade (para os avisos do Jaaa). */
export async function nomesDasIdentidades(banco: Executor, ids: string[]): Promise<Map<string, string>> {
  const linhas = await banco.select({ id: identidades.id, nomeExibicao: identidades.nomeExibicao }).from(identidades).where(inArray(identidades.id, ids));
  return new Map(linhas.map((linha) => [linha.id, linha.nomeExibicao]));
}

export function listarHistorico(banco: Executor, agendamentoId: string) {
  return banco
    .select({
      evento: historicoAgendamento.evento,
      autorPapel: historicoAgendamento.autorPapel,
      inicioAnterior: historicoAgendamento.inicioAnterior,
      inicioNovo: historicoAgendamento.inicioNovo,
      criadoEm: historicoAgendamento.criadoEm,
    })
    .from(historicoAgendamento)
    .where(eq(historicoAgendamento.agendamentoId, agendamentoId))
    .orderBy(asc(historicoAgendamento.id));
}

/* ---------- Agenda do profissional ---------- */

/** Para a capacidade de navegação: há atividade da agenda aceitando agendamento? quantos já houve e quantos vêm por aí? */
export async function resumoDaAgenda(banco: Executor, agendaId: string, agora: Date): Promise<{ atividadesComAgendamento: number; total: number; proximos: number }> {
  const [[atividades], [totais]] = await Promise.all([
    banco.select({ total: count() }).from(servicosPerfil).where(and(eq(servicosPerfil.agendaId, agendaId), eq(servicosPerfil.permiteAgendamento, true))),
    banco
      .select({
        total: count(),
        proximos: sql<number>`count(*) filter (where ${agendamentos.status} = 'confirmado' and ${agendamentos.fim} >= ${agora.toISOString()}::timestamptz)`.mapWith(Number),
      })
      .from(agendamentos)
      .where(eq(agendamentos.agendaId, agendaId)),
  ]);
  return { atividadesComAgendamento: atividades?.total ?? 0, total: totais?.total ?? 0, proximos: totais?.proximos ?? 0 };
}

/** Agendamentos (todos os estados) da AGENDA que começam no intervalo, em ordem de horário. */
export function listarAgendamentosDaAgendaEntre(banco: Executor, agendaId: string, de: Date, ate: Date) {
  return consultaComPartes(banco)
    .where(and(eq(agendamentos.agendaId, agendaId), gte(agendamentos.inicio, de), lt(agendamentos.inicio, ate)))
    .orderBy(asc(agendamentos.inicio), asc(agendamentos.id));
}

/** Por dia LOCAL do mês: quantos agendamentos não cancelados começam nele. */
export async function contarAgendamentosPorDia(banco: Executor, agendaId: string, fuso: string, de: Date, ate: Date): Promise<Map<string, number>> {
  const dia = sql<string>`to_char(${agendamentos.inicio} at time zone ${fuso}, 'YYYY-MM-DD')`;
  const linhas = await banco
    .select({ dia, total: count() })
    .from(agendamentos)
    .where(and(eq(agendamentos.agendaId, agendaId), ne(agendamentos.status, "cancelado"), gte(agendamentos.inicio, de), lt(agendamentos.inicio, ate)))
    // Pela POSIÇÃO: com o fuso como parâmetro, repetir a expressão no GROUP BY viraria outro parâmetro.
    .groupBy(sql`1`);
  return new Map(linhas.map((linha) => [linha.dia, linha.total]));
}

/** Bloqueios da agenda que alcançam o intervalo de datas locais (com o motivo: leitura do DONO). */
export async function listarBloqueiosEntre(banco: Executor, agendaId: string, primeiraData: string, ultimaData: string) {
  const linhas = await banco
    .select({ id: bloqueiosAgenda.id, dataInicio: bloqueiosAgenda.dataInicio, dataFim: bloqueiosAgenda.dataFim, horaInicio: bloqueiosAgenda.horaInicio, horaFim: bloqueiosAgenda.horaFim, motivo: bloqueiosAgenda.motivo })
    .from(bloqueiosAgenda)
    .where(and(eq(bloqueiosAgenda.agendaId, agendaId), lte(bloqueiosAgenda.dataInicio, ultimaData), gte(bloqueiosAgenda.dataFim, primeiraData)))
    .orderBy(asc(bloqueiosAgenda.dataInicio), sql`${bloqueiosAgenda.horaInicio} asc nulls first`);
  return linhas.map((linha) => ({ ...linha, horaInicio: linha.horaInicio?.slice(0, 5) ?? null, horaFim: linha.horaFim?.slice(0, 5) ?? null }));
}
