import type { Banco } from "@jaa/banco";
import { LIMITES_AGENDA, bloqueioAgendaEntradaSchema, configuracaoAgendaEntradaSchema, dataLocalDoInstante, diasEntre } from "@jaa/contratos";
import { agendaDoPerfil, garantirAgendaDoPerfil } from "../../agendas/repositorios/repositorio-agendas.js";
import { contarBloqueiosDesde, inserirBloqueio, removerBloqueio, salvarConfiguracaoAgenda } from "../repositorios/repositorio-agenda.js";
import { buscarPerfilPorIdentidade, travarPerfilPorIdentidade } from "../repositorios/repositorio-perfis-profissionais.js";

/*
 * AGENDA PROFISSIONAL — regras do servidor. Ainda não existe reserva: aqui só se configuram as REGRAS
 * (antecedência, janela, intervalo) e as EXCEÇÕES por data (bloqueios). A grade semanal continua nos
 * horários de atendimento de cada atividade. Nada daqui é publicado para clientes.
 *
 * "Hoje" é sempre a data LOCAL da agenda (`fuso_horario` dela), nunca a do servidor nem a do cliente.
 */

type DadosInvalidos = { tipo: "dados-invalidos"; mensagem: string };
type SemPerfil = { tipo: "perfil-nao-encontrado" };

function invalido(erro: { issues: Array<{ message: string }> }): DadosInvalidos {
  return { tipo: "dados-invalidos", mensagem: erro.issues[0]?.message ?? "Dados inválidos." };
}

export async function definirConfiguracaoAgenda(banco: Banco, identidadeId: string, entrada: unknown): Promise<{ tipo: "salva" } | SemPerfil | DadosInvalidos> {
  const dados = configuracaoAgendaEntradaSchema.safeParse(entrada);
  if (!dados.success) return invalido(dados.error);
  const perfil = await buscarPerfilPorIdentidade(banco, identidadeId);
  if (!perfil) return { tipo: "perfil-nao-encontrado" };
  const { antecedenciaMinimaMinutos, janelaMaximaDias, intervaloMinutos, lembretesMinutos, antecedenciaAlteracaoClienteMinutos, passoHorariosMinutos } = dados.data;
  // A configuração é da agenda da identidade do perfil (o perfil vai junto, enquanto as rotas forem dele).
  await salvarConfiguracaoAgenda(banco, { agendaId: await garantirAgendaDoPerfil(banco, perfil.id), perfilId: perfil.id }, {
    ...(antecedenciaMinimaMinutos === undefined ? {} : { antecedenciaMinimaMinutos }),
    ...(janelaMaximaDias === undefined ? {} : { janelaMaximaDias }),
    ...(intervaloMinutos === undefined ? {} : { intervaloMinutos }),
    ...(lembretesMinutos === undefined ? {} : { lembretesMinutos }),
    ...(antecedenciaAlteracaoClienteMinutos === undefined ? {} : { antecedenciaAlteracaoClienteMinutos }),
    ...(passoHorariosMinutos === undefined ? {} : { passoHorariosMinutos }),
  });
  return { tipo: "salva" };
}

export type ResultadoAdicionarBloqueio =
  | { tipo: "bloqueado"; bloqueioId: string }
  | SemPerfil
  | DadosInvalidos
  | { tipo: "limite-bloqueios"; maximo: number };

/** Bloqueia um dia inteiro, vários dias ou um trecho de um dia — de hoje (local) em diante. */
export async function adicionarBloqueioAgenda(banco: Banco, identidadeId: string, entrada: unknown, agora = new Date()): Promise<ResultadoAdicionarBloqueio> {
  const dados = bloqueioAgendaEntradaSchema.safeParse(entrada);
  if (!dados.success) return invalido(dados.error);
  return banco.transaction(async (transacao): Promise<ResultadoAdicionarBloqueio> => {
    const perfil = await travarPerfilPorIdentidade(transacao, identidadeId);
    if (!perfil) return { tipo: "perfil-nao-encontrado" };
    // "Hoje" e o limite de bloqueios são da agenda (no fuso dela); gravar ainda leva o perfil (escrita dupla).
    const agenda = await agendaDoPerfil(transacao, perfil);
    const hoje = dataLocalDoInstante(agora, agenda.fusoHorario);
    if (dados.data.dataFim < hoje) return { tipo: "dados-invalidos", mensagem: "Escolha hoje ou uma data futura." };
    if (diasEntre(hoje, dados.data.dataInicio) > LIMITES_AGENDA.bloqueioAteDiasAFrente) return { tipo: "dados-invalidos", mensagem: "Bloqueie no máximo até um ano à frente." };
    if ((await contarBloqueiosDesde(transacao, agenda.id, hoje)) >= LIMITES_AGENDA.maximoBloqueiosFuturos) {
      return { tipo: "limite-bloqueios", maximo: LIMITES_AGENDA.maximoBloqueiosFuturos };
    }
    return { tipo: "bloqueado", bloqueioId: await inserirBloqueio(transacao, { agendaId: agenda.id, perfilId: perfil.id }, dados.data) };
  });
}

export async function removerBloqueioAgenda(banco: Banco, identidadeId: string, bloqueioId: string): Promise<{ tipo: "removido" } | SemPerfil | { tipo: "bloqueio-nao-encontrado" }> {
  const perfil = await buscarPerfilPorIdentidade(banco, identidadeId);
  if (!perfil) return { tipo: "perfil-nao-encontrado" };
  return (await removerBloqueio(banco, (await agendaDoPerfil(banco, perfil)).id, bloqueioId)) ? { tipo: "removido" } : { tipo: "bloqueio-nao-encontrado" };
}
