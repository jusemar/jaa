import {
  agendaEquipeSchema,
  agendamentoSchema,
  detalheVinculoSchema,
  diasDisponiveisServicoSchema,
  disponibilidadeServicoSchema,
  equipePublicaSchema,
  identidadePublicaSchema,
  listaVinculosSchema,
  servicosParaPropostaSchema,
  type AgendaEquipe,
  type AgendarClienteNaEquipeEntrada,
  type AgendarNaEmpresaEntrada,
  type Agendamento,
  type ConvidarProfissionalEntrada,
  type DetalheVinculo,
  type DiasDisponiveisServico,
  type DisponibilidadeServico,
  type EquipePublica,
  type IdentidadePublica,
  type ListaVinculos,
  type ProporCondicoesEntrada,
  type ServicosParaProposta,
  listaAgendamentosPaginadaSchema,
  type ListaAgendamentosPaginada,
} from "@jaa/contratos";
import { requisitarApi, type RespostaApi as ResultadoApi } from "@/lib/api";
import { cabecalhosIdentidadeAtuante } from "@/lib/identidade-atuante";

/*
 * EQUIPE — cliente da API. Dois LADOS do mesmo vínculo, cada um pela sua família de rotas:
 * - EMPRESA: `/empresas/:empresaId/equipe/...` (a conta precisa operar a empresa; o servidor confere);
 * - PROFISSIONAL: `/vinculos/...` (sempre a identidade pessoal da sessão).
 * Quem agenda usa as rotas públicas da equipe e confirma em `/agendamentos/equipe`.
 */

export type LadoDaTela = { lado: "empresa"; empresaId: string } | { lado: "profissional" };

const prefixo = (lado: LadoDaTela, vinculoId: string) => (lado.lado === "empresa" ? `/empresas/${lado.empresaId}/equipe/vinculos/${vinculoId}` : `/vinculos/${vinculoId}`);

const json = (corpo: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(corpo) });

export const listarVinculos = (lado: LadoDaTela): Promise<ResultadoApi<ListaVinculos>> =>
  requisitarApi(lado.lado === "empresa" ? `/empresas/${lado.empresaId}/equipe/vinculos` : "/vinculos", listaVinculosSchema);

export const obterVinculo = (lado: LadoDaTela, vinculoId: string): Promise<ResultadoApi<DetalheVinculo>> => requisitarApi(prefixo(lado, vinculoId), detalheVinculoSchema);

export const convidarProfissional = (empresaId: string, entrada: ConvidarProfissionalEntrada): Promise<ResultadoApi<DetalheVinculo>> =>
  requisitarApi(`/empresas/${empresaId}/equipe/vinculos`, detalheVinculoSchema, json(entrada));

export const proporCondicoes = (lado: LadoDaTela, vinculoId: string, entrada: ProporCondicoesEntrada): Promise<ResultadoApi<DetalheVinculo>> =>
  requisitarApi(`${prefixo(lado, vinculoId)}/propostas`, detalheVinculoSchema, json(entrada));

export const responderProposta = (lado: LadoDaTela, vinculoId: string, acao: "aceitar" | "recusar" | "retirar", propostaId: string): Promise<ResultadoApi<DetalheVinculo>> =>
  requisitarApi(`${prefixo(lado, vinculoId)}/${acao}`, detalheVinculoSchema, json({ propostaId }));

export const encerrarVinculo = (lado: LadoDaTela, vinculoId: string, motivo: string): Promise<ResultadoApi<DetalheVinculo>> =>
  requisitarApi(`${prefixo(lado, vinculoId)}/encerrar`, detalheVinculoSchema, json(motivo.trim() ? { motivo } : {}));

/** Serviços que podem entrar numa proposta: de um vínculo, ou (convite) os da empresa e os da @usuario. */
export const servicosParaProposta = (lado: LadoDaTela, alvo: { vinculoId: string } | { nomeUsuario: string }): Promise<ResultadoApi<ServicosParaProposta>> =>
  requisitarApi(
    "vinculoId" in alvo ? `${prefixo(lado, alvo.vinculoId)}/servicos` : `/empresas/${lado.lado === "empresa" ? lado.empresaId : ""}/equipe/servicos?nomeUsuario=${encodeURIComponent(alvo.nomeUsuario)}`,
    servicosParaPropostaSchema,
  );

// Dia (1), semana (7) ou a grade de um mês (28 a 42).
export const agendaDaEquipe = (empresaId: string, de: string, dias: number, vinculoId: string | null): Promise<ResultadoApi<AgendaEquipe>> =>
  requisitarApi(`/empresas/${empresaId}/equipe/agenda?de=${de}&dias=${dias}${vinculoId ? `&vinculoId=${vinculoId}` : ""}`, agendaEquipeSchema);

/** Agenda UNIFICADA (Próximos/Histórico): atendimentos dos profissionais pela empresa + os diretos da agenda dela. */
export const listarAgendamentosUnificados = (empresaId: string, situacao: "proximos" | "anteriores", pagina: number, porPagina: number, ordem: "asc" | "desc"): Promise<ResultadoApi<ListaAgendamentosPaginada>> =>
  requisitarApi(`/empresas/${empresaId}/equipe/agendamentos?situacao=${situacao}&pagina=${pagina}&porPagina=${porPagina}&ordem=${ordem}`, listaAgendamentosPaginadaSchema);

/* ---------- Agendar na empresa ---------- */

export const buscarEquipePublica = (empresaIdentidadeId: string): Promise<ResultadoApi<EquipePublica>> => requisitarApi(`/publico/empresas/${empresaIdentidadeId}/equipe`, equipePublicaSchema);

// Quem pergunta decide as regras: o público (cliente, com a antecedência mínima) ou a recepção da empresa.
export type QuemAgenda = { quem: "cliente"; empresaIdentidadeId: string } | { quem: "empresa"; empresaId: string };

const baseDaOferta = (quem: QuemAgenda, ofertaId: string) =>
  quem.quem === "cliente" ? `/publico/empresas/${quem.empresaIdentidadeId}/equipe/ofertas/${ofertaId}` : `/empresas/${quem.empresaId}/equipe/ofertas/${ofertaId}`;

export const horariosDaOferta = (quem: QuemAgenda, ofertaId: string, data: string): Promise<ResultadoApi<DisponibilidadeServico>> =>
  requisitarApi(`${baseDaOferta(quem, ofertaId)}/horarios?data=${encodeURIComponent(data)}`, disponibilidadeServicoSchema);

export const diasDaOferta = (quem: QuemAgenda, ofertaId: string, mes: string): Promise<ResultadoApi<DiasDisponiveisServico>> =>
  requisitarApi(`${baseDaOferta(quem, ofertaId)}/dias?mes=${encodeURIComponent(mes)}`, diasDisponiveisServicoSchema);

export const agendarNaEmpresa = (entrada: AgendarNaEmpresaEntrada): Promise<ResultadoApi<Agendamento>> =>
  requisitarApi("/agendamentos/equipe", agendamentoSchema, { method: "POST", headers: cabecalhosIdentidadeAtuante(), body: JSON.stringify(entrada) });

export const agendarClienteNaEquipe = (empresaId: string, entrada: AgendarClienteNaEquipeEntrada): Promise<ResultadoApi<Agendamento>> =>
  requisitarApi(`/empresas/${empresaId}/equipe/agendamentos`, agendamentoSchema, json(entrada));

// Confere um @usuario digitado no convite (consulta pública, a mesma do Link do Jaa): é de uma PESSOA?
export function conferirPessoaPeloUsuario(nomeUsuario: string): Promise<ResultadoApi<IdentidadePublica>> {
  return requisitarApi(`/publico/identidades/${encodeURIComponent(nomeUsuario)}`, identidadePublicaSchema);
}

