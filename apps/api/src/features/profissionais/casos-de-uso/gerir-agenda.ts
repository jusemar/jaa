import type { Banco } from "@jaa/banco";
import { LIMITES_AGENDA, bloqueioAgendaEntradaSchema, configuracaoAgendaEntradaSchema, dataLocalDoInstante, diasEntre } from "@jaa/contratos";
import { travarDono, type SemDono, type Via } from "../../agendas/casos-de-uso/dono-da-agenda.js";
import { contarBloqueiosDesde, inserirBloqueio, removerBloqueio, salvarConfiguracaoAgenda } from "../repositorios/repositorio-agenda.js";

/*
 * AGENDA PROFISSIONAL — regras do servidor. Ainda não existe reserva: aqui só se configuram as REGRAS
 * (antecedência, janela, intervalo) e as EXCEÇÕES por data (bloqueios). A grade semanal continua nos
 * horários de atendimento de cada atividade. Nada daqui é publicado para clientes.
 *
 * "Hoje" é sempre a data LOCAL da agenda (`fuso_horario` dela), nunca a do servidor nem a do cliente.
 */

type DadosInvalidos = { tipo: "dados-invalidos"; mensagem: string };

function invalido(erro: { issues: Array<{ message: string }> }): DadosInvalidos {
  return { tipo: "dados-invalidos", mensagem: erro.issues[0]?.message ?? "Dados inválidos." };
}

/*
 * As REGRAS e os BLOQUEIOS são da AGENDA. `via` diz por qual porta o dono chegou: "perfil" (rotas do
 * Perfil Profissional, exigem o perfil) ou "agenda" (rotas da agenda, exigem só a agenda). O resto é igual.
 */

export async function definirConfiguracaoAgenda(banco: Banco, identidadeId: string, entrada: unknown, via: Via = "perfil"): Promise<{ tipo: "salva" } | SemDono | DadosInvalidos> {
  const dados = configuracaoAgendaEntradaSchema.safeParse(entrada);
  if (!dados.success) return invalido(dados.error);
  const { antecedenciaMinimaMinutos, janelaMaximaDias, intervaloMinutos, lembretesMinutos, antecedenciaAlteracaoClienteMinutos, passoHorariosMinutos } = dados.data;
  return banco.transaction(async (transacao) => {
    const dono = await travarDono(transacao, identidadeId, via);
    if ("tipo" in dono) return dono;
    await salvarConfiguracaoAgenda(transacao, { agendaId: dono.agendaId, perfilId: dono.perfilId }, {
      ...(antecedenciaMinimaMinutos === undefined ? {} : { antecedenciaMinimaMinutos }),
      ...(janelaMaximaDias === undefined ? {} : { janelaMaximaDias }),
      ...(intervaloMinutos === undefined ? {} : { intervaloMinutos }),
      ...(lembretesMinutos === undefined ? {} : { lembretesMinutos }),
      ...(antecedenciaAlteracaoClienteMinutos === undefined ? {} : { antecedenciaAlteracaoClienteMinutos }),
      ...(passoHorariosMinutos === undefined ? {} : { passoHorariosMinutos }),
    });
    return { tipo: "salva" as const };
  });
}

export type ResultadoAdicionarBloqueio =
  | { tipo: "bloqueado"; bloqueioId: string }
  | SemDono
  | DadosInvalidos
  | { tipo: "limite-bloqueios"; maximo: number };

/** Bloqueia um dia inteiro, vários dias ou um trecho de um dia — de hoje (local, no fuso da agenda) em diante. */
export async function adicionarBloqueioAgenda(banco: Banco, identidadeId: string, entrada: unknown, agora = new Date(), via: Via = "perfil"): Promise<ResultadoAdicionarBloqueio> {
  const dados = bloqueioAgendaEntradaSchema.safeParse(entrada);
  if (!dados.success) return invalido(dados.error);
  return banco.transaction(async (transacao): Promise<ResultadoAdicionarBloqueio> => {
    const dono = await travarDono(transacao, identidadeId, via);
    if ("tipo" in dono) return dono;
    const hoje = dataLocalDoInstante(agora, dono.fusoHorario);
    if (dados.data.dataFim < hoje) return { tipo: "dados-invalidos", mensagem: "Escolha hoje ou uma data futura." };
    if (diasEntre(hoje, dados.data.dataInicio) > LIMITES_AGENDA.bloqueioAteDiasAFrente) return { tipo: "dados-invalidos", mensagem: "Bloqueie no máximo até um ano à frente." };
    if ((await contarBloqueiosDesde(transacao, dono.agendaId, hoje)) >= LIMITES_AGENDA.maximoBloqueiosFuturos) {
      return { tipo: "limite-bloqueios", maximo: LIMITES_AGENDA.maximoBloqueiosFuturos };
    }
    return { tipo: "bloqueado", bloqueioId: await inserirBloqueio(transacao, { agendaId: dono.agendaId, perfilId: dono.perfilId }, dados.data) };
  });
}

export async function removerBloqueioAgenda(banco: Banco, identidadeId: string, bloqueioId: string, via: Via = "perfil"): Promise<{ tipo: "removido" } | SemDono | { tipo: "bloqueio-nao-encontrado" }> {
  return banco.transaction(async (transacao) => {
    const dono = await travarDono(transacao, identidadeId, via);
    if ("tipo" in dono) return dono;
    return (await removerBloqueio(transacao, dono.agendaId, bloqueioId)) ? { tipo: "removido" as const } : { tipo: "bloqueio-nao-encontrado" as const };
  });
}
