import { agendaDoDiaSchema, contextoContaSchema, capacidadesConhecidas, resumoMesAgendaSchema, type AgendaDoDia, type ResumoMesAgenda } from "@jaa/contratos";
import { requisitarApi, type ResultadoApi } from "@/lib/api";

/*
 * ÁREA AGENDA — cliente da API. Leituras do PRÓPRIO profissional (identidade pessoal da sessão): um dia
 * (agendamentos + bloqueios) e o mês (calendário). Ações nos agendamentos: rotas de gestão; bloqueios:
 * rotas da configuração da agenda (as mesmas do Perfil profissional).
 */

export const buscarAgendaDoDia = (data?: string): Promise<ResultadoApi<AgendaDoDia>> => requisitarApi(`/profissional/agenda/dia${data ? `?data=${data}` : ""}`, agendaDoDiaSchema);

export const buscarResumoDoMes = (mes: string): Promise<ResultadoApi<ResumoMesAgenda>> => requisitarApi(`/profissional/agenda/mes?mes=${mes}`, resumoMesAgendaSchema);

/** A conta tem a área Agenda? (Capacidade do contexto da conta — só navegação; cada rota autoriza sozinha.) */
export async function contaTemAgenda(): Promise<boolean> {
  const resposta = await requisitarApi("/conta/contexto", contextoContaSchema);
  return resposta.ok && capacidadesConhecidas(resposta.dados.capacidades).some((capacidade) => capacidade.tipo === "agenda_profissional");
}
