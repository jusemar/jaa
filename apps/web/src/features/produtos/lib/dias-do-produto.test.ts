import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { diasParaSalvar, mesmosDias } from "./dias-do-produto.ts";

describe("dias à venda do produto", () => {
  it("os sete dias viram 'todos os dias' (null); os demais saem em ordem", () => {
    assert.equal(diasParaSalvar([7, 6, 5, 4, 3, 2, 1]), null);
    assert.deepEqual(diasParaSalvar([5, 1]), [1, 5]);
  });

  it("compara sem confundir 'todos os dias' com uma lista", () => {
    assert.equal(mesmosDias(null, null), true);
    assert.equal(mesmosDias([1], null), false);
    assert.equal(mesmosDias([1, 5], [1, 5]), true);
    assert.equal(mesmosDias([1, 5], [1, 6]), false);
  });
});
