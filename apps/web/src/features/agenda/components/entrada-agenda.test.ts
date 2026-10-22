import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { CONFIGURACAO_AGENDA_PADRAO } from "@jaa/contratos";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { abasDoPerfil } from "../../perfil/components/area-perfil.tsx";
import { ConfiguracaoAgenda } from "./configuracao-agenda.tsx";
import { CartaoEntradaAgenda, type EstadoEntradaAgenda } from "./entrada-agenda.tsx";

/*
 * CARD AGENDA DO PERFIL: UM controle de estado, no mesmo lugar em que se ativou — Ativar · Desativar ·
 * Reativar —, com "Abrir Agenda" ao lado quando a agenda existe. Igual para pessoa, profissional e empresa.
 * A agenda só tem ativa/desativada: nada de "Pausar" ou "Retomar".
 */
const fonte = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");
const texto = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const nada = () => undefined;
const cartao = (estado: EstadoEntradaAgenda) => texto(renderToStaticMarkup(createElement(CartaoEntradaAgenda, { estado, aoAtivar: nada, aoAbrir: nada, aoDesativar: nada })));
const semPausa = (html: string) => !/Pausar|Retomar|pausad/i.test(html);

describe("card Agenda: Ativar → Desativar → Reativar", () => {
  it("1. sem agenda: 'Ativar Agenda' (e nada de Abrir/Desativar)", () => {
    const html = cartao("sem-agenda");
    assert.ok(html.includes("Ativar Agenda") && !html.includes("Desativar Agenda") && !html.includes("Abrir Agenda") && semPausa(html));
  });

  it("2. ativa: 'Desativar Agenda' + 'Abrir Agenda' (secundária)", () => {
    const html = cartao("ativa");
    assert.ok(html.includes("Desativar Agenda") && html.includes("Abrir Agenda") && !html.includes("Reativar Agenda") && semPausa(html));
  });

  it("3. desativada: 'Reativar Agenda' + 'Abrir Agenda'", () => {
    const html = cartao("desativada");
    assert.ok(html.includes("Reativar Agenda") && html.includes("Abrir Agenda") && !html.includes("Desativar Agenda") && semPausa(html));
  });

  it("desativar pede a confirmação combinada; reativar fica no card (o botão vira 'Desativar'); a primeira ativação abre a Agenda", () => {
    const entrada = fonte("./entrada-agenda.tsx");
    assert.ok(entrada.includes("texto={TEXTO_DESATIVAR_AGENDA}") && entrada.includes('rotuloConfirmar="Desativar Agenda"') && entrada.includes("await desativarAgenda()"));
    assert.ok(entrada.includes("const primeiraVez = agenda === null;") && entrada.includes("if (primeiraVez) aoAbrir("));
  });

  it("o mesmo card no Perfil da pessoa e no da empresa; o Perfil Profissional não ganha outro", () => {
    assert.ok(abasDoPerfil(false, { empresas: false, horarios: false }).includes("agenda") && abasDoPerfil(true, { empresas: false, horarios: true }).includes("agenda"));
    assert.ok(fonte("../../perfil/components/area-perfil.tsx").includes('{aba === "agenda" && <EntradaAgenda'));
    assert.ok(!fonte("../../profissional/components/area-perfil-profissional.tsx").includes("EntradaAgenda"));
  });

  it("a Agenda (Regras) não tem pausa: só 'Desativar Agenda', e a agenda não tem campo de pausa", () => {
    const agenda = { id: "aaaaaaaa-0000-4000-8000-000000000001", identidadeId: "aaaaaaaa-0000-4000-8000-000000000002", ativa: true, ...CONFIGURACAO_AGENDA_PADRAO, fusoHorario: "America/Sao_Paulo", lembretesMinutos: [1440, 60], bloqueios: [], atividades: [] };
    const html = renderToStaticMarkup(createElement(ConfiguracaoAgenda, { parte: "regras", erroAcao: null, agenda, aplicar: async () => null, pendente: null }));
    assert.ok(html.includes("data-desativar-agenda") && semPausa(texto(html)));
    for (const arquivo of ["./area-agenda.tsx", "./configuracao-agenda.tsx", "../lib/api-agenda.ts"]) assert.ok(!/pausar|retomar|aceitaNovos/i.test(fonte(arquivo)), arquivo);
  });
});
