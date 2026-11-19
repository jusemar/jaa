import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { paraLocalCadastrado, semOEndereco } from "./locais-cadastrados";

const JANELA = readFileSync(new URL("../components/local-da-busca.tsx", import.meta.url), "utf8");

const coordenadas = { latitude: -19.92, longitude: -43.94 };

describe("Seus locais: excluir endereço", () => {
  it("só endereço da agenda pessoal pode ser excluído; bases não", () => {
    assert.equal(paraLocalCadastrado({ chave: "endereco-abc", rotulo: "Casa", descricao: "Rua A, 1 – BH", coordenadas }).enderecoId, "abc");
    assert.equal(paraLocalCadastrado({ chave: "base-profissional", rotulo: "Base", descricao: "Rua B", coordenadas }).enderecoId, null);
    assert.equal(paraLocalCadastrado({ chave: "base-empresa", rotulo: "Base da loja", descricao: "Rua C", coordenadas }).enderecoId, null);
    assert.deepEqual(paraLocalCadastrado({ chave: "endereco-abc", rotulo: "Casa", descricao: "Rua A, 1 – BH", coordenadas }), {
      descricao: "Rua A, 1 – BH",
      latitude: -19.92,
      longitude: -43.94,
      enderecoId: "abc",
    });
  });

  it("depois da confirmação do servidor, some só aquele endereço", () => {
    const locais = [
      { descricao: "Base", ...coordenadas, enderecoId: null },
      { descricao: "Casa", ...coordenadas, enderecoId: "a" },
      { descricao: "Trabalho", ...coordenadas, enderecoId: "b" },
    ];
    assert.deepEqual(semOEndereco(locais, "a").map((local) => local.descricao), ["Base", "Trabalho"]);
    assert.deepEqual(semOEndereco(locais, "inexistente"), locais);
  });

  it("o X pede confirmação, usa o arquivamento do servidor e só mexe na lista depois do sucesso", () => {
    assert.ok(JANELA.includes("{local.enderecoId && ("), "X só em endereço");
    assert.ok(JANELA.includes("<DialogoConfirmacao"));
    assert.ok(JANELA.includes("await arquivarEndereco(enderecoId)"));
    const remover = JANELA.slice(JANELA.indexOf("const removerEndereco"));
    assert.ok(remover.indexOf("if (!resposta.ok)") < remover.indexOf("setLocais("), "erro não mexe na lista");
    assert.ok(JANELA.includes("erro={removendo.erro}"), "o erro aparece no diálogo");
  });
});
