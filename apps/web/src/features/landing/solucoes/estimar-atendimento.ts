type Operacao = {
  clientes: number;
  compra: number;
  entrega: number;
  conferencia: number;
  simultaneos: number;
};

/**
 * Todos os clientes chegam no início, com os produtos prontos e um atendente.
 * No balcão, a mesma pessoa registra, cobra e entrega cada pedido.
 * No celular, até `simultaneos` clientes iniciam juntos. Cada grupo libera
 * seus lugares ao terminar de comprar. A pessoa no balcão só começa outro
 * pedido após acabar a conferência e a entrega do anterior.
 */
export function estimarAtendimento({
  clientes,
  compra,
  entrega,
  conferencia,
  simultaneos,
}: Operacao) {
  const convencional = clientes * (compra + entrega);
  let compraRapida = 0;
  for (let cliente = 1; cliente <= clientes; cliente++) {
    const pagamentoRealizado = Math.ceil(cliente / simultaneos) * compra;
    compraRapida =
      Math.max(compraRapida, pagamentoRealizado) + conferencia + entrega;
  }
  const segundosGanhos = convencional - compraRapida;
  const reducaoPercentual =
    convencional === 0 ? 0 : (segundosGanhos / convencional) * 100;
  return { convencional, compraRapida, segundosGanhos, reducaoPercentual };
}
