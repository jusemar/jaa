import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// O formulário mora no fluxo de criação (segmento → tipo → dados).
const tela = readFileSync(new URL("./fluxo-criar-empresa.tsx", import.meta.url), "utf8");

describe("criar empresa (Web)", () => {
  it("@usuario e endereço da loja começam vazios: o nome não preenche nenhum dos dois", () => {
    assert.ok(tela.includes('const [nomeUsuario, setNomeUsuario] = useState("")') && tela.includes('const [slug, setSlug] = useState("")'));
    assert.ok(!/sugerirSlug|slugEditado/.test(tela), "nenhuma sugestão derivada do nome");
    // Digitar o nome mexe só no nome.
    assert.ok(tela.includes("onChange={(evento) => setNome(evento.target.value)}"));
    assert.ok(!/defaultValue=/.test(tela));
  });

  it("placeholders só descrevem o campo, sem exemplo concreto", () => {
    assert.ok(tela.includes('placeholder="Usuário da empresa"') && tela.includes('placeholder="Endereço da loja"'));
    assert.ok(!/pizzaria/i.test(tela.replace(/\/\/.*$/gm, "")));
  });
});
