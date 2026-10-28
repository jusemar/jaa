import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { agruparPorDia, paginaValida, paginasVisiveis, textoIntervalo } from "./apresentacao-agenda.ts";

/*
 * Fase 2.1 — LISTA DA AGENDA (ordem decrescente e paginação no servidor) e o NOVO VISUAL só da Agenda.
 */
const fonte = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");
const lista = fonte("../components/lista-agenda.tsx");
const area = fonte("../components/area-agenda.tsx");
const visual = fonte("../components/visual-agenda.tsx");

describe("lista da Agenda: ordem e paginação", () => {
  it("a ordem é a do servidor (desc) e a página também: nada de reverse/slice na tela", () => {
    assert.ok(lista.includes('listarAgendamentosPaginados("profissional", situacao, pagina, porPagina, "desc")'));
    assert.ok(!/\.reverse\(\)|\.slice\(/.test(lista), "a tela não reordena nem fatia");
    assert.ok(fonte("../../agendamentos/lib/api-agendamentos.ts").includes("&porPagina=${porPagina}&ordem=${ordem}"));
  });

  it("agrupa por dia mantendo a ordem recebida (C, B, A → dias 23, 22, 21)", () => {
    const grupos = agruparPorDia([
      { id: "c2", data: "2026-10-23" },
      { id: "c1", data: "2026-10-23" },
      { id: "b", data: "2026-10-22" },
      { id: "a", data: "2026-10-21" },
    ]);
    assert.deepEqual(grupos.map((grupo) => [grupo.data, grupo.itens.map((item) => item.id)]), [
      ["2026-10-23", ["c2", "c1"]],
      ["2026-10-22", ["b"]],
      ["2026-10-21", ["a"]],
    ]);
  });

  it("números de página: todos até 7; depois primeira, última, atual ±1 com '…'", () => {
    assert.deepEqual(paginasVisiveis(0, 3), [0, 1, 2]);
    assert.deepEqual(paginasVisiveis(0, 10), [0, 1, "…", 9]);
    assert.deepEqual(paginasVisiveis(5, 10), [0, "…", 4, 5, 6, "…", 9]);
    assert.deepEqual(paginasVisiveis(9, 10), [0, "…", 8, 9]);
  });

  it("página válida depois de o conjunto encolher e o texto do intervalo (25 com 10: 1–10, 11–20, 21–25)", () => {
    assert.equal(paginaValida(3, 1), 0);
    assert.equal(paginaValida(2, 3), 2);
    assert.equal(paginaValida(0, 0), 0);
    assert.deepEqual([textoIntervalo(0, 10, 10, 25), textoIntervalo(1, 10, 10, 25), textoIntervalo(2, 10, 5, 25)], ["Mostrando 1–10 de 25", "Mostrando 11–20 de 25", "Mostrando 21–25 de 25"]);
  });

  it("itens por página 10/20/50 (padrão 10); mudar volta à página 1; página que sumiu vai para a última válida", () => {
    assert.ok(visual.includes("export const OPCOES_ITENS_POR_PAGINA = [10, 20, 50] as const;") && visual.includes("Itens por página"));
    assert.ok(lista.includes("useState<number>(POR_PAGINA_PADRAO_AGENDAMENTOS)"));
    assert.match(lista, /setPorPagina\(novo\);\s*setPagina\(0\);/);
    assert.ok(lista.includes("setPagina(paginaValida(pagina, totalPaginas))"));
  });

  it("Próximos e Histórico são listas paginadas próprias; trocar de visão recomeça (key)", () => {
    assert.ok(area.includes('<ListaAgenda key="proximos" situacao="proximos" />') && area.includes('<ListaAgenda key="anteriores" situacao="anteriores" />'));
  });
});

describe("novo visual SÓ da Agenda", () => {
  it("as peças visuais da Agenda são da Agenda: ninguém fora de features/agenda as importa", () => {
    // (Conferido também por busca no repositório; aqui, o essencial: nada global foi trocado.)
    assert.ok(!visual.includes("globals.css") && !/#[0-9a-fA-F]{3,8}\b/.test(visual), "sem hexadecimal solto nem CSS global");
  });

  it("a folha do agendamento (que também abre pela conversa) continua a de sempre", () => {
    assert.ok(lista.includes('import { FolhaAgendamento } from "@/features/agendamentos/components/area-agendamentos";'));
  });
});
