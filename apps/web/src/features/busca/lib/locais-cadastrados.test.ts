import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { locaisSalvosParaPesquisa } from "@/features/busca-profissionais/lib/apresentacao-busca";
import { comoLocalCadastrado, localEfetivo, paraLocalCadastrado, semOEndereco } from "./locais-cadastrados";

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

describe("local da busca e endereço principal", () => {
  const endereco = (id: string, principal: boolean, latitude: number | null = -19.9) => ({
    id, apelido: id, cep: "30130010", logradouro: "Rua A", numero: "1", complemento: null, bairro: "Centro", cidade: "BH", uf: "MG" as const,
    pontoReferencia: null, latitude, longitude: latitude === null ? null : -43.9, localizacaoConfirmadaEm: latitude === null ? null : "2026-11-19T00:00:00.000Z",
    principal, criadoEm: "2026-11-19T00:00:00.000Z", atualizadoEm: "2026-11-19T00:00:00.000Z",
  });
  const base = { cep: "30130010", logradouro: "Rua Base", numero: "9", complemento: null, bairro: "Centro", cidade: "BH", uf: "MG" as const, codigoIbge: null, pontoReferencia: null, coordenadas: { latitude: -20, longitude: -44 }, localizacaoConfirmadaEm: "2026-11-19T00:00:00.000Z" };

  it("o principal confirmado vem antes da base e dos outros; sem principal, nada muda", () => {
    const comPrincipal = locaisSalvosParaPesquisa([endereco("a", false), endereco("b", true)], base as never);
    assert.deepEqual(comPrincipal.map((local) => local.chave), ["endereco-b", "base-profissional", "endereco-a"]);
    const semPrincipal = locaisSalvosParaPesquisa([endereco("a", false)], base as never);
    assert.deepEqual(semPrincipal.map((local) => local.chave), ["base-profissional", "endereco-a"]);
    const principalSemPonto = locaisSalvosParaPesquisa([endereco("a", false), endereco("b", true, null)], null);
    assert.deepEqual(principalSemPonto.map((local) => local.chave), ["endereco-a"], "principal sem ponto não vira sugestão");
  });

  it("escolha explícita vence; endereço salvo usa o ponto ATUAL; excluído perde a validade", () => {
    const casa = { descricao: "Casa", latitude: -19.9, longitude: -43.9, enderecoId: "casa" };
    const trabalho = { descricao: "Trabalho", latitude: -19.8, longitude: -43.8, enderecoId: "trab" };
    assert.equal(localEfetivo(null, [casa, trabalho]), casa, "sem escolha: a primeira sugestão");
    assert.equal(localEfetivo({ local: null }, [casa]), null, "Buscar sem local é respeitado");
    const cidade = { descricao: "Contagem/MG", latitude: -19.93, longitude: -44.05, enderecoId: null };
    assert.equal(localEfetivo({ local: cidade }, [casa]), cidade);

    const antigo = { ...trabalho, latitude: -19.0 };
    assert.equal(localEfetivo({ local: antigo }, [casa, trabalho])?.latitude, -19.8, "ponto corrigido no Perfil");
    assert.equal(localEfetivo({ local: antigo }, null), antigo, "antes da lista carregar, usa o guardado");
    assert.equal(localEfetivo({ local: antigo }, [casa]), casa, "excluído: volta a sugestão");
    assert.deepEqual(comoLocalCadastrado({ descricao: "GPS", latitude: 1, longitude: 2 }), { descricao: "GPS", latitude: 1, longitude: 2, enderecoId: null });
  });

  it("a escolha guardada é por identidade e leva o id do endereço", () => {
    const AREA = readFileSync(new URL("../components/area-busca.tsx", import.meta.url), "utf8");
    const ARMAZENAMENTO = readFileSync(new URL("./local-da-busca.ts", import.meta.url), "utf8");
    assert.ok(AREA.includes("escolha.dono === identidadeId"), "troca de identidade não herda a escolha");
    assert.ok(AREA.includes("localEfetivo(escolhido, cadastrados)"));
    // Chave por identidade e formato (com o enderecoId) vêm de @jaa/contratos, os mesmos do app.
    assert.ok(ARMAZENAMENTO.includes("chaveEscolhaDeLocal(identidadeId)"));
    assert.ok(ARMAZENAMENTO.includes("gravarEscolhaDeLocal(local)"));
  });
});
