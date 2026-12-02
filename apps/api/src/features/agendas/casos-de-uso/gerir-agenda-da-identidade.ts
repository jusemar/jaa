import type { Banco } from "@jaa/banco";
import { perfisProfissionais } from "@jaa/banco/schema";
import {
  LIMITES_ATIVIDADES_AGENDA,
  criarAtividadeAgendaEntradaSchema,
  dataLocalDoInstante,
  editarAtividadeAgendaEntradaSchema,
  preferenciasAgendaEntradaSchema,
  type AgendaDaIdentidade,
} from "@jaa/contratos";
import { eq } from "drizzle-orm";
import { lerConfiguracaoAgenda, listarBloqueiosDesde } from "../../profissionais/repositorios/repositorio-agenda.js";
import { listarServicosOferecidosDasAtividades, restricaoViolada } from "../../profissionais/repositorios/repositorio-oferta-profissional.js";
import { buscarPerfilPorIdentidade, definirPermiteAgendamentoDoServico, listarPeriodosDosServicos } from "../../profissionais/repositorios/repositorio-perfis-profissionais.js";
import { RESTRICOES_SERVICO_COM_AGENDAMENTO, RESTRICOES_SERVICO_EM_USO } from "../../profissionais/casos-de-uso/gerir-oferta-profissional.js";
import {
  ativarAgendaDaIdentidade,
  atualizarAgenda,
  fusoInicialDaIdentidade,
  buscarAgendaDaIdentidade,
  buscarAtividadeDaAgenda,
  contarAtividadesLivres,
  garantirAgendaDoPerfil,
  garantirConfiguracaoDaAgenda,
  inserirAtividade,
  listarAtividadesDaAgenda,
  removerAtividadeLivre,
  renomearAtividadeLivre,
} from "../repositorios/repositorio-agendas.js";
import { travarDono, type SemAgenda } from "./dono-da-agenda.js";

/*
 * A AGENDA DA IDENTIDADE (pessoal OU empresarial, cada uma com a sua) — sem exigir Perfil Profissional
 * (empresa nunca tem um). Ativar não cria perfil
 * nem coloca ninguém na busca; quem já tem Perfil Profissional ativa a MESMA agenda dele. Desativar só
 * desliga novas marcações: nada é apagado e o que já foi marcado continua (cancelar é decisão de cada
 * agendamento). Atividade LIVRE (nome próprio) é daqui; a do catálogo continua no Perfil Profissional.
 * Serviços, horários, regras e bloqueios usam os casos de uso de sempre, pela porta "agenda".
 */

type DadosInvalidos = { tipo: "dados-invalidos"; mensagem: string };

function invalido(erro: { issues: Array<{ message: string }> }): DadosInvalidos {
  return { tipo: "dados-invalidos", mensagem: erro.issues[0]?.message ?? "Dados inválidos." };
}

const RESTRICAO_NOME_REPETIDO = "servicos_perfil_nome_por_agenda_unico";

/** A agenda na visão da dona, ou null se ainda não foi ativada. */
export async function lerAgendaDaIdentidade(banco: Banco, identidadeId: string, agora = new Date()): Promise<AgendaDaIdentidade | null> {
  const agenda = await buscarAgendaDaIdentidade(banco, identidadeId);
  if (!agenda) return null;
  const [configuracao, bloqueios, atividades] = await Promise.all([
    lerConfiguracaoAgenda(banco, agenda.id),
    listarBloqueiosDesde(banco, agenda.id, dataLocalDoInstante(agora, agenda.fusoHorario)),
    listarAtividadesDaAgenda(banco, agenda.id),
  ]);
  const ids = atividades.map((atividade) => atividade.id);
  const [periodos, oferecidos] = await Promise.all([listarPeriodosDosServicos(banco, ids), listarServicosOferecidosDasAtividades(banco, ids)]);
  return {
    id: agenda.id,
    identidadeId,
    ativa: agenda.ativa,
    fusoHorario: agenda.fusoHorario,
    ...configuracao,
    bloqueios,
    atividades: atividades.map((atividade) => ({
      id: atividade.id,
      nome: atividade.nome,
      origem: atividade.livre ? ("livre" as const) : ("catalogo" as const),
      permiteAgendamento: atividade.permiteAgendamento,
      periodos: periodos.filter((periodo) => periodo.servicoPerfilId === atividade.id).map(({ diaSemana, inicio, fim }) => ({ diaSemana, inicio, fim })),
      servicosOferecidos: oferecidos.filter((oferecido) => oferecido.servicoPerfilId === atividade.id).map(({ servicoPerfilId: _, ...servico }) => servico),
    })),
  };
}

/**
 * ATIVAR a agenda da identidade: idempotente e numa transação. Já existindo (inclusive a do Perfil
 * Profissional), é ELA que volta ativa; não existindo, nasce — com o id do perfil se houver perfil (a
 * mesma regra da escrita dupla), senão nova no fuso inicial (o da empresa, para identidade empresarial).
 * A configuração nasce nos padrões — os mesmos para pessoa e empresa.
 */
export async function ativarAgenda(banco: Banco, identidadeId: string): Promise<{ tipo: "ativada" }> {
  await banco.transaction(async (transacao) => {
    const perfil = await buscarPerfilPorIdentidade(transacao, identidadeId);
    const agendaId = perfil
      ? await garantirAgendaDoPerfil(transacao, perfil.id)
      : await ativarAgendaDaIdentidade(transacao, identidadeId, await fusoInicialDaIdentidade(transacao, identidadeId));
    if (perfil) await atualizarAgenda(transacao, agendaId, { ativa: true });
    await garantirConfiguracaoDaAgenda(transacao, { agendaId, perfilId: perfil?.id ?? null });
  });
  return { tipo: "ativada" };
}

/** DESATIVAR: só deixa de oferecer novas marcações. Nada é apagado nem cancelado. */
export async function desativarAgenda(banco: Banco, identidadeId: string): Promise<{ tipo: "desativada" } | SemAgenda> {
  const agenda = await buscarAgendaDaIdentidade(banco, identidadeId);
  if (!agenda) return { tipo: "agenda-nao-encontrada" };
  await atualizarAgenda(banco, agenda.id, { ativa: false });
  return { tipo: "desativada" };
}

/** O fuso da agenda (em que a grade e os bloqueios são lidos). Com Perfil Profissional, o dele acompanha. */
export async function definirPreferenciasAgenda(banco: Banco, identidadeId: string, entrada: unknown): Promise<{ tipo: "salva" } | SemAgenda | DadosInvalidos> {
  const dados = preferenciasAgendaEntradaSchema.safeParse(entrada);
  if (!dados.success) return invalido(dados.error);
  return banco.transaction(async (transacao) => {
    const dono = await travarDono(transacao, identidadeId, "agenda");
    if ("tipo" in dono) return dono;
    await atualizarAgenda(transacao, dono.agendaId, { fusoHorario: dados.data.fusoHorario });
    if (dono.perfilId) await transacao.update(perfisProfissionais).set({ fusoHorario: dados.data.fusoHorario }).where(eq(perfisProfissionais.id, dono.perfilId));
    return { tipo: "salva" as const };
  });
}

/* ---------- Atividades livres ---------- */

export type ResultadoCriarAtividade =
  | { tipo: "criada"; atividadeId: string }
  | SemAgenda
  | DadosInvalidos
  | { tipo: "limite-atividades"; maximo: number }
  | { tipo: "atividade-duplicada" };

export async function criarAtividadeLivre(banco: Banco, identidadeId: string, entrada: unknown): Promise<ResultadoCriarAtividade> {
  const dados = criarAtividadeAgendaEntradaSchema.safeParse(entrada);
  if (!dados.success) return invalido(dados.error);
  try {
    return await banco.transaction(async (transacao): Promise<ResultadoCriarAtividade> => {
      const dono = await travarDono(transacao, identidadeId, "agenda");
      if ("tipo" in dono) return dono;
      if ((await contarAtividadesLivres(transacao, dono.agendaId)) >= LIMITES_ATIVIDADES_AGENDA.maximoLivres) {
        return { tipo: "limite-atividades", maximo: LIMITES_ATIVIDADES_AGENDA.maximoLivres };
      }
      // Livre = sem perfil (a do Perfil Profissional é sempre do catálogo).
      return { tipo: "criada", atividadeId: await inserirAtividade(transacao, { agendaId: dono.agendaId }, { nome: dados.data.nome }) };
    });
  } catch (erro) {
    // "Aulas Particulares" = "aulas particulares" = "Áulas particulares": quem compara é o banco.
    if (restricaoViolada(erro, "23505") === RESTRICAO_NOME_REPETIDO) return { tipo: "atividade-duplicada" };
    throw erro;
  }
}

export type ResultadoEditarAtividade =
  | { tipo: "editada" }
  | SemAgenda
  | DadosInvalidos
  | { tipo: "servico-nao-encontrado" }
  | { tipo: "atividade-do-perfil" }
  | { tipo: "atividade-duplicada" };

/** Renomear (só a livre) e/ou "Permitir agendamento" (qualquer atividade da agenda). */
export async function editarAtividadeDaAgenda(banco: Banco, identidadeId: string, atividadeId: string, entrada: unknown): Promise<ResultadoEditarAtividade> {
  const dados = editarAtividadeAgendaEntradaSchema.safeParse(entrada);
  if (!dados.success) return invalido(dados.error);
  try {
    return await banco.transaction(async (transacao): Promise<ResultadoEditarAtividade> => {
      const dono = await travarDono(transacao, identidadeId, "agenda");
      if ("tipo" in dono) return dono;
      const atividade = await buscarAtividadeDaAgenda(transacao, dono.agendaId, atividadeId);
      if (!atividade) return { tipo: "servico-nao-encontrado" };
      if (dados.data.nome !== undefined) {
        if (!atividade.livre) return { tipo: "atividade-do-perfil" };
        await renomearAtividadeLivre(transacao, dono.agendaId, atividadeId, dados.data.nome);
      }
      if (dados.data.permiteAgendamento !== undefined) await definirPermiteAgendamentoDoServico(transacao, atividadeId, dados.data.permiteAgendamento);
      return { tipo: "editada" };
    });
  } catch (erro) {
    if (restricaoViolada(erro, "23505") === RESTRICAO_NOME_REPETIDO) return { tipo: "atividade-duplicada" };
    throw erro;
  }
}

/** Remover só a atividade LIVRE; com serviço já agendado, o banco recusa (o histórico fica). */
export async function removerAtividadeDaAgenda(
  banco: Banco,
  identidadeId: string,
  atividadeId: string,
): Promise<{ tipo: "removida" } | SemAgenda | { tipo: "servico-nao-encontrado" } | { tipo: "atividade-do-perfil" } | { tipo: "atividade-com-agendamentos" } | { tipo: "atividade-em-uso" }> {
  try {
    return await banco.transaction(async (transacao) => {
      const dono = await travarDono(transacao, identidadeId, "agenda");
      if ("tipo" in dono) return dono;
      const atividade = await buscarAtividadeDaAgenda(transacao, dono.agendaId, atividadeId);
      if (!atividade) return { tipo: "servico-nao-encontrado" as const };
      if (!atividade.livre) return { tipo: "atividade-do-perfil" as const };
      await removerAtividadeLivre(transacao, dono.agendaId, atividadeId);
      return { tipo: "removida" as const };
    });
  } catch (erro) {
    const restricao = restricaoViolada(erro, "23001");
    if (RESTRICOES_SERVICO_COM_AGENDAMENTO.has(restricao)) return { tipo: "atividade-com-agendamentos" };
    if (RESTRICOES_SERVICO_EM_USO.has(restricao)) return { tipo: "atividade-em-uso" };
    throw erro;
  }
}
