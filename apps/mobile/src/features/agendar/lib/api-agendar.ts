import {
  agendaPublicaSchema,
  agendamentoSchema,
  diasDisponiveisServicoSchema,
  disponibilidadeServicoSchema,
  type AgendaPublica,
  type AgendarClienteEntrada,
  type Agendamento,
  type ConfirmarAgendamentoEntrada,
  type DiasDisponiveisServico,
  type DisponibilidadeServico,
} from "@jaa/contratos";
import { requisitarApi, type RespostaApi } from "@/lib/api";
import { cabecalhosIdentidadeAtuante } from "@/lib/identidade-atuante";

/*
 * AGENDAR — cliente da API. Serviços e horários vêm da agenda PÚBLICA da identidade
 * (`/identidades/:id/agenda`: com ou sem Perfil Profissional — uma descoberta, um fluxo); só a
 * confirmação exige conta e usa a identidade atuante. As MESMAS rotas da Web.
 */

export const buscarAgendaPublica = (identidadeId: string): Promise<RespostaApi<AgendaPublica>> => requisitarApi(`/identidades/${identidadeId}/agenda`, agendaPublicaSchema);

export const buscarHorarios = (identidadeId: string, servicoId: string, data: string): Promise<RespostaApi<DisponibilidadeServico>> =>
  requisitarApi(`/identidades/${identidadeId}/agenda/servicos/${servicoId}/disponibilidade?data=${encodeURIComponent(data)}`, disponibilidadeServicoSchema);

// Dias do mês (AAAA-MM) com pelo menos um horário para o serviço: o calendário marca os outros como sem horário.
export const buscarDiasComHorario = (identidadeId: string, servicoId: string, mes: string): Promise<RespostaApi<DiasDisponiveisServico>> =>
  requisitarApi(`/identidades/${identidadeId}/agenda/servicos/${servicoId}/dias?mes=${encodeURIComponent(mes)}`, diasDisponiveisServicoSchema);

export const confirmarAgendamento = (entrada: ConfirmarAgendamentoEntrada): Promise<RespostaApi<Agendamento>> =>
  requisitarApi("/agendamentos", agendamentoSchema, { method: "POST", headers: cabecalhosIdentidadeAtuante(), body: JSON.stringify(entrada) });

/*
 * O DONO da agenda agendando um cliente na própria Agenda: horários pelas regras dele (sem a antecedência
 * mínima do cliente) e a confirmação pelas rotas da agenda. As MESMAS rotas da Web.
 */
export const buscarHorariosDoProfissional = (servicoId: string, data: string): Promise<RespostaApi<DisponibilidadeServico>> =>
  requisitarApi(`/agenda/servicos/${servicoId}/disponibilidade?data=${encodeURIComponent(data)}`, disponibilidadeServicoSchema, { headers: cabecalhosIdentidadeAtuante() });

export const buscarDiasComHorarioDoProfissional = (servicoId: string, mes: string): Promise<RespostaApi<DiasDisponiveisServico>> =>
  requisitarApi(`/agenda/servicos/${servicoId}/dias?mes=${encodeURIComponent(mes)}`, diasDisponiveisServicoSchema, { headers: cabecalhosIdentidadeAtuante() });

export const agendarCliente = (entrada: AgendarClienteEntrada): Promise<RespostaApi<Agendamento>> =>
  requisitarApi("/agenda/agendamentos", agendamentoSchema, { method: "POST", headers: cabecalhosIdentidadeAtuante(), body: JSON.stringify(entrada) });
