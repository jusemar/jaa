import {
  detalheAgendamentoSchema,
  diasParaReagendarSchema,
  disponibilidadeServicoSchema,
  listaAgendamentosPaginadaSchema,
  listaAgendamentosSchema,
  type DetalheAgendamento,
  type DiasParaReagendar,
  type FormaPagamentoCliente,
  type DisponibilidadeServico,
  type ListaAgendamentos,
  type ListaAgendamentosPaginada,
  type OrdemListaAgendamentos,
  type PapelNoAgendamento,
} from "@jaa/contratos";
import { requisitarApi, type RespostaApi } from "@/lib/api";
import { cabecalhosIdentidadeAtuante } from "@/lib/identidade-atuante";

/*
 * AGENDAMENTOS — cliente da API. O LADO escolhe a família de rotas (cliente: /agendamentos;
 * dono da agenda — papel "profissional": /agenda/agendamentos, com ou sem Perfil Profissional); quem é o
 * cliente ou o dono vem da SESSÃO.
 * Toda mudança devolve o detalhe atualizado (agendamento + histórico), que a tela adota como está.
 * As MESMAS rotas da Web.
 */

export type AcaoDeMudanca = "cancelar" | "concluir" | "nao-compareceu";

// Empresa = atendimento marcado POR ELA (equipe): a identidade empresarial atuante administra só os dela.
const base = (papel: PapelNoAgendamento) => (papel === "cliente" ? "/agendamentos" : papel === "empresa" ? "/equipe/agendamentos" : "/agenda/agendamentos");

export function listarAgendamentos(papel: PapelNoAgendamento, situacao: "proximos" | "anteriores", pagina = 0): Promise<RespostaApi<ListaAgendamentos>> {
  return requisitarApi(`${base(papel)}?situacao=${situacao}&pagina=${pagina}`, listaAgendamentosSchema, { headers: cabecalhosIdentidadeAtuante() });
}

// A lista com total e páginas (Agenda): `porPagina` 10/20/50 e a ordem pedida, sempre a do servidor.
export function listarAgendamentosPaginados(
  papel: PapelNoAgendamento,
  situacao: "proximos" | "anteriores",
  pagina: number,
  porPagina: number,
  ordem: OrdemListaAgendamentos,
): Promise<RespostaApi<ListaAgendamentosPaginada>> {
  return requisitarApi(`${base(papel)}?situacao=${situacao}&pagina=${pagina}&porPagina=${porPagina}&ordem=${ordem}`, listaAgendamentosPaginadaSchema, { headers: cabecalhosIdentidadeAtuante() });
}

export function obterAgendamento(papel: PapelNoAgendamento, id: string): Promise<RespostaApi<DetalheAgendamento>> {
  return requisitarApi(`${base(papel)}/${id}`, detalheAgendamentoSchema, { headers: cabecalhosIdentidadeAtuante() });
}

// Horários para reagendar numa data: mesma duração contratada, sem contar o próprio agendamento.
export function horariosParaReagendar(papel: PapelNoAgendamento, id: string, data: string): Promise<RespostaApi<DisponibilidadeServico>> {
  return requisitarApi(`${base(papel)}/${id}/horarios?data=${encodeURIComponent(data)}`, disponibilidadeServicoSchema, { headers: cabecalhosIdentidadeAtuante() });
}

// Dias para reagendar num mês (AAAA-MM): o calendário, com a janela e as regras de quem reagenda.
export function diasParaReagendar(papel: PapelNoAgendamento, id: string, mes: string): Promise<RespostaApi<DiasParaReagendar>> {
  return requisitarApi(`${base(papel)}/${id}/dias?mes=${encodeURIComponent(mes)}`, diasParaReagendarSchema, { headers: cabecalhosIdentidadeAtuante() });
}

export function mudarAgendamento(papel: PapelNoAgendamento, id: string, acao: AcaoDeMudanca, corpo?: { motivo: string } | { formaPagamento: FormaPagamentoCliente }): Promise<RespostaApi<DetalheAgendamento>> {
  return requisitarApi(`${base(papel)}/${id}/${acao}`, detalheAgendamentoSchema, { method: "POST", headers: cabecalhosIdentidadeAtuante(), ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
}

export function reagendar(papel: PapelNoAgendamento, id: string, inicio: string): Promise<RespostaApi<DetalheAgendamento>> {
  return requisitarApi(`${base(papel)}/${id}/reagendar`, detalheAgendamentoSchema, { method: "POST", headers: cabecalhosIdentidadeAtuante(), body: JSON.stringify({ inicio }) });
}
