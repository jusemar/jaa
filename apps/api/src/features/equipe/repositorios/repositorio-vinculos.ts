import type { Banco } from "@jaa/banco";
import {
  agendas,
  condicoesFinanceirasProposta,
  empresas,
  identidades,
  periodosPropostaVinculo,
  propostasVinculo,
  servicosOferecidos,
  servicosPerfil,
  servicosPropostaVinculo,
  servicosProfissionais,
  vinculosProfissionais,
} from "@jaa/banco/schema";
import { FUSO_HORARIO_PADRAO, type CondicoesFinanceiras, type LadoVinculo, type ModeloVinculo, type PeriodoAtendimento, type RegraComissao, type StatusPropostaVinculo, type StatusVinculo, type TipoComissao } from "@jaa/contratos";
import { and, asc, desc, eq, inArray, max, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

/*
 * PERSISTÊNCIA do vínculo profissional ↔ empresa. As regras que não podem falhar moram no BANCO (0072):
 * transições do vínculo, proposta imutável, oferta coerente com o modelo e com as agendas das partes,
 * grade sem sobreposição, agendamento só com vínculo ativo e oferta vigente. Aqui ficam leituras e gravações.
 */

export type Transacao = Parameters<Parameters<Banco["transaction"]>[0]>[0];
export type Executor = Banco | Transacao;

export type VinculoRegistro = typeof vinculosProfissionais.$inferSelect;
export type PropostaRegistro = typeof propostasVinculo.$inferSelect;

/** A regra de comissão guardada em colunas de volta ao formato do contrato (o banco já garante a coerência). */
export function regraDasColunas(tipo: TipoComissao, percentualBp: number | null, fixaCentavos: number | null): RegraComissao {
  if (tipo === "percentual") return { tipo, percentualBp: percentualBp ?? 0 };
  if (tipo === "fixo") return { tipo, valorCentavos: fixaCentavos ?? 0 };
  return { tipo };
}

const colunasDaRegra = (regra: RegraComissao | null | undefined) => ({
  comissaoTipo: regra?.tipo ?? null,
  comissaoPercentualBp: regra?.tipo === "percentual" ? regra.percentualBp : null,
  comissaoFixaCentavos: regra?.tipo === "fixo" ? regra.valorCentavos : null,
});

const horaCurta = (hora: string) => (hora.startsWith("24:") ? "24:00" : hora.slice(0, 5));

const empresaIdentidade = alias(identidades, "empresa_identidade");
const profissional = alias(identidades, "profissional");
const agendaEmpresa = alias(agendas, "agenda_empresa");

/** O vínculo com as duas partes (dados públicos) e o fuso da grade (o da agenda da empresa). */
function consultaVinculos(banco: Executor) {
  return banco
    .select({
      vinculo: vinculosProfissionais,
      empresa: { identidadeId: empresaIdentidade.id, nomeExibicao: empresaIdentidade.nomeExibicao, nomeUsuario: empresaIdentidade.nomeUsuario },
      profissional: { identidadeId: profissional.id, nomeExibicao: profissional.nomeExibicao, nomeUsuario: profissional.nomeUsuario },
      fusoHorario: sql<string>`coalesce(${agendaEmpresa.fusoHorario}, ${empresas.fusoHorario})`,
    })
    .from(vinculosProfissionais)
    .innerJoin(empresas, eq(empresas.id, vinculosProfissionais.empresaId))
    .innerJoin(empresaIdentidade, eq(empresaIdentidade.empresaId, vinculosProfissionais.empresaId))
    .innerJoin(profissional, eq(profissional.id, vinculosProfissionais.profissionalIdentidadeId))
    .leftJoin(agendaEmpresa, eq(agendaEmpresa.identidadeId, empresaIdentidade.id));
}

export type VinculoComPartes = Awaited<ReturnType<typeof listarVinculosDaEmpresa>>[number];

/** Do lado da empresa: os vínculos DELA (em aberto primeiro, depois os finalizados, mais recentes antes). */
export function listarVinculosDaEmpresa(banco: Executor, empresaId: string) {
  return consultaVinculos(banco)
    .where(eq(vinculosProfissionais.empresaId, empresaId))
    .orderBy(sql`${vinculosProfissionais.status} in ('em_negociacao', 'ativo') desc`, desc(vinculosProfissionais.id));
}

/** Do lado do profissional: os vínculos DA pessoa (todas as empresas). */
export function listarVinculosDoProfissional(banco: Executor, identidadeId: string) {
  return consultaVinculos(banco)
    .where(eq(vinculosProfissionais.profissionalIdentidadeId, identidadeId))
    .orderBy(sql`${vinculosProfissionais.status} in ('em_negociacao', 'ativo') desc`, desc(vinculosProfissionais.id));
}

/**
 * Um vínculo, só se quem pergunta estiver do lado pedido: a empresa dona (pelo id interno que a rota já
 * autorizou) ou a pessoa do vínculo. Outro qualquer = null (indistinguível de inexistente).
 */
export async function buscarVinculoDoLado(banco: Executor, vinculoId: string, lado: { lado: "empresa"; empresaId: string } | { lado: "profissional"; identidadeId: string }) {
  const [linha] = await consultaVinculos(banco).where(
    and(
      eq(vinculosProfissionais.id, vinculoId),
      lado.lado === "empresa" ? eq(vinculosProfissionais.empresaId, lado.empresaId) : eq(vinculosProfissionais.profissionalIdentidadeId, lado.identidadeId),
    ),
  );
  return linha ?? null;
}

/** Trava a linha do vínculo: negociações e encerramento do MESMO vínculo ficam em fila. */
export async function travarVinculo(transacao: Transacao, vinculoId: string): Promise<VinculoRegistro | null> {
  const [linha] = await transacao.select().from(vinculosProfissionais).where(eq(vinculosProfissionais.id, vinculoId)).for("update");
  return linha ?? null;
}

export async function vinculoEmAbertoDoPar(banco: Executor, empresaId: string, profissionalIdentidadeId: string): Promise<VinculoRegistro | null> {
  const [linha] = await banco
    .select()
    .from(vinculosProfissionais)
    .where(
      and(
        eq(vinculosProfissionais.empresaId, empresaId),
        eq(vinculosProfissionais.profissionalIdentidadeId, profissionalIdentidadeId),
        inArray(vinculosProfissionais.status, ["em_negociacao", "ativo"]),
      ),
    );
  return linha ?? null;
}

export async function inserirVinculo(banco: Executor, dados: { empresaId: string; profissionalIdentidadeId: string; convidadoPorUsuarioId: string }): Promise<string> {
  const [linha] = await banco.insert(vinculosProfissionais).values(dados).returning({ id: vinculosProfissionais.id });
  if (!linha) throw new Error("Vínculo não criado.");
  return linha.id;
}

export async function atualizarVinculo(
  transacao: Transacao,
  vinculoId: string,
  dados: Partial<Pick<VinculoRegistro, "status" | "propostaVigenteId" | "ativadoEm" | "finalizadoEm" | "finalizadoPor" | "finalizadoPorUsuarioId" | "motivo">>,
): Promise<void> {
  await transacao.update(vinculosProfissionais).set(dados).where(eq(vinculosProfissionais.id, vinculoId));
}

/* ---------- Propostas ---------- */

export async function propostaPendente(banco: Executor, vinculoId: string): Promise<PropostaRegistro | null> {
  const [linha] = await banco
    .select()
    .from(propostasVinculo)
    .where(and(eq(propostasVinculo.vinculoId, vinculoId), eq(propostasVinculo.status, "pendente")));
  return linha ?? null;
}

export async function inserirProposta(
  transacao: Transacao,
  dados: {
    vinculoId: string;
    autorLado: LadoVinculo;
    autorIdentidadeId: string;
    operadorUsuarioId: string;
    modelo: ModeloVinculo;
    mensagem: string | null;
    servicos: ReadonlyArray<{ servicoOferecidoId: string; servicoAgendaId: string; origem: LadoVinculo; precoCentavos: number; duracaoMinutos: number; comissao?: RegraComissao | null | undefined }>;
    periodos: readonly PeriodoAtendimento[];
    financeiro: CondicoesFinanceiras | null;
  },
): Promise<string> {
  // A versão é a seguinte do vínculo (a linha do vínculo está travada por quem chama).
  const [ultima] = await transacao.select({ versao: max(propostasVinculo.versao) }).from(propostasVinculo).where(eq(propostasVinculo.vinculoId, dados.vinculoId));
  const [proposta] = await transacao
    .insert(propostasVinculo)
    .values({
      vinculoId: dados.vinculoId,
      versao: (ultima?.versao ?? 0) + 1,
      autorLado: dados.autorLado,
      autorIdentidadeId: dados.autorIdentidadeId,
      operadorUsuarioId: dados.operadorUsuarioId,
      modelo: dados.modelo,
      mensagem: dados.mensagem,
    })
    .returning({ id: propostasVinculo.id });
  if (!proposta) throw new Error("Proposta não criada.");
  await transacao.insert(servicosPropostaVinculo).values(
    dados.servicos.map(({ comissao, ...servico }) => ({ ...servico, ...colunasDaRegra(comissao), propostaId: proposta.id, vinculoId: dados.vinculoId })),
  );
  if (dados.financeiro) {
    const { comissao, recebedor, desconto, periodicidade } = dados.financeiro;
    const regra = colunasDaRegra(comissao);
    await transacao.insert(condicoesFinanceirasProposta).values({
      propostaId: proposta.id,
      comissaoTipo: comissao.tipo,
      comissaoPercentualBp: regra.comissaoPercentualBp,
      comissaoFixaCentavos: regra.comissaoFixaCentavos,
      recebedor,
      descontoQuem: desconto.quem,
      descontoLimiteBp: desconto.limitePercentualBp,
      periodicidade,
    });
  }
  if (dados.periodos.length > 0) {
    await transacao.insert(periodosPropostaVinculo).values(dados.periodos.map((periodo) => ({ propostaId: proposta.id, diaSemana: periodo.diaSemana, inicio: periodo.inicio, fim: periodo.fim })));
  }
  return proposta.id;
}

/** Fecha a proposta pendente com a resposta (aceita, recusada, substituída ou retirada). */
export async function responderProposta(
  transacao: Transacao,
  propostaId: string,
  resposta: { status: Exclude<StatusPropostaVinculo, "pendente">; lado: LadoVinculo; identidadeId: string; usuarioId: string; em: Date },
): Promise<void> {
  await transacao
    .update(propostasVinculo)
    .set({
      status: resposta.status,
      respondidaEm: resposta.em,
      respondidaPorLado: resposta.lado,
      respondidaPorIdentidadeId: resposta.identidadeId,
      respondidaPorUsuarioId: resposta.usuarioId,
      vigenteDesde: resposta.status === "aceita" ? resposta.em : null,
    })
    .where(and(eq(propostasVinculo.id, propostaId), eq(propostasVinculo.status, "pendente")));
}

export function condicoesDaLinha(linha: typeof condicoesFinanceirasProposta.$inferSelect | null): CondicoesFinanceiras | null {
  if (!linha) return null;
  return {
    comissao: regraDasColunas(linha.comissaoTipo, linha.comissaoPercentualBp, linha.comissaoFixaCentavos),
    recebedor: linha.recebedor,
    desconto: { quem: linha.descontoQuem, limitePercentualBp: linha.descontoLimiteBp },
    periodicidade: linha.periodicidade,
  };
}

/** As condições financeiras de uma versão e as exceções por serviço de base (o que uma proposta nova herda). */
export async function condicoesFinanceirasDaProposta(banco: Executor, propostaId: string) {
  const [[linha], excecoes] = await Promise.all([
    banco.select().from(condicoesFinanceirasProposta).where(eq(condicoesFinanceirasProposta.propostaId, propostaId)),
    banco
      .select({ servicoId: servicosPropostaVinculo.servicoOferecidoId, tipo: servicosPropostaVinculo.comissaoTipo, percentualBp: servicosPropostaVinculo.comissaoPercentualBp, fixaCentavos: servicosPropostaVinculo.comissaoFixaCentavos })
      .from(servicosPropostaVinculo)
      .where(eq(servicosPropostaVinculo.propostaId, propostaId)),
  ]);
  const porServico = new Map<string, RegraComissao>();
  for (const excecao of excecoes) if (excecao.tipo) porServico.set(excecao.servicoId, regraDasColunas(excecao.tipo, excecao.percentualBp, excecao.fixaCentavos));
  return { condicoes: condicoesDaLinha(linha ?? null), excecoes: porServico };
}

/** As propostas dos vínculos (com ofertas e grade), da mais nova para a mais antiga. Três consultas para a lista inteira. */
export async function listarPropostasDosVinculos(banco: Executor, vinculoIds: string[]) {
  if (vinculoIds.length === 0) return [];
  const propostas = await banco
    .select()
    .from(propostasVinculo)
    .where(inArray(propostasVinculo.vinculoId, vinculoIds))
    .orderBy(desc(propostasVinculo.versao));
  const ids = propostas.map((proposta) => proposta.id);
  if (ids.length === 0) return [];
  const [ofertas, periodos, financeiros] = await Promise.all([
    banco
      .select({
        id: servicosPropostaVinculo.id,
        propostaId: servicosPropostaVinculo.propostaId,
        servicoId: servicosPropostaVinculo.servicoOferecidoId,
        nome: servicosOferecidos.nome,
        descricao: servicosOferecidos.descricao,
        origem: servicosPropostaVinculo.origem,
        precoCentavos: servicosPropostaVinculo.precoCentavos,
        duracaoMinutos: servicosPropostaVinculo.duracaoMinutos,
        comissaoTipo: servicosPropostaVinculo.comissaoTipo,
        comissaoPercentualBp: servicosPropostaVinculo.comissaoPercentualBp,
        comissaoFixaCentavos: servicosPropostaVinculo.comissaoFixaCentavos,
      })
      .from(servicosPropostaVinculo)
      .innerJoin(servicosOferecidos, eq(servicosOferecidos.id, servicosPropostaVinculo.servicoOferecidoId))
      .where(inArray(servicosPropostaVinculo.propostaId, ids))
      .orderBy(asc(servicosOferecidos.nome), asc(servicosPropostaVinculo.id)),
    banco
      .select({ propostaId: periodosPropostaVinculo.propostaId, diaSemana: periodosPropostaVinculo.diaSemana, inicio: periodosPropostaVinculo.inicio, fim: periodosPropostaVinculo.fim })
      .from(periodosPropostaVinculo)
      .where(inArray(periodosPropostaVinculo.propostaId, ids))
      .orderBy(asc(periodosPropostaVinculo.diaSemana), asc(periodosPropostaVinculo.inicio)),
    banco.select().from(condicoesFinanceirasProposta).where(inArray(condicoesFinanceirasProposta.propostaId, ids)),
  ]);
  return propostas.map((proposta) => ({
    proposta,
    financeiro: condicoesDaLinha(financeiros.find((linha) => linha.propostaId === proposta.id) ?? null),
    servicos: ofertas
      .filter((oferta) => oferta.propostaId === proposta.id)
      .map(({ propostaId: _proposta, comissaoTipo, comissaoPercentualBp, comissaoFixaCentavos, ...oferta }) => ({
        ...oferta,
        comissao: comissaoTipo ? regraDasColunas(comissaoTipo, comissaoPercentualBp, comissaoFixaCentavos) : null,
      })),
    periodos: periodos
      .filter((periodo) => periodo.propostaId === proposta.id)
      .map((periodo) => ({ diaSemana: periodo.diaSemana, inicio: horaCurta(periodo.inicio), fim: horaCurta(periodo.fim) })),
  }));
}

export type PropostaCompleta = Awaited<ReturnType<typeof listarPropostasDosVinculos>>[number];

/** A grade de uma proposta (a do vínculo naquela versão), para o motor de disponibilidade. */
export async function listarPeriodosDaProposta(banco: Executor, propostaId: string): Promise<PeriodoAtendimento[]> {
  const linhas = await banco
    .select({ diaSemana: periodosPropostaVinculo.diaSemana, inicio: periodosPropostaVinculo.inicio, fim: periodosPropostaVinculo.fim })
    .from(periodosPropostaVinculo)
    .where(eq(periodosPropostaVinculo.propostaId, propostaId))
    .orderBy(asc(periodosPropostaVinculo.diaSemana), asc(periodosPropostaVinculo.inicio));
  return linhas.map((linha) => ({ diaSemana: linha.diaSemana, inicio: horaCurta(linha.inicio), fim: horaCurta(linha.fim) }));
}

/* ---------- Partes e agendas ---------- */

/** A identidade empresarial da empresa (é ela que conversa, recebe avisos e tem a agenda da empresa). */
export async function identidadeDaEmpresa(banco: Executor, empresaId: string): Promise<{ id: string; nomeExibicao: string; nomeUsuario: string } | null> {
  const [linha] = await banco
    .select({ id: identidades.id, nomeExibicao: identidades.nomeExibicao, nomeUsuario: identidades.nomeUsuario })
    .from(identidades)
    .where(and(eq(identidades.empresaId, empresaId), eq(identidades.tipo, "empresarial")));
  return linha ?? null;
}

/** A empresa de uma identidade EMPRESARIAL (a atuante); null para a pessoal. */
export async function empresaDaIdentidade(banco: Executor, identidadeId: string): Promise<string | null> {
  const [linha] = await banco.select({ empresaId: identidades.empresaId }).from(identidades).where(and(eq(identidades.id, identidadeId), eq(identidades.tipo, "empresarial")));
  return linha?.empresaId ?? null;
}

/**
 * A agenda de uma identidade, criada se ainda não existir — SEM ativá-la (ativa = recebe agendamento
 * direto, decisão só do dono). O vínculo precisa da agenda física do profissional e da agenda da empresa
 * (regras de marcação e fuso), mesmo que nenhuma das duas esteja aberta ao público.
 */
export async function garantirAgendaSemAtivar(banco: Executor, identidadeId: string, fusoHorario: string = FUSO_HORARIO_PADRAO): Promise<{ id: string; fusoHorario: string }> {
  await banco.insert(agendas).values({ identidadeId, fusoHorario, ativa: false }).onConflictDoNothing({ target: agendas.identidadeId });
  const [linha] = await banco.select({ id: agendas.id, fusoHorario: agendas.fusoHorario }).from(agendas).where(eq(agendas.identidadeId, identidadeId));
  if (!linha) throw new Error("Agenda não encontrada.");
  return linha;
}

/**
 * Serviços que podem entrar numa proposta: os serviços ATIVOS da agenda da empresa (origem empresa) e os da
 * agenda do profissional (origem profissional). Nenhum é copiado: a oferta só aponta para eles.
 */
export async function servicosDasPartes(banco: Executor, partes: { empresaIdentidadeId: string; profissionalIdentidadeId: string }) {
  return banco
    .select({
      id: servicosOferecidos.id,
      agendaId: servicosOferecidos.agendaId,
      nome: servicosOferecidos.nome,
      descricao: servicosOferecidos.descricao,
      atividade: sql<string>`coalesce(${servicosPerfil.nome}, ${servicosProfissionais.nome})`,
      precoCentavos: servicosOferecidos.precoCentavos,
      duracaoMinutos: servicosOferecidos.duracaoMinutos,
      origem: sql<LadoVinculo>`case when ${agendas.identidadeId} = ${partes.empresaIdentidadeId} then 'empresa' else 'profissional' end`,
    })
    .from(servicosOferecidos)
    .innerJoin(servicosPerfil, eq(servicosPerfil.id, servicosOferecidos.servicoPerfilId))
    .leftJoin(servicosProfissionais, eq(servicosProfissionais.id, servicosPerfil.servicoId))
    .innerJoin(agendas, eq(agendas.id, servicosOferecidos.agendaId))
    .where(and(eq(servicosOferecidos.ativo, true), or(eq(agendas.identidadeId, partes.empresaIdentidadeId), eq(agendas.identidadeId, partes.profissionalIdentidadeId))))
    .orderBy(asc(servicosOferecidos.nome), asc(servicosOferecidos.id));
}

/* ---------- Ofertas vigentes (agendar) ---------- */

const agendaProfissional = alias(agendas, "agenda_profissional");

function consultaOfertasVigentes(banco: Executor) {
  return banco
    .select({
      id: servicosPropostaVinculo.id,
      vinculoId: vinculosProfissionais.id,
      empresaId: vinculosProfissionais.empresaId,
      propostaId: servicosPropostaVinculo.propostaId,
      servicoId: servicosPropostaVinculo.servicoOferecidoId,
      nome: servicosOferecidos.nome,
      descricao: servicosOferecidos.descricao,
      atividadeNome: sql<string>`coalesce(${servicosPerfil.nome}, ${servicosProfissionais.nome})`,
      precoCentavos: servicosPropostaVinculo.precoCentavos,
      duracaoMinutos: servicosPropostaVinculo.duracaoMinutos,
      profissional: { identidadeId: profissional.id, nomeExibicao: profissional.nomeExibicao, nomeUsuario: profissional.nomeUsuario },
      empresaIdentidadeId: empresaIdentidade.id,
      // A agenda FÍSICA da pessoa (onde o agendamento fica) e a da empresa (regras e fuso da grade).
      agendaId: agendaProfissional.id,
      fusoProfissional: agendaProfissional.fusoHorario,
      agendaEmpresaId: agendaEmpresa.id,
      fusoHorario: agendaEmpresa.fusoHorario,
    })
    .from(servicosPropostaVinculo)
    .innerJoin(vinculosProfissionais, and(eq(vinculosProfissionais.id, servicosPropostaVinculo.vinculoId), eq(vinculosProfissionais.propostaVigenteId, servicosPropostaVinculo.propostaId)))
    // Serviço de base desativado por quem o tem: a oferta deixa de ser agendável (não some do histórico).
    .innerJoin(servicosOferecidos, and(eq(servicosOferecidos.id, servicosPropostaVinculo.servicoOferecidoId), eq(servicosOferecidos.ativo, true)))
    .innerJoin(servicosPerfil, eq(servicosPerfil.id, servicosOferecidos.servicoPerfilId))
    .leftJoin(servicosProfissionais, eq(servicosProfissionais.id, servicosPerfil.servicoId))
    .innerJoin(profissional, eq(profissional.id, vinculosProfissionais.profissionalIdentidadeId))
    .innerJoin(agendaProfissional, eq(agendaProfissional.identidadeId, profissional.id))
    .innerJoin(empresaIdentidade, eq(empresaIdentidade.empresaId, vinculosProfissionais.empresaId))
    .innerJoin(agendaEmpresa, eq(agendaEmpresa.identidadeId, empresaIdentidade.id));
}

export type OfertaVigenteRegistro = Awaited<ReturnType<typeof listarOfertasVigentesDaEmpresa>>[number];

/** As ofertas que se agendam AGORA numa empresa: vínculos ATIVOS, versão vigente. */
export function listarOfertasVigentesDaEmpresa(banco: Executor, empresaId: string) {
  return consultaOfertasVigentes(banco)
    .where(and(eq(vinculosProfissionais.empresaId, empresaId), eq(vinculosProfissionais.status, "ativo")))
    .orderBy(asc(profissional.nomeExibicao), asc(servicosOferecidos.nome), asc(servicosPropostaVinculo.id));
}

/** Uma oferta agendável agora nesta empresa (vínculo ativo, versão vigente); senão null. */
export async function buscarOfertaVigente(banco: Executor, empresaId: string, ofertaId: string): Promise<OfertaVigenteRegistro | null> {
  const [linha] = await consultaOfertasVigentes(banco).where(
    and(eq(servicosPropostaVinculo.id, ofertaId), eq(vinculosProfissionais.empresaId, empresaId), eq(vinculosProfissionais.status, "ativo")),
  );
  return linha ?? null;
}

/** A oferta VIGENTE de um vínculo ativo para um serviço de BASE (trocar profissional, atender da fila). */
export async function ofertaVigenteDoVinculoParaServico(banco: Executor, vinculoId: string, servicoOferecidoId: string): Promise<OfertaVigenteRegistro | null> {
  const [linha] = await consultaOfertasVigentes(banco).where(
    and(eq(vinculosProfissionais.id, vinculoId), eq(vinculosProfissionais.status, "ativo"), eq(servicosPropostaVinculo.servicoOferecidoId, servicoOferecidoId)),
  );
  return linha ?? null;
}

/** De qual serviço de base é uma oferta (de qualquer versão). */
export async function servicoBaseDaOferta(banco: Executor, ofertaId: string): Promise<string | null> {
  const [linha] = await banco.select({ id: servicosPropostaVinculo.servicoOferecidoId }).from(servicosPropostaVinculo).where(eq(servicosPropostaVinculo.id, ofertaId));
  return linha?.id ?? null;
}

/** Para reagendar um atendimento da empresa: a grade VIGENTE do vínculo (se ele ainda está ativo) e as agendas. */
export async function contextoDoVinculoParaReagendar(banco: Executor, vinculoId: string) {
  const [linha] = await banco
    .select({
      status: vinculosProfissionais.status,
      propostaId: vinculosProfissionais.propostaVigenteId,
      agendaEmpresaId: agendaEmpresa.id,
      fusoHorario: agendaEmpresa.fusoHorario,
      fusoProfissional: agendaProfissional.fusoHorario,
    })
    .from(vinculosProfissionais)
    .innerJoin(empresaIdentidade, eq(empresaIdentidade.empresaId, vinculosProfissionais.empresaId))
    .innerJoin(agendaEmpresa, eq(agendaEmpresa.identidadeId, empresaIdentidade.id))
    .innerJoin(agendaProfissional, eq(agendaProfissional.identidadeId, vinculosProfissionais.profissionalIdentidadeId))
    .where(eq(vinculosProfissionais.id, vinculoId));
  return linha ?? null;
}

export type StatusDoVinculo = StatusVinculo;
