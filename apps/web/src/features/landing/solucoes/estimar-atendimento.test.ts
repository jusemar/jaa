import { deepStrictEqual, strictEqual } from "node:assert";
import { test } from "node:test";
import { estimarAtendimento } from "./estimar-atendimento";

test("sobrepõe compras e atendimento sem entregar dois pedidos simultaneamente", () => {
  const { convencional, compraRapida } = estimarAtendimento({
    clientes: 5,
    compra: 30,
    entrega: 10,
    conferencia: 5,
    simultaneos: 2,
  });
  strictEqual(convencional, 200);
  // Pagamentos chegam em 30, 30, 60, 60 e 90 s. Entregas terminam em 45, 60, 75, 90 e 105 s.
  strictEqual(compraRapida, 105);
});

test("uma pessoa ou conferência demorada podem deixar a Compra Rápida mais lenta", () => {
  const fila = { clientes: 1, compra: 20, entrega: 5, simultaneos: 10 };
  strictEqual(
    estimarAtendimento({ ...fila, conferencia: 0 }).segundosGanhos,
    0,
  );
  deepStrictEqual(estimarAtendimento({ ...fila, conferencia: 10 }), {
    convencional: 25,
    compraRapida: 35,
    segundosGanhos: -10,
    reducaoPercentual: -40,
  });
});

test("espera novas compras quando a conferência e a entrega terminam mais cedo", () => {
  const { compraRapida } = estimarAtendimento({
    clientes: 3,
    compra: 50,
    entrega: 5,
    conferencia: 0,
    simultaneos: 1,
  });
  strictEqual(compraRapida, 155);
});
