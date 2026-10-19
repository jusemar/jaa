import { agendaDoDiaSchema, resumoMesAgendaSchema, type AgendaDoDia, type ResumoMesAgenda } from "@jaa/contratos";
import { requisitarApi, type RespostaApi } from "@/lib/api";

/*
 * ÁREA AGENDA — cliente da API. Leituras do PRÓPRIO profissional (identidade pessoal da sessão): um dia
 * (agendamentos + bloqueios) e o mês (calendário). Ações nos agendamentos: rotas de gestão; bloqueios:
 * rotas da configuração da agenda (as mesmas do Perfil profissional).
 */

export const buscarAgendaDoDia = (data?: string): Promise<RespostaApi<AgendaDoDia>> => requisitarApi(`/profissional/agenda/dia${data ? `?data=${data}` : ""}`, agendaDoDiaSchema);

export const buscarResumoDoMes = (mes: string): Promise<RespostaApi<ResumoMesAgenda>> => requisitarApi(`/profissional/agenda/mes?mes=${mes}`, resumoMesAgendaSchema);
