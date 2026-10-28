import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { agruparPorDia, paginaValida, textoIntervalo } from "./apresentacao-agenda.ts";

/* Fase 2.1 no app: a lista da Agenda (ordem decrescente e paginação no servidor) e o visual da Agenda. */
const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");
const lista = ler("../components/lista-agenda.tsx");
const tela = ler("../components/tela-agenda.tsx");
const visual = ler("../components/visual-agenda.tsx");

describe("lista da Agenda no app", () => {
  it("ordem e página vêm do servidor (desc), sem reordenar nem fatiar na tela", () => {
    assert.ok(lista.includes('listarAgendamentosPaginados("profissional", situacao, pagina, porPagina, "desc")'));
    assert.ok(!/\.reverse\(\)|\.slice\(0/.test(lista));
    assert.ok(ler("../../agendamentos/lib/api-agendamentos.ts").includes("&porPagina=${porPagina}&ordem=${ordem}"));
  });

  it("grupos por dia na ordem recebida; página válida; intervalo 21–25 de 25", () => {
    assert.deepEqual(agruparPorDia([{ data: "2026-10-23" }, { data: "2026-10-22" }, { data: "2026-10-22" }]).map((grupo) => [grupo.data, grupo.itens.length]), [
      ["2026-10-23", 1],
      ["2026-10-22", 2],
    ]);
    assert.equal(paginaValida(4, 2), 1);
    assert.equal(textoIntervalo(2, 10, 5, 25), "Mostrando 21–25 de 25");
  });

  it("itens por página 10/20/50 (padrão 10) como três opções de toque; mudar volta à página 1", () => {
    assert.ok(visual.includes("export const OPCOES_ITENS_POR_PAGINA = [10, 20, 50] as const;") && visual.includes('accessibilityLabel="Itens por página"'));
    assert.ok(lista.includes("useState<number>(POR_PAGINA_PADRAO_AGENDAMENTOS)"));
    assert.match(lista, /setPorPagina\(novo\);\s*setPagina\(0\);/);
    assert.ok(visual.includes("Página {pagina + 1} de {totalPaginas}"), "anterior · Página X de Y · próxima");
  });

  it("Dia, Próximos, Mês e Histórico; Próximos e Histórico são as listas paginadas", () => {
    for (const trecho of ['["dia", "Dia"]', '["proximos", "Próximos"]', '["mes", "Mês"]', '["anteriores", "Histórico"]', '<ListaAgenda key="proximos" situacao="proximos" />', '<ListaAgenda key="anteriores" situacao="anteriores" />']) assert.ok(tela.includes(trecho), trecho);
    assert.ok(!tela.includes("<AreaAgendamentos"), "a lista do cliente (Perfil) continua a dela; a Agenda tem a sua");
  });

  it("o visual é da Agenda: só tokens do tema, sem cor solta", () => {
    assert.ok(!/["']#[0-9a-fA-F]{3,8}["']/.test(visual));
  });
});
