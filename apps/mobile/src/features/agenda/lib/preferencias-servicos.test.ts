import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PREFERENCIAS_SERVICOS_PADRAO,
  algumRecolhido,
  alternarGrupo,
  chavePreferenciasServicos,
  definirTodos,
  gravarPreferenciasServicos,
  grupoAberto,
  lerPreferenciasServicos,
} from "./preferencias-servicos.ts";

/* Preferências de tela de Serviços (o MESMO arquivo na Web e no app). */

describe("preferências dos grupos de serviços", () => {
  it("chave por conta (identidade pessoal) E identidade atuante: empresas e contas diferentes não se misturam", () => {
    const a = chavePreferenciasServicos("pessoa-1", "empresa-a");
    assert.notEqual(a, chavePreferenciasServicos("pessoa-1", "empresa-b"));
    assert.notEqual(a, chavePreferenciasServicos("pessoa-2", "empresa-a"));
    assert.match(a, /^[A-Za-z0-9._-]+$/, "formato aceito pelo SecureStore do app");
  });

  it("ler é tolerante: vazio, texto inválido ou formato estranho viram o padrão (tudo aberto)", () => {
    for (const texto of [null, "", "{", "[]", "42", '{"recolhidos":"x"}']) assert.deepEqual(lerPreferenciasServicos(texto), PREFERENCIAS_SERVICOS_PADRAO, String(texto));
    assert.deepEqual(lerPreferenciasServicos('{"recolhidos":["g1",3,"g2"],"horariosRecolhidos":true}'), { recolhidos: ["g1", "g2"], horariosRecolhidos: true });
  });

  it("alternar, recolher e expandir todos; gravar descarta grupos que não existem mais", () => {
    let p = alternarGrupo(PREFERENCIAS_SERVICOS_PADRAO, "g1");
    assert.deepEqual(p.recolhidos, ["g1"]);
    p = alternarGrupo(p, "g1");
    assert.deepEqual(p.recolhidos, []);
    p = definirTodos(p, ["g1", "g2"], true);
    assert.deepEqual(p.recolhidos, ["g1", "g2"]);
    assert.deepEqual(definirTodos(p, ["g1", "g2"], false).recolhidos, []);
    assert.deepEqual(JSON.parse(gravarPreferenciasServicos({ recolhidos: ["g1", "removido", "g1"], horariosRecolhidos: true }, ["g1", "g2"])), { recolhidos: ["g1"], horariosRecolhidos: true });
  });

  it("pesquisa: tudo abre sem tocar na preferência; o que se recolhe ali é passageiro", () => {
    const preferencia = { recolhidos: ["g1"], horariosRecolhidos: false };
    assert.equal(grupoAberto("g1", preferencia, false, []), false);
    assert.equal(grupoAberto("g1", preferencia, true, []), true, "com resultado, abre na pesquisa");
    assert.equal(grupoAberto("g2", preferencia, true, ["g2"]), false);
    assert.equal(grupoAberto("g2", preferencia, false, ["g2"]), true, "limpou a pesquisa: vale a preferência");
    assert.equal(algumRecolhido(["g1", "g2"], (id) => grupoAberto(id, preferencia, false, [])), true);
    assert.equal(algumRecolhido(["g1", "g2"], (id) => grupoAberto(id, preferencia, true, [])), false);
  });
});
