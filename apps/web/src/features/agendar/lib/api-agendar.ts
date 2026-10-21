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
import { requisitarApi, type ResultadoApi } from "@/lib/api";
import { cabecalhosIdentidadeAtuante } from "@/lib/identidade-atuante";

/*
 * AGENDAR — cliente da API. Serviços e horários vêm da agenda PÚBLICA da identidade
 * (`/identidades/:id/agenda`: com ou sem Perfil Profissional — uma descoberta, um fluxo; funciona para
 * visitante, sem conta); só a confirmação exige conta e usa a identidade atuante. Quem agenda um cliente
 * na PRÓPRIA agenda usa as rotas da agenda (`/agenda/...`).
 */

export const buscarAgendaPublica = (identidadeId: string): Promise<ResultadoApi<AgendaPublica>> => requisitarApi(`/identidades/${identidadeId}/agenda`, agendaPublicaSchema);

export const buscarHorarios = (identidadeId: string, servicoId: string, data: string): Promise<ResultadoApi<DisponibilidadeServico>> =>
  requisitarApi(`/identidades/${identidadeId}/agenda/servicos/${servicoId}/disponibilidade?data=${encodeURIComponent(data)}`, disponibilidadeServicoSchema);

// Dias do mês (AAAA-MM) com pelo menos um horário para o serviço: o calendário marca os outros como sem horário.
export const buscarDiasComHorario = (identidadeId: string, servicoId: string, mes: string): Promise<ResultadoApi<DiasDisponiveisServico>> =>
  requisitarApi(`/identidades/${identidadeId}/agenda/servicos/${servicoId}/dias?mes=${encodeURIComponent(mes)}`, diasDisponiveisServicoSchema);

export const confirmarAgendamento = (entrada: ConfirmarAgendamentoEntrada): Promise<ResultadoApi<Agendamento>> =>
  requisitarApi("/agendamentos", agendamentoSchema, { method: "POST", headers: cabecalhosIdentidadeAtuante(), body: JSON.stringify(entrada) });

/*
 * O PROFISSIONAL agendando um cliente na própria Agenda: horários pelas regras dele (sem a antecedência
 * mínima do cliente) e a confirmação pela rota do profissional. Os serviços são os mesmos da agenda pública.
 */
export const buscarHorariosDoProfissional = (servicoId: string, data: string): Promise<ResultadoApi<DisponibilidadeServico>> =>
  requisitarApi(`/agenda/servicos/${servicoId}/disponibilidade?data=${encodeURIComponent(data)}`, disponibilidadeServicoSchema, { headers: cabecalhosIdentidadeAtuante() });

export const buscarDiasComHorarioDoProfissional = (servicoId: string, mes: string): Promise<ResultadoApi<DiasDisponiveisServico>> =>
  requisitarApi(`/agenda/servicos/${servicoId}/dias?mes=${encodeURIComponent(mes)}`, diasDisponiveisServicoSchema, { headers: cabecalhosIdentidadeAtuante() });

export const agendarCliente = (entrada: AgendarClienteEntrada): Promise<ResultadoApi<Agendamento>> =>
  requisitarApi("/agenda/agendamentos", agendamentoSchema, { method: "POST", headers: cabecalhosIdentidadeAtuante(), body: JSON.stringify(entrada) });
