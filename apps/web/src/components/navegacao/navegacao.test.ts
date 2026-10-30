import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CapacidadeConta, CapacidadeEmpresa, IdentidadeOperavel, SegmentoEmpresa } from "@jaa/contratos";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AREAS_EMPRESARIAIS, AREAS_OFICIAIS, AREAS_PESSOAIS, MAXIMO_ITENS_BARRA, areaValida, areasDaIdentidade, capacidadesDeNavegacao, dividirBarraInferior } from "./areas.ts";
import { NavegacaoApp } from "./navegacao-app.tsx";

const texto = (html: string) => html.replace(/<[^>]+>/g, "").replace(/ /g, " ");

const pessoal: IdentidadeOperavel = { tipo: "pessoal", identidadeId: "aaaaaaaa-0000-4000-8000-000000000000", nomeExibicao: "Junior Rocha", nomeUsuario: "junior", fotoUrl: null };
const empresarial: IdentidadeOperavel = {
  tipo: "empresarial",
  identidadeId: "bbbbbbbb-0000-4000-8000-000000000000",
  nomeExibicao: "Pizzaria BH",
  nomeUsuario: "pizzariabh",
  fotoUrl: null,
  empresa: { id: "cccccccc-0000-4000-8000-000000000000", slug: "pizzaria-bh", papel: "proprietario", capacidades: ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega", "agenda"], segmento: null },
};
void empresarial;
const oficial: IdentidadeOperavel = { ...empresarial, nomeUsuario: "suporte", oficial: "suporte" };

const entregador = (estado: "ativa" | "pendente"): CapacidadeConta => ({ tipo: "entregador_empresa", estado, resumo: { vinculosAtivos: estado === "ativa" ? 1 : 0, convitesPendentes: estado === "pendente" ? 1 : 0 } });
const perfilProfissional = (estado: "ativa" | "pendente" | "inativa"): CapacidadeConta => ({ tipo: "perfil_profissional", estado, resumo: { pendencias: [] } });
const agenda = (estado: "ativa" | "inativa", identidadeId = pessoal.identidadeId): CapacidadeConta => ({ tipo: "agenda", estado, identidadeId, resumo: { proximos: 0 } });
const agendaProfissional = (estado: "ativa" | "inativa"): CapacidadeConta => ({ tipo: "agenda_profissional", estado, resumo: { proximos: 0 } });
const ids = (capacidades: CapacidadeConta[] | null, identidade: IdentidadeOperavel = pessoal) =>
  areasDaIdentidade(identidade, capacidadesDeNavegacao(capacidades, identidade.tipo === "pessoal" ? identidade.identidadeId : null)).map((area) => area.id);

describe("áreas do aplicativo", () => {
  it("o menu depende de quem a pessoa está sendo agora", () => {
    assert.deepEqual(areasDaIdentidade(pessoal), AREAS_PESSOAIS);
    assert.deepEqual(areasDaIdentidade(empresarial), AREAS_EMPRESARIAIS);
    // Sem identidade resolvida ainda, o menu pessoal é o padrão seguro.
    assert.deepEqual(areasDaIdentidade(null), AREAS_PESSOAIS);
  });

  it("agindo como pessoa não existem telas de operação da empresa", () => {
    const ids = AREAS_PESSOAIS.map((area) => area.id);
    for (const empresarialSo of ["pedidos", "produtos", "logistica"]) assert.equal(ids.includes(empresarialSo), false, empresarialSo);
  });

  it("conversas é a primeira área nos dois casos: o Jaaa é um mensageiro", () => {
    assert.equal(AREAS_PESSOAIS[0]?.id, "conversas");
    assert.equal(AREAS_EMPRESARIAIS[0]?.id, "conversas");
  });

  it("endereço com área inexistente cai em conversas, em vez de tela em branco", () => {
    assert.equal(areaValida(AREAS_PESSOAIS, "contatos"), "contatos");
    assert.equal(areaValida(AREAS_PESSOAIS, "inventada"), "conversas");
    assert.equal(areaValida(AREAS_PESSOAIS, null), "conversas");
    // Área de empresa pedida enquanto se age como pessoa não abre: a API recusaria de qualquer forma.
    assert.equal(areaValida(AREAS_PESSOAIS, "pedidos"), "conversas");
  });
});

describe("áreas pelas capacidades da conta", () => {
  it("pessoa comum: só o mensageiro e o Perfil (Entregas não aparece sem motivo)", () => {
    assert.deepEqual(ids([]), ["conversas", "contatos", "perfil"]);
  });

  it("Entregas aparece com entregador_empresa ATIVA e também PENDENTE (o convite precisa ser encontrado)", () => {
    assert.deepEqual(ids([entregador("ativa")]), ["conversas", "contatos", "entregas", "perfil"]);
    assert.deepEqual(ids([entregador("pendente")]), ["conversas", "contatos", "entregas", "perfil"]);
  });

  it("sem conseguir ler o contexto, Entregas continua à vista (falha nunca esconde um convite)", () => {
    assert.deepEqual(ids(null), ["conversas", "contatos", "entregas", "perfil"]);
  });

  it("Profissional aparece com o Perfil Profissional em qualquer estado (é onde se conclui, pausa ou retoma)", () => {
    for (const estado of ["ativa", "pendente", "inativa"] as const) assert.deepEqual(ids([perfilProfissional(estado)]), ["conversas", "contatos", "profissional", "perfil"], estado);
  });

  it("A) agenda pura (sem Perfil Profissional): a área Agenda aparece pela capacidade `agenda` da identidade", () => {
    assert.deepEqual(ids([agenda("ativa")]), ["conversas", "contatos", "agenda", "perfil"]);
    assert.deepEqual(capacidadesDeNavegacao([agenda("ativa")], pessoal.identidadeId), { entregas: false, profissional: false, agenda: true, agendaAtiva: true, vinculos: false });
  });

  it("B) com Perfil Profissional e agenda: Profissional e Agenda (a mesma agenda)", () => {
    assert.deepEqual(ids([perfilProfissional("ativa"), agendaProfissional("ativa"), agenda("ativa")]), ["conversas", "contatos", "profissional", "agenda", "perfil"]);
  });

  it("desativada continua acessível (histórico, configuração, reativar), mas não agenda clientes", () => {
    assert.ok(ids([agenda("inativa")]).includes("agenda"));
    assert.equal(capacidadesDeNavegacao([agenda("inativa")], pessoal.identidadeId).agendaAtiva, false);
  });

  it("C) sem agenda: nada de área Agenda — e `agenda_profissional` sozinha (compatibilidade) não decide", () => {
    assert.ok(!ids([perfilProfissional("ativa")]).includes("agenda"));
    assert.ok(!ids([perfilProfissional("ativa"), agendaProfissional("ativa")]).includes("agenda"));
  });

  it("a agenda de OUTRA identidade da conta é ignorada (vale só a da identidade pessoal atuante)", () => {
    const outra = "dddddddd-0000-4000-8000-000000000000";
    assert.ok(!ids([agenda("ativa", outra)]).includes("agenda"));
    assert.equal(capacidadesDeNavegacao([agenda("ativa")], null).agenda, false, "sem identidade pessoal atuante, nenhuma agenda");
  });

  it("todas juntas, na ordem: mensageiro, operação, Profissional/Agenda e Perfil por último", () => {
    assert.deepEqual(ids([entregador("ativa"), perfilProfissional("ativa"), agenda("ativa")]), ["conversas", "contatos", "entregas", "profissional", "agenda", "perfil"]);
  });

  it("D) agindo como empresa com agenda pessoal: nenhuma Agenda (nem a área, nem herança)", () => {
    assert.ok(!ids([agenda("ativa")], empresarial).includes("agenda"));
    assert.equal(capacidadesDeNavegacao([agenda("ativa")], empresarial.identidadeId).agenda, false);
  });

  it("empresa continua com a navegação empresarial e a oficial só com Conversas, tenha a CONTA o que tiver", () => {
    const todas = [entregador("ativa"), perfilProfissional("ativa"), agenda("ativa")];
    assert.deepEqual(areasDaIdentidade(empresarial, capacidadesDeNavegacao(todas)), AREAS_EMPRESARIAIS);
    assert.deepEqual(areasDaIdentidade(oficial, capacidadesDeNavegacao(todas)), AREAS_OFICIAIS);
  });
});

describe("barra inferior: no máximo 5 posições, nada some", () => {
  const todas = areasDaIdentidade(pessoal, { entregas: true, profissional: true, agenda: true });

  it("até 5 áreas cabem inteiras; 6 viram 4 + Mais", () => {
    assert.equal(MAXIMO_ITENS_BARRA, 5);
    assert.deepEqual(dividirBarraInferior(AREAS_EMPRESARIAIS).excedentes, []);
    const { visiveis, excedentes } = dividirBarraInferior(todas);
    assert.equal(visiveis.length + 1, MAXIMO_ITENS_BARRA);
    assert.deepEqual(visiveis.map((area) => area.id), ["conversas", "contatos", "entregas", "agenda"], "mensageiro e operação ficam à mão");
    assert.deepEqual(excedentes.map((area) => area.id), ["profissional", "perfil"], "configuração vai para Mais");
    assert.deepEqual([...visiveis, ...excedentes].map((area) => area.id).sort(), todas.map((area) => area.id).sort(), "nenhuma área se perde");
  });

  it("Conversas nunca sai da barra", () => {
    const muitas = [...todas, { ...todas[1]!, id: "extra-1" }, { ...todas[1]!, id: "extra-2" }];
    assert.equal(dividirBarraInferior(muitas).visiveis[0]?.id, "conversas");
  });

  it("na tela: a barra tem no máximo 5 itens, com 'Mais'; a coluna do desktop mostra todas", () => {
    const html = renderToStaticMarkup(createElement(NavegacaoApp, { areas: todas, areaAtiva: "perfil", aoAbrir: () => {} }));
    const barra = html.slice(html.lastIndexOf("<nav"));
    const coluna = html.slice(0, html.lastIndexOf("<nav"));
    assert.equal(barra.match(/data-area="/g)?.length, MAXIMO_ITENS_BARRA);
    assert.ok(barra.includes('data-area="mais"'));
    // A área aberta está no "Mais": é ele que fica marcado na barra.
    assert.match(barra, /data-area="mais" aria-current="page"/);
    for (const area of todas) assert.ok(coluna.includes(`data-area="${area.id}"`), area.id);
  });
});

describe("NavegacaoApp", () => {
  it("marca a área aberta para leitor de tela, não só pela cor", () => {
    const html = renderToStaticMarkup(createElement(NavegacaoApp, { areas: AREAS_PESSOAIS, areaAtiva: "contatos", aoAbrir: () => {} }));
    const marcados = html.match(/aria-current="page"/g) ?? [];
    // Uma marcação na barra do celular e outra na coluna do desktop — a mesma área nas duas.
    assert.equal(marcados.length, 2);
    assert.ok(html.includes('data-area="contatos"'));
  });

  it("existe nas duas formas ao mesmo tempo: coluna no desktop, barra no celular", () => {
    const html = renderToStaticMarkup(createElement(NavegacaoApp, { areas: AREAS_EMPRESARIAIS, areaAtiva: "pedidos", aoAbrir: () => {}, rodape: createElement("span", null, "Pizzaria BH") }));
    assert.ok(html.includes("md:flex"), "coluna aparece só do desktop para cima");
    assert.ok(html.includes("md:hidden"), "barra inferior some no desktop");
    // Barra inferior respeita a área segura do aparelho (barra de gestos do iPhone).
    assert.ok(html.includes("safe-area-inset-bottom"));
    assert.ok(texto(html).includes("Pizzaria BH"));
  });

  it("com a conversa aberta no celular, a barra inferior sai do caminho", () => {
    const comConversa = renderToStaticMarkup(createElement(NavegacaoApp, { areas: AREAS_PESSOAIS, areaAtiva: "conversas", aoAbrir: () => {}, ocultarNoCelular: true }));
    const barra = comConversa.slice(comConversa.lastIndexOf("<nav"));
    assert.ok(barra.includes("hidden") && !barra.includes("flex fixed"), "a barra do celular fica escondida");
    // No desktop nada muda: a coluna continua lá.
    assert.ok(comConversa.includes("md:flex"));
  });
});

describe("áreas da EMPRESA pelas capacidades dela", () => {
  const comCapacidades = (capacidades: CapacidadeEmpresa[], segmento: SegmentoEmpresa | null = null): IdentidadeOperavel => ({
    ...empresarial,
    empresa: { id: "cccccccc-0000-4000-8000-000000000000", slug: "x", papel: "proprietario", capacidades, segmento },
  });
  const agendaDaEmpresa = (identidade: IdentidadeOperavel) => capacidadesDeNavegacao([agenda("ativa", identidade.identidadeId)], identidade.identidadeId);

  it("Salão (agenda + equipe): Conversas, Agenda, Equipe e Perfil — sem Pedidos, Produtos nem Logística", () => {
    const salao = comCapacidades(["agenda", "equipe"], "servicos");
    assert.deepEqual(areasDaIdentidade(salao, agendaDaEmpresa(salao)).map((area) => area.id), ["conversas", "agenda", "equipe", "perfil"]);
    // Sem `equipe`, a área não existe (a API também recusaria).
    const soAgenda = comCapacidades(["agenda"], "servicos");
    assert.deepEqual(areasDaIdentidade(soAgenda, agendaDaEmpresa(soAgenda)).map((area) => area.id), ["conversas", "agenda", "perfil"]);
  });

  it("pessoa que atende por empresas: a área Empresas pela capacidade `vinculo_profissional`", () => {
    assert.deepEqual(ids([{ tipo: "vinculo_profissional", estado: "pendente", resumo: { ativos: 0, emNegociacao: 1 } }]), ["conversas", "contatos", "vinculos", "perfil"]);
  });

  it("Pizzaria: Pedidos, Cardápio (a área Produtos) e Logística; sem Agenda mesmo que exista uma", () => {
    const pizzaria = comCapacidades(["catalogo", "pedidos", "opcoes_produto", "entrega"], "alimentacao");
    const areas = areasDaIdentidade(pizzaria, agendaDaEmpresa(pizzaria));
    assert.deepEqual(areas.map((area) => area.id), ["conversas", "pedidos", "produtos", "logistica", "perfil"]);
    assert.equal(areas.find((area) => area.id === "produtos")?.rotulo, "Cardápio");
  });

  it("Comércio diz Produtos; Pet shop híbrido tem comércio + Agenda", () => {
    const pet = comCapacidades(["catalogo", "pedidos", "entrega", "agenda"], "comercio");
    const areas = areasDaIdentidade(pet, agendaDaEmpresa(pet));
    assert.deepEqual(areas.map((area) => area.id), ["conversas", "pedidos", "produtos", "logistica", "agenda", "perfil"]);
    assert.equal(areas.find((area) => area.id === "produtos")?.rotulo, "Produtos");
  });

  it("vitrine (só catálogo): Produtos sem Pedidos nem Logística", () => {
    assert.deepEqual(areasDaIdentidade(comCapacidades(["catalogo"])).map((area) => area.id), ["conversas", "produtos", "perfil"]);
  });
});
