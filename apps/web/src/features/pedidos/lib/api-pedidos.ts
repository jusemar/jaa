import {
  listaPedidosEmpresaSchema,
  pedidoSchema,
  type CriarPedidoEntrada,
  type FiltroPedidosEmpresa,
  type PeriodoPedidos,
  type ListaPedidosEmpresa,
  type Pedido,
  type StatusPedido,
} from "@jaa/contratos";
import { requisitarApi, type ResultadoApi } from "@/lib/api";
import { cabecalhosIdentidadeAtuante } from "@/lib/identidade-atuante";

// O cliente envia produto e quantidade; preço, subtotais e total são do servidor.
export function criarPedido(entrada: CriarPedidoEntrada): Promise<ResultadoApi<Pedido>> {
  return requisitarApi("/pedidos", pedidoSchema, { method: "POST", headers: cabecalhosIdentidadeAtuante(), body: JSON.stringify(entrada) });
}

export function obterPedido(pedidoId: string): Promise<ResultadoApi<Pedido>> {
  return requisitarApi(`/pedidos/${encodeURIComponent(pedidoId)}`, pedidoSchema, { headers: cabecalhosIdentidadeAtuante() });
}

/*
 * Operação da EMPRESA. A tela nunca escolhe um status livremente: manda a intenção (avançar/cancelar)
 * e o status que estava exibindo — o servidor valida a transição e o estado atual no banco.
 */

const caminhoEmpresa = (empresaId: string, sufixo = "") => `/empresas/${encodeURIComponent(empresaId)}/pedidos${sufixo}`;

export function listarPedidosDaEmpresa(
  empresaId: string,
  opcoes: { filtro: FiltroPedidosEmpresa; antesDe?: string | undefined; limite?: number; periodo?: PeriodoPedidos | undefined; dataInicial?: string | undefined; dataFinal?: string | undefined },
): Promise<ResultadoApi<ListaPedidosEmpresa>> {
  const consulta = new URLSearchParams({
    filtro: opcoes.filtro,
    ...(opcoes.antesDe ? { antesDe: opcoes.antesDe } : {}),
    ...(opcoes.limite ? { limite: String(opcoes.limite) } : {}),
    // Período pela criação do pedido; ausente = todo o período. Quem calcula os limites é o servidor.
    ...(opcoes.periodo && opcoes.periodo !== "todos" ? { periodo: opcoes.periodo } : {}),
    ...(opcoes.periodo === "personalizado" && opcoes.dataInicial && opcoes.dataFinal ? { dataInicial: opcoes.dataInicial, dataFinal: opcoes.dataFinal } : {}),
    // A Web conhece a Compra Rápida (origem e Pix): pede os pedidos dela junto com os da conversa.
    compraRapida: "sim",
  });
  return requisitarApi(`${caminhoEmpresa(empresaId)}?${consulta.toString()}`, listaPedidosEmpresaSchema, {});
}

export function obterPedidoDaEmpresa(empresaId: string, pedidoId: string): Promise<ResultadoApi<Pedido>> {
  return requisitarApi(caminhoEmpresa(empresaId, `/${encodeURIComponent(pedidoId)}`), pedidoSchema, {});
}

export function avancarStatusPedido(empresaId: string, pedidoId: string, statusAtual: StatusPedido): Promise<ResultadoApi<Pedido>> {
  return requisitarApi(caminhoEmpresa(empresaId, `/${encodeURIComponent(pedidoId)}/avancar`), pedidoSchema, { method: "POST", body: JSON.stringify({ statusAtual }) });
}

// Compra Rápida: a empresa confirma que o Pix chegou na conta dela (o Jaa não vê o extrato).
export function confirmarPagamentoPedido(empresaId: string, pedidoId: string): Promise<ResultadoApi<Pedido>> {
  return requisitarApi(caminhoEmpresa(empresaId, `/${encodeURIComponent(pedidoId)}/confirmar-pagamento`), pedidoSchema, { method: "POST" });
}

// Compra Rápida no balcão: confirma o Pix (conferido pelo operador no banco) e conclui numa operação.
export function confirmarPagamentoEConcluirPedido(empresaId: string, pedidoId: string): Promise<ResultadoApi<Pedido>> {
  return requisitarApi(caminhoEmpresa(empresaId, `/${encodeURIComponent(pedidoId)}/confirmar-pagamento-e-concluir`), pedidoSchema, { method: "POST" });
}

export function cancelarPedido(empresaId: string, pedidoId: string, statusAtual: StatusPedido, motivo: string): Promise<ResultadoApi<Pedido>> {
  return requisitarApi(caminhoEmpresa(empresaId, `/${encodeURIComponent(pedidoId)}/cancelar`), pedidoSchema, { method: "POST", body: JSON.stringify({ statusAtual, motivo }) });
}
