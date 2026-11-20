import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const AREA = readFileSync(new URL("./components/area-busca.tsx", import.meta.url), "utf8");
const CAMPO = readFileSync(new URL("../contatos/components/pesquisa-jaa.tsx", import.meta.url), "utf8");
const MENSAGEIRO = readFileSync(new URL("../conversas/components/mensageiro-tecnico.tsx", import.meta.url), "utf8");
const HOOK = readFileSync(new URL("./hooks/use-busca-unificada.ts", import.meta.url), "utf8");

describe("busca na Web", () => {
  it("o campo fica na coluna, sem resultado nenhum; os resultados tomam a área central", () => {
    for (const proibido of ["requisitarApi", "buscarUnificado", "pesquisarNoJaa", "<ul"]) assert.equal(CAMPO.includes(proibido), false, proibido);
    // Com a busca ativa, só ela ocupa a área central (a conversa fica para depois de fechar).
    assert.ok(MENSAGEIRO.includes("const outroConteudo = buscaAtiva ? null : conversaAberta ? ("));
    assert.ok(MENSAGEIRO.includes("<AreaBusca"));
    assert.ok(MENSAGEIRO.includes("conteudoEmFoco={conversaAberta !== null || buscaAtiva}"), "no celular a busca é a tela");
  });

  it("a mensagem não fica marcada como lida com a busca cobrindo a conversa", () => {
    assert.ok(MENSAGEIRO.includes("documentoVisivel && !buscaAtiva"));
  });

  it("cada bloco mostra o TOTAL do servidor, e 'Ver todas' abre o tipo", () => {
    assert.ok(AREA.includes("rotuloDoBloco(bloco.tipo, bloco.total)"));
    assert.equal(AREA.includes("itens.length})"), false, "o número nunca é a quantidade na tela");
    assert.ok(AREA.includes("data-ver-todos={bloco.tipo}"));
  });

  it("enquanto digita usa o agendador compartilhado (espera, sem repetição, resposta antiga descartada)", () => {
    assert.ok(HOOK.includes("criarAgendadorDeBusca"));
    assert.ok(HOOK.includes("{ imediato: !digitando }"));
  });

  it("'Mostrar mais' fica no raio que o automático escolheu", () => {
    assert.ok(HOOK.includes("filtrosDaProximaPagina(blocoUnico, filtros)"));
  });

  it("nada de GPS sem a pessoa pedir; o último local é conveniência local", () => {
    assert.equal(AREA.includes("geolocation"), false);
    assert.ok(AREA.includes("guardarEscolhaDoLocal"));
  });

  it("enviar para vários continua sendo a busca de profissionais de sempre", () => {
    assert.ok(AREA.includes("<BuscaProfissionais"));
    assert.ok(AREA.includes("!visitante"), "é ação de conta");
  });
});
