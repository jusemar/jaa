import {
  detalheAgendamentoSchema,
  disponibilidadeServicoSchema,
  listaAgendamentosSchema,
  type DetalheAgendamento,
  type DisponibilidadeServico,
  type ListaAgendamentos,
  type PapelNoAgendamento,
} from "@jaa/contratos";
import { requisitarApi, type ResultadoApi } from "@/lib/api";
import { cabecalhosIdentidadeAtuante } from "@/lib/identidade-atuante";

/*
 * AGENDAMENTOS — cliente da API. O LADO escolhe a família de rotas (cliente: /agendamentos;
 * profissional: /profissional/agendamentos); quem é o cliente ou o profissional vem da SESSÃO.
 * Toda mudança devolve o detalhe atualizado (agendamento + histórico), que a tela adota como está.
 */

export type AcaoDeMudanca = "cancelar" | "concluir" | "nao-compareceu";

const base = (papel: PapelNoAgendamento) => (papel === "cliente" ? "/agendamentos" : "/profissional/agendamentos");

export function listarAgendamentos(papel: PapelNoAgendamento, situacao: "proximos" | "anteriores", pagina = 0): Promise<ResultadoApi<ListaAgendamentos>> {
  return requisitarApi(`${base(papel)}?situacao=${situacao}&pagina=${pagina}`, listaAgendamentosSchema, { headers: cabecalhosIdentidadeAtuante() });
}

export function obterAgendamento(papel: PapelNoAgendamento, id: string): Promise<ResultadoApi<DetalheAgendamento>> {
  return requisitarApi(`${base(papel)}/${id}`, detalheAgendamentoSchema, { headers: cabecalhosIdentidadeAtuante() });
}

// Horários para reagendar numa data: mesma duração contratada, sem contar o próprio agendamento.
export function horariosParaReagendar(papel: PapelNoAgendamento, id: string, data: string): Promise<ResultadoApi<DisponibilidadeServico>> {
  return requisitarApi(`${base(papel)}/${id}/horarios?data=${encodeURIComponent(data)}`, disponibilidadeServicoSchema, { headers: cabecalhosIdentidadeAtuante() });
}

export function mudarAgendamento(papel: PapelNoAgendamento, id: string, acao: AcaoDeMudanca): Promise<ResultadoApi<DetalheAgendamento>> {
  return requisitarApi(`${base(papel)}/${id}/${acao}`, detalheAgendamentoSchema, { method: "POST", headers: cabecalhosIdentidadeAtuante() });
}

export function reagendar(papel: PapelNoAgendamento, id: string, inicio: string): Promise<ResultadoApi<DetalheAgendamento>> {
  return requisitarApi(`${base(papel)}/${id}/reagendar`, detalheAgendamentoSchema, { method: "POST", headers: cabecalhosIdentidadeAtuante(), body: JSON.stringify({ inicio }) });
}
