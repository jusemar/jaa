import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SEGURAR_PARA_ABRIR_MS, ehAtalhoTelaCheia, progressoDoToque } from "./terminal";

const tecla = (parcial: Partial<Parameters<typeof ehAtalhoTelaCheia>[0]>) => ({ key: "f", ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...parcial });

describe("controle do terminal", () => {
  it("Ctrl + Alt + F alterna a tela cheia (maiúscula ou minúscula)", () => {
    assert.equal(ehAtalhoTelaCheia(tecla({ ctrlKey: true, altKey: true })), true);
    assert.equal(ehAtalhoTelaCheia(tecla({ key: "F", ctrlKey: true, altKey: true })), true);
  });

  it("outras combinações não disparam (nem a tecla segurada repetindo)", () => {
    assert.equal(ehAtalhoTelaCheia(tecla({})), false);
    assert.equal(ehAtalhoTelaCheia(tecla({ ctrlKey: true })), false);
    assert.equal(ehAtalhoTelaCheia(tecla({ altKey: true })), false);
    assert.equal(ehAtalhoTelaCheia(tecla({ ctrlKey: true, altKey: true, shiftKey: true })), false);
    assert.equal(ehAtalhoTelaCheia(tecla({ ctrlKey: true, altKey: true, metaKey: true })), false);
    assert.equal(ehAtalhoTelaCheia(tecla({ key: "g", ctrlKey: true, altKey: true })), false);
    assert.equal(ehAtalhoTelaCheia(tecla({ ctrlKey: true, altKey: true, repeat: true })), false);
  });

  it("o controle só abre depois de segurar o tempo todo (toque curto não abre)", () => {
    assert.equal(progressoDoToque(0), 0);
    assert.equal(progressoDoToque(-50), 0);
    assert.equal(progressoDoToque(Number.NaN), 0);
    assert.ok(progressoDoToque(300) < 1);
    assert.ok(progressoDoToque(SEGURAR_PARA_ABRIR_MS - 1) < 1);
    assert.equal(progressoDoToque(SEGURAR_PARA_ABRIR_MS), 1);
    assert.equal(progressoDoToque(SEGURAR_PARA_ABRIR_MS * 3), 1);
  });
});
