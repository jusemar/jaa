import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const fonte = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");

describe("campo de busca da lista de conversas", () => {
  const campo = fonte("./pesquisa-jaa.tsx");

  it("o placeholder é só “Pesquisar”", () => {
    assert.ok(campo.includes('placeholder="Pesquisar"'));
    assert.ok(!campo.includes("Pesquisar no Jaaa"));
  });

  it("focado, não ganha anel nem contorno verde (o cursor indica o foco, como no compositor)", () => {
    assert.ok(!/focus-within:ring|focus:ring|focus-visible:ring/.test(campo));
    assert.ok(/className="campo-sem-contorno [^"]*outline-none/.test(campo));
    assert.ok(/\.campo-sem-contorno:focus-visible\s*\{\s*outline:\s*none;/.test(fonte("../../../app/globals.css")));
  });
});
