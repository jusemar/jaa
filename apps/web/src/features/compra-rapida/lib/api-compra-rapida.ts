import {
  compraRapidaPublicaSchema,
  listaPedidosCompraRapidaSchema,
  pedidoCompraRapidaSchema,
  visitanteAtualSchema,
  type CompraRapidaPublica,
  type ContaAtual,
  type CriarCompraRapidaEntrada,
  type ListaPedidosCompraRapida,
  type PedidoCompraRapida,
} from "@jaa/contratos";
import { buscarContaAtual } from "@/features/autenticacao/lib/api-conta";
import { clienteAutenticacao } from "@/features/autenticacao/lib/cliente-autenticacao";
import { desconectarRealtime } from "@/lib/realtime/cliente-realtime";
import { requisitarApi, type ResultadoApi } from "@/lib/api";

/*
 * COMPRA RÁPIDA na Web. As chamadas do cliente NÃO mandam identidade atuante: quem compra é sempre a
 * pessoa (ou o visitante), mesmo que a conta esteja "agindo como" uma empresa em outra aba.
 */

export function obterCompraRapidaPublica(empresaIdentidadeId: string): Promise<ResultadoApi<CompraRapidaPublica>> {
  return requisitarApi(`/publico/empresas/${encodeURIComponent(empresaIdentidadeId)}/compra-rapida`, compraRapidaPublicaSchema);
}

export function criarPedidoCompraRapida(entrada: CriarCompraRapidaEntrada): Promise<ResultadoApi<PedidoCompraRapida>> {
  return requisitarApi("/pedidos/compra-rapida", pedidoCompraRapidaSchema, { method: "POST", body: JSON.stringify(entrada) });
}

export function obterPedidoCompraRapida(pedidoId: string): Promise<ResultadoApi<PedidoCompraRapida>> {
  return requisitarApi(`/pedidos/compra-rapida/${encodeURIComponent(pedidoId)}`, pedidoCompraRapidaSchema);
}

/** O cliente cancela o PRÓPRIO pedido aguardando pagamento (o servidor encerra a cobrança antes e confere tudo). */
export function cancelarPedidoCompraRapida(pedidoId: string): Promise<ResultadoApi<PedidoCompraRapida>> {
  return requisitarApi(`/pedidos/compra-rapida/${encodeURIComponent(pedidoId)}/cancelar`, pedidoCompraRapidaSchema, { method: "POST" });
}

export function listarMeusPedidosCompraRapida(empresaIdentidadeId: string): Promise<ResultadoApi<ListaPedidosCompraRapida>> {
  return requisitarApi(`/pedidos/compra-rapida?empresaIdentidadeId=${encodeURIComponent(empresaIdentidadeId)}`, listaPedidosCompraRapidaSchema);
}

/**
 * Sessão para COMPRAR: a que já existe (conta ou visitante) é usada; sem nenhuma (401), abre a de
 * visitante PARA ESTA EMPRESA — o servidor aplica o limite da rede do balcão, não o geral do link.
 * Só é chamada no toque em "Pagar": abrir a página não cria nada no servidor.
 */
let emAndamento: Promise<ResultadoApi<ContaAtual>> | null = null;

export function garantirSessaoParaComprar(empresaIdentidadeId: string): Promise<ResultadoApi<ContaAtual>> {
  emAndamento ??= (async () => {
    const conta = await buscarContaAtual();
    if (conta.ok || conta.status !== 401) return conta;
    const visitante = await requisitarApi("/visitantes", visitanteAtualSchema, { method: "POST", body: JSON.stringify({ compraRapidaEmpresaIdentidadeId: empresaIdentidadeId }) });
    return visitante.ok ? buscarContaAtual() : visitante;
  })().finally(() => {
    emAndamento = null;
  });
  return emAndamento;
}

/*
 * AUTOATENDIMENTO (tablet da loja): cada cliente compra numa sessão de VISITANTE só dele. Uma conta de
 * verdade conectada no tablet recusa a compra — senão o pedido iria para essa conta e o próximo cliente
 * veria os pedidos dela. Ao terminar (ou abandonar) o atendimento, a sessão do visitante é ENCERRADA: o
 * próximo cliente ganha outra e não alcança o pedido anterior. Encerrar a sessão não apaga a conta
 * temporária nem os pedidos dela (a API não deixa o cliente apagar visitante): a empresa vê e confirma.
 */
export async function garantirSessaoDeAutoatendimento(empresaIdentidadeId: string): Promise<ResultadoApi<ContaAtual>> {
  const conta = await buscarContaAtual();
  if (conta.ok && !conta.dados.visitante) {
    return {
      ok: false,
      status: 409,
      codigo: null,
      mensagem: "Este aparelho está conectado a uma conta do Jaaa. Para o autoatendimento, use o navegador sem conta conectada (ex.: janela anônima).",
    };
  }
  return garantirSessaoParaComprar(empresaIdentidadeId);
}

/** Fecha a sessão de VISITANTE deste aparelho (nunca a de uma conta) e o realtime dela. */
export async function encerrarSessaoDeAutoatendimento(): Promise<void> {
  desconectarRealtime();
  const conta = await buscarContaAtual();
  if (conta.ok && conta.dados.visitante) await clienteAutenticacao.signOut();
}
