import { deepStrictEqual, strictEqual } from "node:assert";
import { test } from "node:test";
import { calcularEconomia } from "./calcular-economia";

test("estima faturamento, custos e economia do exemplo comercial", () => {
  deepStrictEqual(calcularEconomia("500", "25", "15", "100"), {
    faturamento: 1_250_000,
    custoComissao: 187_500,
    custoMensal: 10_000,
    economiaMensal: 197_500,
    economiaAnual: 2_370_000,
  });
});

test("aceita comissão ou mensalidade separadamente e arredonda em centavos", () => {
  strictEqual(calcularEconomia("1", "10,05", "10", "")?.economiaMensal, 101);
  strictEqual(calcularEconomia("500", "25", "0", "100.50")?.economiaMensal, 10_050);
  strictEqual(calcularEconomia("0", "25", "15", "0")?.economiaAnual, 0);
});

test("não estima custos com entradas inválidas ou fora do intervalo", () => {
  strictEqual(calcularEconomia("1,5", "25", "15", ""), null);
  strictEqual(calcularEconomia("500", "25", "100,01", ""), null);
  strictEqual(calcularEconomia("500", "25", "15", "-100"), null);
  strictEqual(calcularEconomia("999999999999", "999999999999", "15", ""), null);
});
