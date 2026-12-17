function lerCentavos(valor: string) {
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(valor)) return NaN;
  const [inteiro, decimal = ""] = valor.split(/[,.]/);
  return Number(inteiro) * 100 + Number(decimal.padEnd(2, "0"));
}

export function calcularEconomia(
  pedidos: string,
  ticket: string,
  comissao: string,
  mensalidade: string,
) {
  const quantidade = /^\d+$/.test(pedidos) ? Number(pedidos) : NaN;
  const ticketCentavos = lerCentavos(ticket);
  const pontosBase = lerCentavos(comissao);
  const custoMensal = mensalidade === "" ? 0 : lerCentavos(mensalidade);

  if (
    ![quantidade, ticketCentavos, pontosBase, custoMensal].every(Number.isSafeInteger) ||
    pontosBase > 10_000
  ) {
    return null;
  }

  const faturamento = quantidade * ticketCentavos;
  if (!Number.isSafeInteger(faturamento)) return null;

  const custoComissao = Number(
    (BigInt(faturamento) * BigInt(pontosBase) + BigInt(5_000)) / BigInt(10_000),
  );
  const economiaMensal = custoComissao + custoMensal;
  const economiaAnual = economiaMensal * 12;
  if (!Number.isSafeInteger(economiaAnual)) return null;

  return { faturamento, custoComissao, custoMensal, economiaMensal, economiaAnual };
}
