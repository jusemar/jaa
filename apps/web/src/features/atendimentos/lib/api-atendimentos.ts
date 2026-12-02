import {
  analiseEncaixeSchema,
  agendamentoSchema,
  detalheAgendamentoSchema,
  historicoClienteSchema,
  listaObservacoesSchema,
  minhasFilasSchema,
  painelFilaSchema,
  resultadoBloqueioExtraordinarioSchema,
  type Agendamento,
  type AnaliseEncaixe,
  type DetalheAgendamento,
  type HistoricoCliente,
  type MinhasFilas,
  type ObservacaoInterna,
  type PainelFila,
  type PapelNoAgendamento,
  type RegistrarEncaixeEntrada,
  type ResultadoBloqueioExtraordinario,
} from "@jaa/contratos";
import { requisitarApi, type ResultadoApi } from "@/lib/api";
import { cabecalhosIdentidadeAtuante } from "@/lib/identidade-atuante";

/*
 * OPERAÇÃO DO ATENDIMENTO — cliente da API. A PORTA diz de que lado se age: `/agenda` (o dono da agenda) ou
 * `/equipe` (a empresa, nos atendimentos dela). Toda ação sobre um atendimento devolve o detalhe atualizado.
 */

export type Porta = "agenda" | "equipe";

export const portaDoPapel = (papel: PapelNoAgendamento): Porta => (papel === "empresa" ? "equipe" : "agenda");

const post = (corpo?: unknown): RequestInit => ({ method: "POST", headers: cabecalhosIdentidadeAtuante(), ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }) });
const get = (): RequestInit => ({ headers: cabecalhosIdentidadeAtuante() });
const noAtendimento = (porta: Porta, id: string) => `/${porta}/agendamentos/${id}`;

type Detalhe = Promise<ResultadoApi<DetalheAgendamento>>;

/* Quem administra */
export const registrarChegada = (porta: Porta, id: string): Detalhe => requisitarApi(`${noAtendimento(porta, id)}/chegou`, detalheAgendamentoSchema, post());
export const iniciarAtendimento = (porta: Porta, id: string): Detalhe => requisitarApi(`${noAtendimento(porta, id)}/iniciar`, detalheAgendamentoSchema, post());
export const avisarAtraso = (porta: Porta, id: string): Detalhe => requisitarApi(`${noAtendimento(porta, id)}/avisar-atraso`, detalheAgendamentoSchema, post());
export const antecipar = (porta: Porta, id: string, inicio: string, presencial: boolean): Detalhe => requisitarApi(`${noAtendimento(porta, id)}/antecipar`, detalheAgendamentoSchema, post({ inicio, presencial }));
export const adicionarExtra = (porta: Porta, id: string, entrada: { servicoId: string; precoCentavos?: number; autorizacao: "presencial" | "pedir"; aceitarRisco?: boolean }): Detalhe =>
  requisitarApi(`${noAtendimento(porta, id)}/extras`, detalheAgendamentoSchema, post(entrada));
export const trocarProfissional = (id: string, vinculoId: string, presencial: boolean): Detalhe => requisitarApi(`/equipe/agendamentos/${id}/trocar-profissional`, detalheAgendamentoSchema, post({ vinculoId, presencial }));

export const listarObservacoes = (porta: Porta, id: string): Promise<ResultadoApi<{ itens: ObservacaoInterna[] }>> => requisitarApi(`${noAtendimento(porta, id)}/observacoes`, listaObservacoesSchema, get());
export const adicionarObservacao = (porta: Porta, id: string, texto: string): Promise<ResultadoApi<{ itens: ObservacaoInterna[] }>> => requisitarApi(`${noAtendimento(porta, id)}/observacoes`, listaObservacoesSchema, post({ texto }));

export const historicoDoCliente = (porta: Porta, clienteId: string, pagina: number): Promise<ResultadoApi<HistoricoCliente>> => requisitarApi(`/${porta}/clientes/${clienteId}/historico?pagina=${pagina}`, historicoClienteSchema, get());

export const analisarEncaixe = (porta: Porta, servicoId: string): Promise<ResultadoApi<AnaliseEncaixe>> => requisitarApi(`/${porta}/encaixes/analise?servicoId=${servicoId}`, analiseEncaixeSchema, get());
// Cliente com conta (`clienteIdentidadeId`) OU sem conta (`clienteExterno`: nome e telefone opcional).
export const registrarEncaixe = (porta: Porta, entrada: RegistrarEncaixeEntrada): Promise<ResultadoApi<Agendamento>> =>
  requisitarApi(`/${porta}/encaixes`, agendamentoSchema, post(entrada));

export const registrarImprevisto = (porta: Porta, entrada: { data: string; horaInicio?: string; horaFim?: string; motivo?: string; vinculoId?: string }): Promise<ResultadoApi<ResultadoBloqueioExtraordinario>> =>
  requisitarApi(`/${porta}/bloqueios-extraordinarios`, resultadoBloqueioExtraordinarioSchema, post(entrada));

/* Fila, de quem administra */
export const painelDaFila = (porta: Porta): Promise<ResultadoApi<PainelFila>> => requisitarApi(`/${porta}/fila`, painelFilaSchema, get());
export const adicionarNaFila = (porta: Porta, entrada: { clienteIdentidadeId: string; servicoId: string; vinculoId: string | null }): Promise<ResultadoApi<PainelFila>> => requisitarApi(`/${porta}/fila`, painelFilaSchema, post(entrada));
export const chamarProximo = (porta: Porta, vinculoId?: string): Promise<ResultadoApi<PainelFila>> => requisitarApi(`/${porta}/fila/chamar`, painelFilaSchema, post(vinculoId ? { vinculoId } : {}));
export const pularDaFila = (porta: Porta, entradaId: string): Promise<ResultadoApi<PainelFila>> => requisitarApi(`/${porta}/fila/${entradaId}/pular`, painelFilaSchema, post());
export const trocarNaFila = (porta: Porta, entradaId: string, vinculoId: string | null): Promise<ResultadoApi<PainelFila>> => requisitarApi(`/${porta}/fila/${entradaId}/trocar`, painelFilaSchema, post({ vinculoId }));
export const atenderDaFila = (porta: Porta, entradaId: string, entrada: { idCliente: string; vinculoId?: string; aceitarRisco?: boolean }): Promise<ResultadoApi<Agendamento>> =>
  requisitarApi(`/${porta}/fila/${entradaId}/atender`, agendamentoSchema, post(entrada));

/* O cliente */
export const avisarQueCheguei = (id: string): Detalhe => requisitarApi(`/agendamentos/${id}/cheguei`, detalheAgendamentoSchema, post());
export const responderOferta = (id: string, ofertaId: string, aceitar: boolean): Detalhe => requisitarApi(`/agendamentos/${id}/ofertas/${ofertaId}/${aceitar ? "aceitar" : "recusar"}`, detalheAgendamentoSchema, post());
export const responderExtra = (id: string, extraId: string, autorizar: boolean): Detalhe => requisitarApi(`/agendamentos/${id}/extras/${extraId}/${autorizar ? "autorizar" : "recusar"}`, detalheAgendamentoSchema, post());

export const entrarNaFila = (entrada: { prestadorIdentidadeId: string; servicoId: string; vinculoId: string | null }): Promise<ResultadoApi<MinhasFilas>> => requisitarApi("/fila", minhasFilasSchema, post(entrada));
export const minhasFilas = (): Promise<ResultadoApi<MinhasFilas>> => requisitarApi("/fila/minhas", minhasFilasSchema, get());
export const trocarMinhaFila = (entradaId: string, vinculoId: string | null): Promise<ResultadoApi<MinhasFilas>> => requisitarApi(`/fila/${entradaId}/trocar`, minhasFilasSchema, post({ vinculoId }));
export const sairDaFila = (entradaId: string): Promise<ResultadoApi<MinhasFilas>> => requisitarApi(`/fila/${entradaId}/sair`, minhasFilasSchema, post());
