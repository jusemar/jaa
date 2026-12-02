import {
  demonstrativoFinanceiroSchema,
  detalheAgendamentoSchema,
  financeiroDoAgendamentoSchema,
  lancamentoFinanceiroSchema,
  pendenciasPagaveisSchema,
  linkDemonstrativoSchema,
  listaLancamentosSchema,
  listaPedidosCorrecaoSchema,
  pedidoCorrecaoSchema,
  type ConsultaDemonstrativo,
  type ConsultaLancamentos,
  type DemonstrativoFinanceiro,
  type DetalheAgendamento,
  type FinanceiroDoAgendamento,
  type LancamentoFinanceiro,
  type PendenciasPagaveis,
  type LinkDemonstrativo,
  type ListaLancamentos,
  type ListaPedidosCorrecao,
  type PedidoCorrecao,
  type RegistrarAcertoEntrada,
  type RegistrarAjusteDeRemuneracaoEntrada,
  type RegistrarAjusteEntrada,
  type RegistrarEstornoEntrada,
  type SolicitarCorrecaoEntrada,
} from "@jaa/contratos";
import { requisitarApi, type RespostaApi } from "@/lib/api";
import { cabecalhosIdentidadeAtuante } from "@/lib/identidade-atuante";

/*
 * FINANCEIRO — cliente da API (as mesmas rotas da Web). O LADO escolhe a família de rotas, e o servidor confere quem
 * pode ver cada coisa. O PDF abre no navegador do aparelho por um link de 2 minutos: o binário atual não tem módulo
 * nativo para salvar arquivo, e isso funciona por update, sem APK novo.
 */

export type LadoFinanceiroDaTela = { lado: "empresa"; empresaId: string } | { lado: "profissional" };

const base = (lado: LadoFinanceiroDaTela) => (lado.lado === "empresa" ? `/empresas/${lado.empresaId}/financeiro` : "/financeiro");

function consulta(valores: Record<string, unknown>): string {
  const partes = Object.entries(valores).filter(([, valor]) => valor !== undefined && valor !== "");
  return partes.length === 0 ? "" : `?${partes.map(([chave, valor]) => `${chave}=${encodeURIComponent(String(valor))}`).join("&")}`;
}

const postar = (corpo: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(corpo) });

export const buscarDemonstrativo = (lado: LadoFinanceiroDaTela, filtro: ConsultaDemonstrativo): Promise<RespostaApi<DemonstrativoFinanceiro>> =>
  requisitarApi(`${base(lado)}/demonstrativo${consulta(filtro)}`, demonstrativoFinanceiroSchema);

export const buscarLancamentos = (lado: LadoFinanceiroDaTela, filtro: ConsultaLancamentos): Promise<RespostaApi<ListaLancamentos>> =>
  requisitarApi(`${base(lado)}/lancamentos${consulta(filtro)}`, listaLancamentosSchema);

/** O que dá para pagar em cada vínculo (só atendimentos ainda não pagos; ajuste nunca vira cobrança). */
export const buscarPendencias = (lado: LadoFinanceiroDaTela): Promise<RespostaApi<PendenciasPagaveis>> => requisitarApi(`${base(lado)}/pendencias`, pendenciasPagaveisSchema);

export const registrarAcerto = (lado: LadoFinanceiroDaTela, vinculoId: string, entrada: RegistrarAcertoEntrada): Promise<RespostaApi<LancamentoFinanceiro>> =>
  requisitarApi(`${base(lado)}/vinculos/${vinculoId}/acertos`, lancamentoFinanceiroSchema, postar(entrada));

export const registrarAjuste = (lado: LadoFinanceiroDaTela, vinculoId: string, entrada: RegistrarAjusteEntrada): Promise<RespostaApi<LancamentoFinanceiro>> =>
  requisitarApi(`${base(lado)}/vinculos/${vinculoId}/ajustes`, lancamentoFinanceiroSchema, postar(entrada));

/** Ajuste da conta com um profissional (só a empresa): pagamento ou devolução feito por fora, sem mexer no saldo. */
export const registrarAjusteDaConta = (lado: LadoFinanceiroDaTela, vinculoId: string, entrada: RegistrarAjusteDeRemuneracaoEntrada): Promise<RespostaApi<LancamentoFinanceiro>> =>
  requisitarApi(`${base(lado)}/vinculos/${vinculoId}/ajuste-remuneracao`, lancamentoFinanceiroSchema, postar(entrada));

export const registrarEstorno = (lado: LadoFinanceiroDaTela, vinculoId: string, lancamentoId: string, entrada: RegistrarEstornoEntrada): Promise<RespostaApi<LancamentoFinanceiro>> =>
  requisitarApi(`${base(lado)}/vinculos/${vinculoId}/lancamentos/${lancamentoId}/estorno`, lancamentoFinanceiroSchema, postar(entrada));

export const linkDoDemonstrativo = (lado: LadoFinanceiroDaTela, filtro: ConsultaDemonstrativo): Promise<RespostaApi<LinkDemonstrativo>> =>
  requisitarApi(`${base(lado)}/demonstrativo/link`, linkDemonstrativoSchema, postar(filtro));

/* A correção que favorece quem pede só vale com o aceite do outro lado. */
export const listarPedidosCorrecao = (lado: LadoFinanceiroDaTela): Promise<RespostaApi<ListaPedidosCorrecao>> => requisitarApi(`${base(lado)}/pedidos-correcao`, listaPedidosCorrecaoSchema);

export const solicitarCorrecao = (lado: LadoFinanceiroDaTela, vinculoId: string, entrada: SolicitarCorrecaoEntrada): Promise<RespostaApi<PedidoCorrecao>> =>
  requisitarApi(`${base(lado)}/vinculos/${vinculoId}/pedidos-correcao`, pedidoCorrecaoSchema, postar(entrada));

export const responderCorrecao = (lado: LadoFinanceiroDaTela, vinculoId: string, pedidoId: string, acao: "aceitar" | "recusar" | "retirar"): Promise<RespostaApi<PedidoCorrecao>> =>
  requisitarApi(`${base(lado)}/vinculos/${vinculoId}/pedidos-correcao/${pedidoId}/${acao}`, pedidoCorrecaoSchema, { method: "POST" });

/* ---------- Um atendimento ---------- */

type Porta = "agenda" | "equipe";
const post = (corpo?: unknown): RequestInit => ({ method: "POST", headers: cabecalhosIdentidadeAtuante(), ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }) });

export const financeiroDoAgendamento = (porta: Porta, id: string): Promise<RespostaApi<FinanceiroDoAgendamento>> =>
  requisitarApi(`/${porta}/agendamentos/${id}/financeiro`, financeiroDoAgendamentoSchema, { headers: cabecalhosIdentidadeAtuante() });

export const concederDesconto = (porta: Porta, id: string, entrada: { idCliente: string; valorCentavos?: number; percentualBp?: number; motivo?: string }): Promise<RespostaApi<DetalheAgendamento>> =>
  requisitarApi(`/${porta}/agendamentos/${id}/desconto`, detalheAgendamentoSchema, post(entrada));

export const agirNoDesconto = (porta: Porta, id: string, descontoId: string, acao: "aceitar" | "recusar" | "retirar"): Promise<RespostaApi<DetalheAgendamento>> =>
  requisitarApi(`/${porta}/agendamentos/${id}/desconto/${descontoId}/${acao}`, detalheAgendamentoSchema, post());
