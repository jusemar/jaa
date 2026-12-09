import type { EmpresaPublica, Pedido, PedidoCompraRapida, PedidoDaEmpresa } from "@jaa/contratos";
import type { CompraRapidaDoCliente } from "../casos-de-uso/compra-rapida.js";
import type { PedidoComItensRegistro, PedidoDaEmpresaRegistro } from "../repositorios/repositorio-pedidos.js";

// Campos escolhidos um a um: nada de conta, membros, permissões, empresaId interno — e nenhum dado de
// pagamento além da forma escolhida (o Jaa não processa pagamento).
// `paraEmpresa`: só quem administra vê os pagamentos a devolver (o cliente nunca).
export function serializarPedido(registro: PedidoComItensRegistro, empresa: EmpresaPublica, { paraEmpresa = false }: { paraEmpresa?: boolean } = {}): Pedido {
  const { pedido, itens, cliente, historico, destino } = registro;
  return {
    id: pedido.id,
    numero: pedido.numero,
    origem: pedido.origem,
    conversaId: pedido.conversaId,
    empresa,
    cliente,
    status: pedido.status,
    modalidade: pedido.modalidade,
    motivoCancelamento: pedido.motivoCancelamento,
    historico,
    pagamentoConfirmadoEm: pedido.pagamentoConfirmadoEm?.toISOString() ?? null,
    ...(registro.confirmacaoAutomatica ? { confirmacaoAutomatica: true as const } : {}),
    ...(registro.provedorPagamento ? { provedorPagamento: registro.provedorPagamento } : {}),
    ...(paraEmpresa && registro.pagamentosExcedentes.length > 0 ? { pagamentosExcedentes: registro.pagamentosExcedentes } : {}),
    formaPagamentoNaEntrega: pedido.formaPagamentoNaEntrega,
    trocoParaCentavos: pedido.trocoParaCentavos,
    totalCentavos: pedido.totalCentavos,
    subtotalCentavos: pedido.subtotalCentavos,
    freteOriginalCentavos: pedido.freteOriginalCentavos,
    descontoFreteCentavos: pedido.descontoFreteCentavos,
    freteFinalCentavos: pedido.freteFinalCentavos,
    zonaEntregaId: pedido.zonaEntregaId,
    zonaEntregaNome: pedido.zonaEntregaNome,
    itens,
    destino,
    criadoEm: pedido.criadoEm.toISOString(),
    atualizadoEm: pedido.atualizadoEm.toISOString(),
  };
}

// Linha da lista operacional da empresa: nunca a conta que operou nem o empresaId interno.
export function serializarPedidoDaEmpresa(registro: PedidoDaEmpresaRegistro): PedidoDaEmpresa {
  return {
    id: registro.id,
    numero: registro.numero,
    status: registro.status,
    modalidade: registro.modalidade,
    cliente: registro.cliente,
    conversaId: registro.conversaId,
    quantidadeItens: registro.quantidadeItens,
    subtotalCentavos: registro.subtotalCentavos,
    freteFinalCentavos: registro.freteFinalCentavos,
    zonaEntregaNome: registro.zonaEntregaNome,
    totalCentavos: registro.totalCentavos,
    formaPagamentoNaEntrega: registro.formaPagamentoNaEntrega,
    trocoParaCentavos: registro.trocoParaCentavos,
    origem: registro.origem,
    pagamentoConfirmadoEm: registro.pagamentoConfirmadoEm?.toISOString() ?? null,
    // Pedido do antigo modo demonstração: nunca é venda real.
    ...(registro.simulado ? { simulado: true as const } : {}),
    ...(registro.confirmacaoAutomatica ? { confirmacaoAutomatica: true as const } : {}),
    ...(registro.provedorPagamento ? { provedorPagamento: registro.provedorPagamento } : {}),
    ...(registro.pagamentosExcedentes.length > 0 ? { pagamentosExcedentes: registro.pagamentosExcedentes } : {}),
    criadoEm: registro.criadoEm.toISOString(),
  };
}

// Pedido da Compra Rápida na visão do CLIENTE: número, situação, valores e itens. Nunca quem confirmou.
export function serializarCompraRapida({ registro, empresa, cobrancaPix }: CompraRapidaDoCliente): PedidoCompraRapida {
  const { pedido, itens } = registro;
  return {
    id: pedido.id,
    numero: pedido.numero,
    status: pedido.status,
    pagamentoConfirmadoEm: pedido.pagamentoConfirmadoEm?.toISOString() ?? null,
    motivoCancelamento: pedido.motivoCancelamento,
    totalCentavos: pedido.totalCentavos,
    itens: itens.map((item) => ({
      nomeProduto: item.nomeProduto,
      quantidade: item.quantidade,
      precoUnitarioCentavos: item.precoUnitarioCentavos,
      subtotalCentavos: item.subtotalCentavos,
    })),
    empresa: { identidadeId: empresa.identidadeId, nome: empresa.nome, nomeUsuario: empresa.nomeUsuario },
    cobrancaPix,
    criadoEm: pedido.criadoEm.toISOString(),
    ...(pedido.simulado ? { simulado: true as const } : {}),
  };
}
