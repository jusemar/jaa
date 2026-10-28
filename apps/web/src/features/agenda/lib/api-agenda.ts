import {
  agendaDoDiaSchema,
  respostaAgendaDaIdentidadeSchema,
  resumoMesAgendaSchema,
  type AgendaDoDia,
  type BloqueioAgendaEntrada,
  type ConfiguracaoAgendaEntrada,
  type CriarServicoOferecidoEntrada,
  type EditarAtividadeAgendaEntrada,
  type EditarServicoOferecidoEntrada,
  type HorariosAtendimentoEntrada,
  type RespostaAgendaDaIdentidade,
  type ResumoMesAgenda,
} from "@jaa/contratos";
import { requisitarApi, type ResultadoApi } from "@/lib/api";
import { cabecalhosIdentidadeAtuante } from "@/lib/identidade-atuante";
import type { OperacoesAtividade } from "@/features/profissional/components/tipos";

/*
 * AGENDA — cliente da API, sempre da agenda da identidade PESSOAL da sessão (`/agenda/...`), com ou sem
 * Perfil Profissional: é a MESMA agenda. Leituras da operação (dia e mês) e toda a configuração: ativar,
 * desativar, fuso, regras, bloqueios, atividades (livres), horários e serviços. Toda mutação devolve a
 * agenda atualizada; a tela troca o estado inteiro pela resposta do servidor, que é a autoridade.
 */

type Metodo = "POST" | "PUT" | "PATCH" | "DELETE";
type RespostaAgenda = Promise<ResultadoApi<RespostaAgendaDaIdentidade>>;

function mutar(caminho: string, metodo: Metodo, corpo?: unknown): RespostaAgenda {
  return requisitarApi(`/agenda${caminho}`, respostaAgendaDaIdentidadeSchema, {
    method: metodo,
    headers: cabecalhosIdentidadeAtuante(),
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
}

export const buscarAgendaDoDia = (data?: string): Promise<ResultadoApi<AgendaDoDia>> =>
  requisitarApi(`/agenda/dia${data ? `?data=${data}` : ""}`, agendaDoDiaSchema, { headers: cabecalhosIdentidadeAtuante() });

export const buscarResumoDoMes = (mes: string): Promise<ResultadoApi<ResumoMesAgenda>> =>
  requisitarApi(`/agenda/mes?mes=${mes}`, resumoMesAgendaSchema, { headers: cabecalhosIdentidadeAtuante() });

export const buscarAgenda = (): RespostaAgenda => requisitarApi("/agenda", respostaAgendaDaIdentidadeSchema, { headers: cabecalhosIdentidadeAtuante() });
export const ativarAgenda = () => mutar("/ativar", "POST");
export const desativarAgenda = () => mutar("/desativar", "POST");
export const salvarFusoDaAgenda = (fusoHorario: string) => mutar("/preferencias", "PATCH", { fusoHorario });
export const salvarRegrasDaAgenda = (entrada: ConfiguracaoAgendaEntrada) => mutar("/configuracao", "PATCH", entrada);
export const adicionarBloqueio = (entrada: BloqueioAgendaEntrada) => mutar("/bloqueios", "POST", entrada);
export const removerBloqueio = (id: string) => mutar(`/bloqueios/${id}`, "DELETE");

export const criarAtividade = (nome: string) => mutar("/atividades", "POST", { nome });
export const editarAtividade = (id: string, entrada: EditarAtividadeAgendaEntrada) => mutar(`/atividades/${id}`, "PATCH", entrada);
export const removerAtividade = (id: string) => mutar(`/atividades/${id}`, "DELETE");

/** As operações de UMA atividade (horários e serviços) pela porta da agenda — as mesmas telas do Perfil Profissional. */
export const OPERACOES_DA_AGENDA: OperacoesAtividade<RespostaAgendaDaIdentidade> = {
  salvarHorarios: (id: string, entrada: HorariosAtendimentoEntrada) => mutar(`/atividades/${id}/horarios`, "PUT", entrada),
  adicionarServico: (atividadeId: string, entrada: CriarServicoOferecidoEntrada) => mutar(`/atividades/${atividadeId}/servicos`, "POST", entrada),
  editarServico: (atividadeId: string, servicoId: string, entrada: EditarServicoOferecidoEntrada) => mutar(`/atividades/${atividadeId}/servicos/${servicoId}`, "PATCH", entrada),
  excluirServico: (atividadeId: string, servicoId: string) => mutar(`/atividades/${atividadeId}/servicos/${servicoId}`, "DELETE"),
  ordenarServicos: (atividadeId: string, ids: string[]) => mutar(`/atividades/${atividadeId}/servicos/ordem`, "PUT", { ids }),
};
