import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Empresa, IdentidadeOperavel } from "@jaa/contratos";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SeletorIdentidade } from "../../identidades/components/seletor-identidade.tsx";
import { ListaEmpresas } from "./lista-empresas.tsx";

const texto = (html: string) => html.replace(/<[^>]+>/g, "");

const pizzaria: Empresa = {
  id: "cccccccc-0000-4000-8000-000000000000",
  nome: "Pizzaria BH",
  slug: "pizzaria-bh",
  status: "ativa",
  identidadeId: "bbbbbbbb-0000-4000-8000-000000000000",
  nomeUsuario: "pizzariabh",
  papel: "proprietario",
  tipo: null,
  tipoDescricao: null,
  capacidades: ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega", "agenda"],
  criadoEm: "2026-09-15T12:00:00.000Z",
  atualizadoEm: "2026-09-15T12:00:00.000Z",
};
const pessoal: IdentidadeOperavel = { tipo: "pessoal", identidadeId: "aaaaaaaa-0000-4000-8000-000000000000", nomeExibicao: "Junior Rocha", nomeUsuario: "junior", fotoUrl: null };
const empresarial: IdentidadeOperavel = { tipo: "empresarial", identidadeId: pizzaria.identidadeId, nomeExibicao: "Pizzaria BH", nomeUsuario: "pizzariabh", fotoUrl: null, empresa: { id: pizzaria.id, slug: pizzaria.slug, papel: "proprietario", capacidades: ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega", "agenda"], segmento: null } };

describe("ListaEmpresas", () => {
  it("mostra nome, @usuario (o endereço público), papel, Detalhes e Administrar — sem a /loja que não existe", () => {
    const html = renderToStaticMarkup(createElement(ListaEmpresas, { empresas: [pizzaria], aoAbrir: () => {}, aoAdministrar: () => {} }));
    for (const esperado of ["Pizzaria BH", "@pizzariabh", "Proprietário", "Detalhes", "Administrar"]) assert.ok(texto(html).includes(esperado), esperado);
    assert.ok(!texto(html).includes("/loja/"));
  });

  it("estado vazio", () => {
    assert.ok(texto(renderToStaticMarkup(createElement(ListaEmpresas, { empresas: [], aoAbrir: () => {} }))).includes("ainda não tem empresas"));
  });
});

describe("SeletorIdentidade", () => {
  it("mostra QUEM a pessoa é agora — avatar, nome e @usuario, não um select técnico", () => {
    const html = renderToStaticMarkup(createElement(SeletorIdentidade, { operaveis: [pessoal, empresarial], ativa: pessoal, erro: null, aoSelecionar: () => {} }));
    // A legenda visual "Agindo como" saiu; o significado continua no rótulo acessível do botão.
    assert.ok(!texto(html).includes("Agindo como"));
    assert.ok(html.includes('aria-label="Agindo como Junior Rocha. Trocar identidade"'));
    assert.ok(texto(html).includes("Junior Rocha"));
    assert.ok(html.includes('data-tipo-identidade-ativa="pessoal"'));
    // O menu abre por interação: fechado, não despeja a lista inteira na tela.
    assert.ok(!html.includes('role="menu"'));
    assert.ok(html.includes('aria-expanded="false"'));
    assert.ok(!html.includes('role="note"'));
  });

  it("com empresa ativa avisa que o mensageiro opera como a empresa, sem conversas pessoais", () => {
    const html = renderToStaticMarkup(createElement(SeletorIdentidade, { operaveis: [pessoal, empresarial], ativa: empresarial, erro: null, aoSelecionar: () => {} }));
    assert.ok(html.includes('data-tipo-identidade-ativa="empresarial"'));
    assert.ok(texto(html).includes("Você responde como Pizzaria BH"));
    assert.ok(texto(html).includes("Suas conversas pessoais não aparecem aqui"));
  });
});
