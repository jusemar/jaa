import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/*
 * CARD AGENDA DO PERFIL no app — a mesma regra da Web: UM controle de estado (Ativar · Desativar ·
 * Reativar), com "Abrir Agenda" ao lado quando a agenda existe; nada de "Pausar"/"Retomar".
 */
const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");
const entrada = ler("../components/entrada-agenda.tsx");
const cartao = entrada.slice(entrada.indexOf("export function CartaoEntradaAgenda"));

describe("card Agenda: Ativar → Desativar → Reativar", () => {
  it("1. sem agenda: 'Ativar Agenda'", () => {
    assert.ok(cartao.includes('{agenda === null && <Botao rotulo="Ativar Agenda"'));
  });

  it("2 + 3. ativa: 'Desativar Agenda'; desativada: 'Reativar Agenda'; existindo, 'Abrir Agenda' ao lado", () => {
    assert.match(cartao, /\{agenda\.ativa \? \(\s*<Botao rotulo="Desativar Agenda"[\s\S]*\) : \(\s*<Botao rotulo="Reativar Agenda"[\s\S]*\)\}\s*<Botao rotulo="Abrir Agenda"/);
  });

  it("desativar confirma com o texto combinado; reativar fica no card; a primeira ativação abre a Agenda", () => {
    assert.ok(entrada.includes('Alert.alert("Desativar Agenda?", TEXTO_DESATIVAR_AGENDA') && entrada.includes("await desativarAgenda()"));
    assert.ok(entrada.includes("const primeiraVez = agenda === null;") && entrada.includes("if (primeiraVez) abrirArea("));
  });

  it("nenhum 'Pausar'/'Retomar' no card, na Agenda nem na API do app", () => {
    for (const arquivo of ["../components/entrada-agenda.tsx", "../components/tela-agenda.tsx", "../components/configuracao-agenda.tsx", "./api-agenda.ts"]) assert.ok(!/Pausar|Retomar|pausad|aceitaNovos/i.test(ler(arquivo)), arquivo);
  });

  it("o mesmo card no Perfil da pessoa e no da empresa; o Perfil Profissional não ganha outro", () => {
    assert.ok(ler("../../perfil/components/tela-perfil.tsx").includes('{mostra("agenda") && <EntradaAgenda />}'));
    assert.ok(!ler("../../profissional/components/tela-perfil-profissional.tsx").includes("EntradaAgenda"));
  });
});
