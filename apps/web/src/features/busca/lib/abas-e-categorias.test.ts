import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/*
 * Tela da busca: números nas abas, categoria vazia escondida em "Todos" e sugestões de atividade à parte.
 * As regras em si (somar, esconder, separar) estão testadas em @jaa/contratos; aqui, que a tela as usa.
 */
const AREA = readFileSync(new URL("../components/area-busca.tsx", import.meta.url), "utf8");
const GANCHO = readFileSync(new URL("../hooks/use-busca-unificada.ts", import.meta.url), "utf8");

describe("busca Web: abas e categorias", () => {
  it("as abas mostram os totais reais da API", () => {
    assert.ok(AREA.includes("rotuloDoFiltro(opcao, totais[opcao])"));
    assert.ok(GANCHO.includes("totaisDosFiltros(resumoAtual, blocoDaAba)"));
    assert.ok(GANCHO.includes('tipo: "todos", local'), "o resumo é do mesmo termo e local");
    assert.ok(GANCHO.includes("resumo.chave === chaveDoResumo"), "resumo de outro termo/local não aparece");
  });

  it("Todos não mostra categoria vazia; sugestões de atividade têm seção própria", () => {
    assert.ok(AREA.includes("comResultadoReal(blocos)"));
    assert.ok(!AREA.includes('bloco.tipo === "profissionais" && bloco.intencoes.length > 0'), "intenção não faz bloco vazio aparecer");
    assert.ok(AREA.includes("data-sugestoes-atividade"));
    assert.ok(AREA.includes("{TITULO_SUGESTOES_ATIVIDADE}"));
  });

  it("aba vazia escolhida diretamente mostra o estado vazio dela", () => {
    assert.ok(AREA.includes("textoBuscaSemResultados(termo.trim(), tipo)"));
  });
});
