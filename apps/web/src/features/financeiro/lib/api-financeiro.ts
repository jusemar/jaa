import {
  demonstrativoFinanceiroSchema,
  detalheAgendamentoSchema,
  financeiroDoAgendamentoSchema,
  lancamentoFinanceiroSchema,
  listaLancamentosSchema,
  pendenciasPagaveisSchema,
  listaPedidosCorrecaoSchema,
  pedidoCorrecaoSchema,
  type ConsultaDemonstrativo,
  type ConsultaLancamentos,
  type DemonstrativoFinanceiro,
  type DetalheAgendamento,
  type FinanceiroDoAgendamento,
  type LancamentoFinanceiro,
  type ListaLancamentos,
  type PendenciasPagaveis,
  type ListaPedidosCorrecao,
  type PedidoCorrecao,
  type RegistrarAcertoEntrada,
  type RegistrarAjusteDeRemuneracaoEntrada,
  type RegistrarAjusteEntrada,
  type RegistrarEstornoEntrada,
  type SolicitarCorrecaoEntrada,
} from "@jaa/contratos";
import { requisitarApi, type ResultadoApi } from "@/lib/api";
import { URL_API } from "@/lib/configuracao";
import { cabecalhosIdentidadeAtuante } from "@/lib/identidade-atuante";

/*
 * FINANCEIRO — cliente da API. O LADO escolhe a família de rotas, e o servidor confere quem pode ver cada coisa:
 * `/empresas/:empresaId/financeiro/...` (quem opera a empresa) ou `/financeiro/...` (o próprio profissional).
 */

export type LadoFinanceiroDaTela = { lado: "empresa"; empresaId: string } | { lado: "profissional" };

const base = (lado: LadoFinanceiroDaTela) => (lado.lado === "empresa" ? `/empresas/${lado.empresaId}/financeiro` : "/financeiro");

function consulta(valores: Record<string, unknown>): string {
  const partes = Object.entries(valores).filter(([, valor]) => valor !== undefined && valor !== "");
  return partes.length === 0 ? "" : `?${partes.map(([chave, valor]) => `${chave}=${encodeURIComponent(String(valor))}`).join("&")}`;
}

const postar = (corpo: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(corpo) });

export const buscarDemonstrativo = (lado: LadoFinanceiroDaTela, filtro: ConsultaDemonstrativo): Promise<ResultadoApi<DemonstrativoFinanceiro>> =>
  requisitarApi(`${base(lado)}/demonstrativo${consulta(filtro)}`, demonstrativoFinanceiroSchema);

export const buscarLancamentos = (lado: LadoFinanceiroDaTela, filtro: ConsultaLancamentos): Promise<ResultadoApi<ListaLancamentos>> =>
  requisitarApi(`${base(lado)}/lancamentos${consulta(filtro)}`, listaLancamentosSchema);

/** O que dá para pagar em cada vínculo (só atendimentos ainda não pagos; ajuste nunca vira cobrança). */
export const buscarPendencias = (lado: LadoFinanceiroDaTela): Promise<ResultadoApi<PendenciasPagaveis>> => requisitarApi(`${base(lado)}/pendencias`, pendenciasPagaveisSchema);

export const registrarAcerto = (lado: LadoFinanceiroDaTela, vinculoId: string, entrada: RegistrarAcertoEntrada): Promise<ResultadoApi<LancamentoFinanceiro>> =>
  requisitarApi(`${base(lado)}/vinculos/${vinculoId}/acertos`, lancamentoFinanceiroSchema, postar(entrada));

export const registrarAjuste = (lado: LadoFinanceiroDaTela, vinculoId: string, entrada: RegistrarAjusteEntrada): Promise<ResultadoApi<LancamentoFinanceiro>> =>
  requisitarApi(`${base(lado)}/vinculos/${vinculoId}/ajustes`, lancamentoFinanceiroSchema, postar(entrada));

/** Ajuste da conta com um profissional (só a empresa): pagamento ou devolução feito por fora, sem mexer no saldo. */
export const registrarAjusteDaConta = (lado: LadoFinanceiroDaTela, vinculoId: string, entrada: RegistrarAjusteDeRemuneracaoEntrada): Promise<ResultadoApi<LancamentoFinanceiro>> =>
  requisitarApi(`${base(lado)}/vinculos/${vinculoId}/ajuste-remuneracao`, lancamentoFinanceiroSchema, postar(entrada));

export const registrarEstorno = (lado: LadoFinanceiroDaTela, vinculoId: string, lancamentoId: string, entrada: RegistrarEstornoEntrada): Promise<ResultadoApi<LancamentoFinanceiro>> =>
  requisitarApi(`${base(lado)}/vinculos/${vinculoId}/lancamentos/${lancamentoId}/estorno`, lancamentoFinanceiroSchema, postar(entrada));

/** O PDF vem da mesma rota protegida da tela: o navegador baixa o arquivo com a sessão. */
export async function baixarDemonstrativo(lado: LadoFinanceiroDaTela, filtro: ConsultaDemonstrativo): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  try {
    const resposta = await fetch(`${URL_API}${base(lado)}/demonstrativo.pdf${consulta(filtro)}`, { credentials: "include" });
    if (!resposta.ok) return { ok: false, mensagem: "Não foi possível gerar o PDF." };
    const endereco = URL.createObjectURL(await resposta.blob());
    const link = document.createElement("a");
    link.href = endereco;
    link.download = `demonstrativo-${filtro.de ?? "periodo"}-a-${filtro.ate ?? "atual"}.pdf`;
    link.click();
    URL.revokeObjectURL(endereco);
    return { ok: true };
  } catch {
    return { ok: false, mensagem: "Sem conexão com o servidor." };
  }
}

/* A correção que favorece quem pede só vale com o aceite do outro lado. */
export const listarPedidosCorrecao = (lado: LadoFinanceiroDaTela): Promise<ResultadoApi<ListaPedidosCorrecao>> => requisitarApi(`${base(lado)}/pedidos-correcao`, listaPedidosCorrecaoSchema);

export const solicitarCorrecao = (lado: LadoFinanceiroDaTela, vinculoId: string, entrada: SolicitarCorrecaoEntrada): Promise<ResultadoApi<PedidoCorrecao>> =>
  requisitarApi(`${base(lado)}/vinculos/${vinculoId}/pedidos-correcao`, pedidoCorrecaoSchema, postar(entrada));

export const responderCorrecao = (lado: LadoFinanceiroDaTela, vinculoId: string, pedidoId: string, acao: "aceitar" | "recusar" | "retirar"): Promise<ResultadoApi<PedidoCorrecao>> =>
  requisitarApi(`${base(lado)}/vinculos/${vinculoId}/pedidos-correcao/${pedidoId}/${acao}`, pedidoCorrecaoSchema, { method: "POST" });

/* ---------- Um atendimento ---------- */

type Porta = "agenda" | "equipe";
const post = (corpo?: unknown): RequestInit => ({ method: "POST", headers: cabecalhosIdentidadeAtuante(), ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }) });

export const financeiroDoAgendamento = (porta: Porta, id: string): Promise<ResultadoApi<FinanceiroDoAgendamento>> =>
  requisitarApi(`/${porta}/agendamentos/${id}/financeiro`, financeiroDoAgendamentoSchema, { headers: cabecalhosIdentidadeAtuante() });

export const concederDesconto = (porta: Porta, id: string, entrada: { idCliente: string; valorCentavos?: number; percentualBp?: number; motivo?: string }): Promise<ResultadoApi<DetalheAgendamento>> =>
  requisitarApi(`/${porta}/agendamentos/${id}/desconto`, detalheAgendamentoSchema, post(entrada));

export const agirNoDesconto = (porta: Porta, id: string, descontoId: string, acao: "aceitar" | "recusar" | "retirar"): Promise<ResultadoApi<DetalheAgendamento>> =>
  requisitarApi(`/${porta}/agendamentos/${id}/desconto/${descontoId}/${acao}`, detalheAgendamentoSchema, post());
