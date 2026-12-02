import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { protegerSaida, sairComProtecao } from "./saida-protegida.ts";

describe("saída protegida", () => {
  it("sem guarda sai na hora; com guarda, só sai se o guarda continuar; tirar o guarda libera", () => {
    const saidas: string[] = [];
    sairComProtecao(() => saidas.push("livre"));
    let pendente: (() => void) | null = null;
    const tirar = protegerSaida((continuar) => {
      pendente = continuar;
    });
    sairComProtecao(() => saidas.push("protegida"));
    assert.deepEqual(saidas, ["livre"]);
    (pendente as (() => void) | null)?.();
    assert.deepEqual(saidas, ["livre", "protegida"]);
    tirar();
    sairComProtecao(() => saidas.push("depois"));
    assert.deepEqual(saidas, ["livre", "protegida", "depois"]);
  });

  it("tirar um guarda antigo não derruba o novo", () => {
    const tirarVelho = protegerSaida(() => undefined);
    const tirarNovo = protegerSaida(() => undefined);
    tirarVelho();
    let saiu = false;
    sairComProtecao(() => (saiu = true));
    assert.equal(saiu, false);
    tirarNovo();
  });
});
