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

export function listarMeusPedidosCompraRapida(empresaIdentidadeId: string): Promise<ResultadoApi<ListaPedidosCompraRapida>> {
  return requisitarApi(`/pedidos/compra-rapida?empresaIdentidadeId=${encodeURIComponent(empresaIdentidadeId)}`, listaPedidosCompraRapidaSchema);
}

/**
 * Sessão para COMPRAR: a que já existe (conta ou visitante) é usada; sem nenhuma (401), abre a de
 * visitante PARA ESTA EMPRESA — o servidor aplica o limite da rede do balcão, não o geral do link.
 * Só é chamada no toque em "Pagar com Pix": abrir a página não cria nada no servidor.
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
