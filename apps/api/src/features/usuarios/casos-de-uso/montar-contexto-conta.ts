import type { Banco } from "@jaa/banco";
import { lancamentosFinanceiros, vinculosProfissionais } from "@jaa/banco/schema";
import { and, count, eq, inArray } from "drizzle-orm";
import {
  VERSAO_CONTEXTO_CONTA,
  situacaoDoPerfil,
  type CapacidadeConta,
  type ContextoConta,
  type EstadoCapacidade,
  type SituacaoPerfilProfissional,
} from "@jaa/contratos";
import { mascararTelefone } from "../../autenticacao/lib/telefone.js";
import { contarVinculosDaPessoaPorStatus } from "../../entregas/repositorios/repositorio-entregadores.js";
import { comFotos, listarIdentidadesOperaveis } from "../../identidades/lib/autorizacao-identidades.js";
import { serializarIdentidadePessoal } from "../../identidades/lib/serializar-identidade.js";
import { buscarIdentidadePessoalDoUsuario } from "../../identidades/repositorios/repositorio-identidades.js";
import { pendenciasDoPerfil } from "../../profissionais/casos-de-uso/gerir-perfil-profissional.js";
import { buscarPerfilPorIdentidade } from "../../profissionais/repositorios/repositorio-perfis-profissionais.js";
import { resumoDaAgenda } from "../../agendamentos/repositorios/repositorio-agendamentos.js";
import { agendaDoPerfil, buscarAgendaDaIdentidade } from "../../agendas/repositorios/repositorio-agendas.js";

/*
 * CONTEXTO DA CONTA: resumo para NAVEGAÇÃO, nunca autorização. Cada capacidade é resolvida por uma
 * consulta curta do próprio domínio, sem carregar os dados dele (vínculos completos, perfil completo).
 * Não depende da identidade atuante: é sempre o que a CONTA tem.
 */

const ESTADO_POR_SITUACAO_PERFIL: Record<SituacaoPerfilProfissional, EstadoCapacidade> = {
  ativo: "ativa",
  incompleto: "pendente",
  inativo: "inativa",
};

// Participação no motor de entregas: ≥ 1 vínculo ativo = ativa; só convites = pendente; senão, ausente.
async function capacidadeEntregadorEmpresa(banco: Banco, usuarioId: string): Promise<CapacidadeConta | null> {
  const { ativo, convidado } = await contarVinculosDaPessoaPorStatus(banco, usuarioId);
  if (ativo === 0 && convidado === 0) return null;
  return {
    tipo: "entregador_empresa",
    estado: ativo > 0 ? "ativa" : "pendente",
    resumo: { vinculosAtivos: ativo, convitesPendentes: convidado },
  };
}

// Perfil Profissional: mesma situação do domínio (inativo/incompleto/ativo); sem perfil = ausente.
async function capacidadePerfilProfissional(banco: Banco, identidadePessoalId: string): Promise<CapacidadeConta | null> {
  const perfil = await buscarPerfilPorIdentidade(banco, identidadePessoalId);
  if (!perfil) return null;
  const pendencias = await pendenciasDoPerfil(banco, perfil.id);
  return {
    tipo: "perfil_profissional",
    estado: ESTADO_POR_SITUACAO_PERFIL[situacaoDoPerfil(perfil.ativo, pendencias)],
    resumo: { pendencias },
  };
}

/*
 * Agenda profissional: aparece com atividade aceitando agendamento OU com agendamentos já recebidos
 * (desligar o agendamento não esconde atendimentos marcados). Ativa = perfil ativo e aceitando.
 */
async function capacidadeAgendaProfissional(banco: Banco, identidadePessoalId: string, agora: Date): Promise<CapacidadeConta | null> {
  const perfil = await buscarPerfilPorIdentidade(banco, identidadePessoalId);
  if (!perfil) return null;
  // A capacidade continua sendo do Perfil Profissional (compatibilidade); o resumo é da agenda dele.
  const { atividadesComAgendamento, total, proximos } = await resumoDaAgenda(banco, (await agendaDoPerfil(banco, perfil)).id, agora);
  if (atividadesComAgendamento === 0 && total === 0) return null;
  return { tipo: "agenda_profissional", estado: perfil.ativo && atividadesComAgendamento > 0 ? "ativa" : "inativa", resumo: { proximos } };
}

/*
 * AGENDA da identidade (independente do Perfil Profissional): aparece para CADA identidade operável que
 * tem agenda — a pessoal e cada empresa —, dizendo DE QUAL identidade é. Quem lê filtra pela identidade
 * atuante: "existe agenda na conta" nunca significa "esta identidade tem agenda".
 */
async function capacidadeAgenda(banco: Banco, identidadeId: string, agora: Date): Promise<CapacidadeConta | null> {
  const agenda = await buscarAgendaDaIdentidade(banco, identidadeId);
  if (!agenda) return null;
  const { proximos } = await resumoDaAgenda(banco, agenda.id, agora);
  return { tipo: "agenda", estado: agenda.ativa ? "ativa" : "inativa", identidadeId, resumo: { proximos } };
}

// Vínculos de atendimento com empresas (negociando ou ativos). Só os finalizados = ausente, exceto se houver conta
// entre as partes: encerrar não apaga o financeiro, e a pessoa precisa continuar chegando nele (0074).
async function capacidadeVinculoProfissional(banco: Banco, identidadePessoalId: string): Promise<CapacidadeConta | null> {
  const linhas = await banco
    .select({ status: vinculosProfissionais.status, total: count() })
    .from(vinculosProfissionais)
    .where(and(eq(vinculosProfissionais.profissionalIdentidadeId, identidadePessoalId), inArray(vinculosProfissionais.status, ["em_negociacao", "ativo"])))
    .groupBy(vinculosProfissionais.status);
  const ativos = linhas.find((linha) => linha.status === "ativo")?.total ?? 0;
  const emNegociacao = linhas.find((linha) => linha.status === "em_negociacao")?.total ?? 0;
  if (ativos === 0 && emNegociacao === 0) {
    const [comConta] = await banco
      .select({ id: lancamentosFinanceiros.id })
      .from(lancamentosFinanceiros)
      .innerJoin(vinculosProfissionais, eq(vinculosProfissionais.id, lancamentosFinanceiros.vinculoId))
      .where(eq(vinculosProfissionais.profissionalIdentidadeId, identidadePessoalId))
      .limit(1);
    if (!comConta) return null;
  }
  return { tipo: "vinculo_profissional", estado: ativos > 0 ? "ativa" : "pendente", resumo: { ativos, emNegociacao } };
}

export async function montarContextoConta(
  banco: Banco,
  usuarioId: string,
  telefone: string | null | undefined,
  // Monta a URL pública da foto a partir da chave gravada (o armazenamento é do servidor).
  urlPublica: (chave: string) => string | null,
): Promise<ContextoConta> {
  const conta = { telefoneMascarado: telefone ? mascararTelefone(telefone) : null };
  const pessoal = await buscarIdentidadePessoalDoUsuario(banco, usuarioId);

  // Cadastro incompleto: sem identidade pessoal não há identidades operáveis nem capacidades.
  if (!pessoal) {
    return { versao: VERSAO_CONTEXTO_CONTA, conta: { ...conta, cadastroCompleto: false }, identidadePessoal: null, identidadesOperaveis: [], capacidades: [] };
  }

  const agora = new Date();
  const [identidadesOperaveis, entregador, perfilProfissional, agendaProfissional, vinculoProfissional] = await Promise.all([
    listarIdentidadesOperaveis(banco, usuarioId),
    capacidadeEntregadorEmpresa(banco, usuarioId),
    capacidadePerfilProfissional(banco, pessoal.id),
    capacidadeAgendaProfissional(banco, pessoal.id, agora),
    capacidadeVinculoProfissional(banco, pessoal.id),
  ]);
  // Uma por identidade operável (a pessoal vem primeiro): poucas por conta, cada uma consulta curta.
  const agendas = await Promise.all(identidadesOperaveis.map((identidade) => capacidadeAgenda(banco, identidade.identidadeId, agora)));

  return {
    versao: VERSAO_CONTEXTO_CONTA,
    conta: { ...conta, cadastroCompleto: true },
    identidadePessoal: serializarIdentidadePessoal(pessoal),
    identidadesOperaveis: await comFotos(banco, identidadesOperaveis, urlPublica),
    capacidades: [entregador, perfilProfissional, agendaProfissional, ...agendas, vinculoProfissional].filter((capacidade) => capacidade !== null),
  };
}
