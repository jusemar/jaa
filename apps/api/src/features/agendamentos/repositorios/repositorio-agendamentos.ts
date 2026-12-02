import type { Banco } from "@jaa/banco";
import { agendamentos, agendas, bloqueiosAgenda, historicoAgendamento, identidades, identidadesVisitantes, servicosPerfil, vinculosProfissionais } from "@jaa/banco/schema";
import type { EventoOperacional, PapelNoAgendamento } from "@jaa/contratos";
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, or, sql, type SQL } from "drizzle-orm";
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

// Até quando o atendimento prende o horário: concluído mais cedo ou falta marcada liberam o resto (igual ao trigger).
export const fimOcupado = sql<Date>`least(${agendamentos.fim}, coalesce(${agendamentos.conclusaoRealEm}, ${agendamentos.naoCompareceuEm}, ${agendamentos.fim}))`.mapWith(agendamentos.fim);

/**
 * OCUPAÇÕES da AGENDA (todas as atividades dela — hoje, a pessoa) num intervalo de instantes: os
 * agendamentos que ainda prendem horário (todos menos `cancelado`). Sem o intervalo — quem soma é o motor.
 * `ignorarAgendamentoId`: no reagendamento, o próprio agendamento não ocupa o horário que vai trocar.
 * A palavra final é do trigger `agendamentos_sem_conflito`, que confere pela mesma agenda (0067).
 */
export async function listarOcupacoesDaAgenda(banco: Executor, agendaId: string, de: Date, ate: Date, ignorarAgendamentoId?: string): Promise<Array<{ inicio: Date; fim: Date }>> {
  return banco
    .select({ inicio: agendamentos.inicio, fim: fimOcupado })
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

/** Cliente sem conta: a mesma tentativa, dentro da agenda (índice `agendamentos_id_cliente_externo_unico`). */
export async function buscarAgendamentoExternoPorTentativa(banco: Executor, agendaId: string, idCliente: string): Promise<AgendamentoRegistro | null> {
  const [linha] = await banco
    .select()
    .from(agendamentos)
    .where(and(eq(agendamentos.agendaId, agendaId), eq(agendamentos.idCliente, idCliente), isNull(agendamentos.clienteIdentidadeId)));
  return linha ?? null;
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
  /*
   * Cliente SEM conta (0078): o formato de sempre (o APK em uso só conhece este), com o id do PRÓPRIO
   * agendamento no lugar da identidade (não há identidade; nada a abrir) e @usuario vazio. Quem sabe tratar lê
   * `clienteExterno` (nome e telefone), que só o lado de quem administra recebe.
   */
  cliente: {
    identidadeId: sql<string>`coalesce(${cliente.id}, ${agendamentos.id})`,
    nomeExibicao: sql<string>`coalesce(${cliente.nomeExibicao}, ${agendamentos.clienteExternoNome}, '')`,
    nomeUsuario: sql<string>`coalesce(${cliente.nomeUsuario}, '')`,
  },
  empresa: { identidadeId: empresa.id, nomeExibicao: empresa.nomeExibicao, nomeUsuario: empresa.nomeUsuario },
  vinculo: { id: vinculosProfissionais.id, empresaId: vinculosProfissionais.empresaId, status: vinculosProfissionais.status },
  // Serviços extras e a oferta pendente, numa subconsulta por linha (sem N+1). Só o que já é público no atendimento.
  extras: sql<ExtraLido[]>`(
    select coalesce(json_agg(json_build_object('id', extra.id, 'nome', extra.nome, 'precoCentavos', extra.preco_centavos, 'duracaoMinutos', extra.duracao_minutos, 'situacao', extra.situacao, 'autorizacao', extra.autorizacao) order by extra.id), '[]'::json)
    from servicos_extras_atendimento extra where extra.agendamento_id = ${agendamentos.id}
  )`,
  ofertaPendente: sql<OfertaLida | null>`(
    select json_build_object('id', oferta.id, 'tipo', oferta.tipo, 'novoInicio', oferta.novo_inicio, 'profissionalNome', destino.nome_exibicao)
    from ofertas_atendimento oferta
    left join vinculos_profissionais vinculo_destino on vinculo_destino.id = oferta.vinculo_destino_id
    left join identidades destino on destino.id = vinculo_destino.profissional_identidade_id
    where oferta.agendamento_id = ${agendamentos.id} and oferta.situacao = 'pendente'
  )`,
  // O desconto em aberto ou valendo, as regras vigentes e o que ficou registrado na conclusão.
  descontoAtivo: sql<DescontoLido | null>`(
    select json_build_object('id', d.id, 'situacao', d.situacao, 'valorCentavos', d.valor_centavos, 'por', d.autor_lado, 'aprovadoPor', d.respondido_por_lado, 'em', d.criado_em, 'motivo', d.motivo)
    from descontos_atendimento d where d.agendamento_id = ${agendamentos.id} and d.situacao in ('pendente', 'aplicado')
  )`,
  regrasDesconto: sql<RegrasDescontoLidas | null>`(
    select json_build_object('quem', c.desconto_quem, 'limiteBp', c.desconto_limite_bp)
    from vinculos_profissionais v join condicoes_financeiras_proposta c on c.proposta_id = v.proposta_vigente_id
    where v.id = ${agendamentos.vinculoId}
  )`,
  pagamentoRegistrado: sql<PagamentoLido | null>`(
    select json_build_object('descontoCentavos', s.desconto_centavos, 'cobradoCentavos', s.cobrado_centavos, 'formaPagamento', s.forma_pagamento)
    from snapshots_financeiros_atendimento s where s.agendamento_id = ${agendamentos.id}
  )`,
  profissionalOriginalNome: sql<string | null>`(select original.nome_exibicao from identidades original where original.id = ${agendamentos.profissionalOriginalId})`,
  // "Agendar retorno" pela empresa: a oferta VIGENTE do mesmo serviço, com este profissional (se ainda há).
  ofertaRetornoId: sql<string | null>`(
    select vigente.id
    from servicos_proposta_vinculo contratada
    join vinculos_profissionais vinculo_atual on vinculo_atual.id = contratada.vinculo_id and vinculo_atual.status = 'ativo'
    join servicos_proposta_vinculo vigente on vigente.proposta_id = vinculo_atual.proposta_vigente_id and vigente.servico_oferecido_id = contratada.servico_oferecido_id
    where contratada.id = ${agendamentos.servicoVinculoId}
  )`,
};

export type ExtraLido = { id: string; nome: string; precoCentavos: number; duracaoMinutos: number; situacao: "pendente" | "autorizado" | "recusado"; autorizacao: "jaaa" | "presencial" | null };
export type DescontoLido = { id: string; situacao: "pendente" | "aplicado"; valorCentavos: number; por: "empresa" | "profissional"; aprovadoPor: "empresa" | "profissional" | null; em: string; motivo: string | null };
export type RegrasDescontoLidas = { quem: "empresa" | "profissional" | "ambos"; limiteBp: number };
export type PagamentoLido = { descontoCentavos: number; cobradoCentavos: number; formaPagamento: "dinheiro" | "pix" | "debito" | "credito" | "outro" | null };
export type OfertaLida = { id: string; tipo: "antecipar" | "trocar_profissional"; novoInicio: string | null; profissionalNome: string | null };

// O prestador é a identidade dona da AGENDA do agendamento (a mesma do perfil: o banco confere).
function consultaComPartes(banco: Executor) {
  return banco
    .select(colunasComPartes)
    .from(agendamentos)
    .innerJoin(agendas, eq(agendas.id, agendamentos.agendaId))
    .innerJoin(profissional, eq(profissional.id, agendas.identidadeId))
    .leftJoin(cliente, eq(cliente.id, agendamentos.clienteIdentidadeId))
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
/*
 * AGENDA UNIFICADA da empresa: os atendimentos marcados por ela (pelos vínculos) MAIS os diretos da agenda dela.
 * A rota já conferiu que a conta opera a empresa; cada linha sai com o papel de quem a administra (empresa ou
 * dona da agenda), então as ações e as portas continuam as de sempre.
 */
export type EscopoDaLista = { papel: PapelNoAgendamento; identidadeId: string } | { unificadaDaEmpresa: string };

const escopoDaLista = (escopo: EscopoDaLista): SQL =>
  "unificadaDaEmpresa" in escopo ? (or(doLado("empresa", escopo.unificadaDaEmpresa), doLado("profissional", escopo.unificadaDaEmpresa)) ?? sql`false`) : doLado(escopo.papel, escopo.identidadeId);

function filtroDaSituacao(lado: EscopoDaLista, situacao: "proximos" | "anteriores", agora: Date) {
  // Com o cliente presente ou em atendimento continua em "próximos", mesmo passando do fim previsto.
  const presente = sql`(${agendamentos.chegadaEm} is not null or ${agendamentos.inicioRealEm} is not null)`;
  const proximos = and(eq(agendamentos.status, "confirmado"), or(gte(agendamentos.fim, agora), presente));
  const anteriores = or(ne(agendamentos.status, "confirmado"), and(lt(agendamentos.fim, agora), sql`not ${presente}`));
  return and(escopoDaLista(lado), situacao === "proximos" ? proximos : anteriores);
}

/**
 * Uma página da lista de um lado. A ORDEM é do banco (quem pagina é quem ordena): `ordem` ausente =
 * Próximos do mais cedo ao mais tarde e Anteriores do mais recente ao mais antigo; o id desempata na
 * mesma direção, então nenhuma linha se repete nem some entre páginas.
 */
export async function listarAgendamentosDoLado(
  banco: Executor,
  lado: EscopoDaLista,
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
export async function contarAgendamentosDoLado(banco: Executor, lado: EscopoDaLista, situacao: "proximos" | "anteriores", agora: Date): Promise<number> {
  const [linha] = await banco
    .select({ total: count() })
    .from(agendamentos)
    .innerJoin(agendas, eq(agendas.id, agendamentos.agendaId))
    .where(filtroDaSituacao(lado, situacao, agora));
  return linha?.total ?? 0;
}

/** Uma página de atendimentos por um filtro já escopado por quem chama (histórico do cliente, afetados por bloqueio). */
export function listarAgendamentosComPartes(banco: Executor, filtro: SQL | undefined, limite: number, deslocamento: number, ordem: "asc" | "desc" = "desc") {
  const direcao = ordem === "asc" ? asc : desc;
  return consultaComPartes(banco).where(filtro).orderBy(direcao(agendamentos.inicio), direcao(agendamentos.id)).limit(limite).offset(deslocamento);
}

/* ---------- Mudanças ---------- */

export async function atualizarAgendamento(
  transacao: Transacao,
  agendamentoId: string,
  dados: Partial<
    Pick<
      AgendamentoRegistro,
      | "status" | "inicio" | "fim" | "canceladoEm" | "canceladoPor" | "motivoCancelamento" | "chegadaEm" | "chegadaPor" | "inicioRealEm" | "inicioRealPor" | "conclusaoRealEm" | "naoCompareceuEm"
      | "minutosExtras" | "riscoAceitoEm" | "agendaId" | "vinculoId" | "servicoVinculoId" | "profissionalOriginalId"
    >
  >,
): Promise<void> {
  await transacao.update(agendamentos).set(dados).where(eq(agendamentos.id, agendamentoId));
}

export async function registrarEvento(
  banco: Executor,
  evento: {
    agendamentoId: string;
    evento: EventoOperacional;
    autorIdentidadeId: string;
    autorPapel: PapelNoAgendamento;
    inicioAnterior?: Date;
    fimAnterior?: Date;
    inicioNovo?: Date;
    fimNovo?: Date;
    detalhe?: string;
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
      detalhe: historicoAgendamento.detalhe,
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
export async function listarBloqueiosEntre(banco: Executor, agendaId: string, primeiraData: string, ultimaData: string, vinculoId?: string) {
  const linhas = await banco
    .select({ id: bloqueiosAgenda.id, dataInicio: bloqueiosAgenda.dataInicio, dataFim: bloqueiosAgenda.dataFim, horaInicio: bloqueiosAgenda.horaInicio, horaFim: bloqueiosAgenda.horaFim, motivo: bloqueiosAgenda.motivo })
    .from(bloqueiosAgenda)
    .where(and(eq(bloqueiosAgenda.agendaId, agendaId), vinculoId ? or(isNull(bloqueiosAgenda.vinculoId), eq(bloqueiosAgenda.vinculoId, vinculoId)) : undefined, lte(bloqueiosAgenda.dataInicio, ultimaData), gte(bloqueiosAgenda.dataFim, primeiraData)))
    .orderBy(asc(bloqueiosAgenda.dataInicio), sql`${bloqueiosAgenda.horaInicio} asc nulls first`);
  return linhas.map((linha) => ({ ...linha, horaInicio: linha.horaInicio?.slice(0, 5) ?? null, horaFim: linha.horaFim?.slice(0, 5) ?? null }));
}
