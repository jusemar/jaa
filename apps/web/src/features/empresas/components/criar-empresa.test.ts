import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// O formulário mora no fluxo de criação (segmento → tipo → dados).
const tela = readFileSync(new URL("./fluxo-criar-empresa.tsx", import.meta.url), "utf8");

describe("criar empresa (Web)", () => {
  it("@usuario começa vazio: o nome não o preenche; não há mais campo de 'endereço da loja'", () => {
    assert.ok(tela.includes('const [nomeUsuario, setNomeUsuario] = useState("")'));
    const semComentarios = tela.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.ok(!semComentarios.includes("slugEmpresa") && !semComentarios.includes("/loja/"), "a rota /loja não existe: o campo saiu");
    assert.ok(!/sugerirSlug|slugEditado/.test(tela), "nenhuma sugestão derivada do nome");
    // Digitar o nome mexe só no nome.
    assert.ok(tela.includes("onChange={(evento) => setNome(evento.target.value)}"));
    assert.ok(!/defaultValue=/.test(tela));
  });

  it("o link público é o Link do Jaa (@usuario), explicado como endereço digital, com disponibilidade ao vivo", () => {
    assert.ok(tela.includes("Link da empresa no Jaaa"));
    assert.ok(tela.includes("É o endereço digital da empresa, não o endereço físico."));
    assert.ok(tela.includes("useDisponibilidadeNomeUsuario(nomeUsuario)"));
    assert.ok(tela.includes('disabled={enviando || disponibilidade.situacao === "em-uso" || disponibilidade.situacao === "invalido"}'), "não envia @usuario sabidamente em uso");
    assert.ok(!/pizzaria/i.test(tela.replace(/\/\/.*$/gm, "")));
  });
});
