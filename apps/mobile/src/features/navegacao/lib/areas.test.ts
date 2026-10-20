import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { CapacidadeConta } from "@jaa/contratos";
import { MAXIMO_ITENS_BARRA, ROTA_DA_AREA, areasDaIdentidade, capacidadesDeNavegacao, dividirBarraInferior, type IdArea } from "./areas.ts";
import { destinoDaArea } from "./destino-da-area.ts";

/*
 * NAVEGAÇÃO DO APP pelas capacidades da conta — as mesmas regras da Web — e a barra nativa com no
 * máximo 5 posições ("Mais" para o resto, sem perder área nenhuma).
 */
const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");

const pessoal = { tipo: "pessoal" } as const;
const empresa = { tipo: "empresarial" } as const;
const oficial = { tipo: "empresarial", oficial: "suporte" } as const;

const entregador = (estado: "ativa" | "pendente"): CapacidadeConta => ({ tipo: "entregador_empresa", estado, resumo: { vinculosAtivos: estado === "ativa" ? 1 : 0, convitesPendentes: estado === "pendente" ? 1 : 0 } });
const perfilProfissional = (estado: "ativa" | "pendente" | "inativa"): CapacidadeConta => ({ tipo: "perfil_profissional", estado, resumo: { pendencias: [] } });
const agenda = (estado: "ativa" | "inativa"): CapacidadeConta => ({ tipo: "agenda_profissional", estado, resumo: { proximos: 0 } });
const ids = (capacidades: CapacidadeConta[] | null) => areasDaIdentidade(pessoal, capacidadesDeNavegacao(capacidades));

describe("áreas do app pelas capacidades", () => {
  it("pessoa comum: Conversas, Contatos e Perfil (Entregas não aparece sem motivo)", () => {
    assert.deepEqual(ids([]), ["conversas", "contatos", "perfil"]);
  });

  it("Entregas com entregador_empresa ATIVA ou PENDENTE; sem conseguir ler o contexto, Entregas continua", () => {
    assert.deepEqual(ids([entregador("ativa")]), ["conversas", "contatos", "entregas", "perfil"]);
    assert.deepEqual(ids([entregador("pendente")]), ["conversas", "contatos", "entregas", "perfil"]);
    assert.deepEqual(ids(null), ["conversas", "contatos", "entregas", "perfil"]);
  });

  it("Profissional com o Perfil Profissional em qualquer estado; Agenda com agenda_profissional", () => {
    for (const estado of ["ativa", "pendente", "inativa"] as const) assert.ok(ids([perfilProfissional(estado)]).includes("profissional"), estado);
    assert.deepEqual(ids([perfilProfissional("ativa"), agenda("ativa")]), ["conversas", "contatos", "profissional", "agenda", "perfil"]);
    assert.ok(ids([agenda("inativa")]).includes("agenda"), "atendimentos já marcados continuam à vista");
  });

  it("empresa: as cinco áreas de operação; oficial: só Conversas — tenha a CONTA o que tiver", () => {
    const todas = capacidadesDeNavegacao([entregador("ativa"), perfilProfissional("ativa"), agenda("ativa")]);
    assert.deepEqual(areasDaIdentidade(empresa, todas), ["conversas", "pedidos", "produtos", "logistica", "perfil"]);
    assert.deepEqual(areasDaIdentidade(oficial, todas), ["conversas"]);
  });
});

describe("barra inferior: nunca mais de 5 itens, nenhuma área some", () => {
  const todas = ids([entregador("ativa"), perfilProfissional("ativa"), agenda("ativa")]);

  it("6 áreas viram 4 na barra + Mais (com Profissional e Perfil)", () => {
    assert.equal(todas.length, 6);
    const { visiveis, excedentes } = dividirBarraInferior(todas);
    assert.equal(visiveis.length + 1, MAXIMO_ITENS_BARRA);
    assert.deepEqual(visiveis, ["conversas", "contatos", "entregas", "agenda"]);
    assert.deepEqual(excedentes, ["profissional", "perfil"]);
    assert.deepEqual([...visiveis, ...excedentes].sort(), [...todas].sort());
  });

  it("até 5 áreas cabem inteiras (pessoa com 5 capacidades, empresa)", () => {
    for (const areas of [ids([perfilProfissional("ativa"), agenda("ativa")]), areasDaIdentidade(empresa)]) assert.deepEqual(dividirBarraInferior(areas).excedentes, []);
  });

  it("abrir uma área: a aba dela, se está na barra; senão Mais/[área]; área que não existe, nenhum destino", () => {
    const barra = dividirBarraInferior(todas);
    assert.deepEqual(destinoDaArea("agenda", barra, { secao: "regras" }), { pathname: "/agenda", params: { secao: "regras" } });
    assert.deepEqual(destinoDaArea("conversas", barra), { pathname: "/", params: {} });
    assert.deepEqual(destinoDaArea("perfil", barra), { pathname: "/mais/[area]", params: { area: "perfil" } });
    assert.equal(destinoDaArea("pedidos", barra), null, "ninguém navega para uma aba escondida");
  });

  it("no layout: cada aba some pela barra calculada e 'Mais' só existe quando sobra área", () => {
    const layout = ler("../../../app/(abas)/_layout.tsx");
    const areas: IdArea[] = ["entregas", "profissional", "agenda", "perfil", "contatos", "pedidos", "produtos", "logistica"];
    for (const area of areas) assert.ok(layout.includes(`<NativeTabs.Trigger name="${ROTA_DA_AREA[area]}" hidden={!naBarra("${area}")}>`), area);
    assert.ok(layout.includes('<NativeTabs.Trigger name="mais" hidden={excedentes.length === 0}>'));
    assert.ok(layout.includes("dividirBarraInferior(areas)"));
    // A barra nativa não abre aba escondida: nada navega para "/perfil?abrir=agenda" direto.
    assert.ok(!ler("../../agenda/components/tela-agenda.tsx").includes('router.push("/perfil?abrir=agenda")'));
  });

  it("Mais: lista as excedentes e abre a MESMA tela da aba (pilha própria: voltar e tocar de novo em Mais voltam à lista)", () => {
    assert.ok(ler("../components/tela-mais.tsx").includes("excedentes.map("));
    assert.ok(ler("../../../app/(abas)/mais/_layout.tsx").includes("<Stack"));
    assert.ok(ler("../../../app/(abas)/mais/[area].tsx").includes("<TelaDaArea area={area} secao={secao} />"));
    for (const rota of ["perfil", "profissional", "agenda", "contatos", "entrega"]) assert.ok(ler(`../../../app/(abas)/${rota}.tsx`).includes("<TelaDaArea"), rota);
  });
});

describe("Agenda × Perfil Profissional no app", () => {
  it("o endereço antigo '/perfil?abrir=agenda' continua valendo: leva às Regras da Agenda", () => {
    const perfil = ler("../../../app/(abas)/perfil.tsx");
    assert.match(perfil, /abrir === "agenda"[\s\S]*pathname: "\/agenda", params: \{ secao: "regras" \}/);
  });

  it("Agenda: operação + Regras, Bloqueios e Lembretes; a configuração usa o MESMO perfil da aba Profissional", () => {
    const tela = ler("../../agenda/components/tela-agenda.tsx");
    for (const trecho of ['{ id: "regras", rotulo: "Regras" }', '{ id: "bloqueios", rotulo: "Bloqueios" }', '{ id: "lembretes", rotulo: "Lembretes" }', '["dia", "Dia"]', '["proximos", "Próximos"]', '["mes", "Mês"]', 'rotulo="+ Agendar"'])
      assert.ok(tela.includes(trecho), trecho);
    assert.ok(tela.includes('abrirArea("profissional", { secao: "atividades" })'), "Alterar horários → Profissional, nas Atividades");
    for (const arquivo of ["../../agenda/components/configuracao-agenda.tsx", "../../profissional/components/tela-perfil-profissional.tsx"]) assert.ok(ler(arquivo).includes("usePerfilProfissionalDoDono()"), arquivo);
    const configuracao = ler("../../profissional/components/etapa-agenda.tsx");
    for (const peca of ["export function SecaoRegrasAgenda", "export function SecaoLembretesAgenda", "export function SecaoBloqueios"]) assert.ok(configuracao.includes(peca), peca);
  });

  it("Profissional: as seções da Web, sem regras da agenda; Perfil só tem a ENTRADA", () => {
    const tela = ler("../../profissional/components/tela-perfil-profissional.tsx");
    for (const trecho of ["<VisaoGeral", "<EtapaAtividades", "<EtapaBase", "<EtapaAreas", "<SecaoPalavrasChave", "Oportunidades de outras regiões"]) assert.ok(tela.includes(trecho), trecho);
    assert.ok(!tela.includes("EtapaAgenda") && !tela.includes("SecaoRegrasAgenda"));
    assert.ok(ler("../../profissional/components/entrada-perfil-profissional.tsx").includes('abrirArea("profissional")'));
  });
});

describe("Fase 1.1 no app — Visão geral sem Agenda, Atividades como no protótipo, calendário", () => {
  const tela = ler("../../profissional/components/tela-perfil-profissional.tsx");
  const atividades = ler("../../profissional/components/etapa-atividades.tsx");
  const servicos = ler("../../profissional/components/servicos-oferecidos.tsx");

  it("Visão geral: Atividades, Área, Como encontram, Sua base e a prévia — nada de bloco Agenda nem de Horários global", () => {
    const visao = tela.slice(tela.indexOf("function VisaoGeral("), tela.indexOf("function GrupoDestinos("));
    for (const destino of ['titulo="Atividades"', 'titulo="Área de atendimento"', 'titulo="Como encontram você"', 'titulo="Sua base"', "Prévia: como você aparece na busca do Jaaa"]) assert.ok(visao.includes(destino), destino);
    assert.ok(!/titulo="Agenda"/.test(visao) && !visao.includes("Abrir Agenda") && !visao.includes("resumoAgenda"));
    assert.match(visao, /resumoHorarios\(atividade\.periodos\)\[0\]/);
    assert.ok(tela.includes('abrirArea("agenda", { secao: "regras" })'), "Regras da agenda → aba Agenda, nas Regras");
  });

  it("pesquisa de atividade continua por 'Nova atividade' (no topo e no estado vazio); com 3, o botão fica à vista e explica", () => {
    assert.ok(atividades.includes("<PesquisaAtividade catalogo={doCatalogo}"));
    assert.ok(atividades.includes('rotulo="Nova atividade"') && atividades.includes("disabled={cheio || pendente !== null}"));
    assert.ok(atividades.includes("o máximo nesta versão"));
  });

  it("cartão e página da atividade: serviços, horários, Aceita agendamento, ⋯ Remover e as três abas montadas", () => {
    for (const trecho of ["resumoServicosAtivos(atividade.servicosOferecidos)", 'rotulo="Aceita agendamento"', 'rotulo="Serviços"', 'rotulo="Horários"', "<LinhaSituacao", 'rotulo: "Remover atividade"', "ABAS_ATIVIDADE.map", "estilos.escondido", "sempreEditando"])
      assert.ok(atividades.includes(trecho), trecho);
    assert.equal(atividades.match(/rotulo="Copiar horários"/g)?.length, 1, "copiar horários continua uma ação só");
    for (const trecho of ['rotulo="Novo serviço"', "Subir", "Descer", "{ ativo }", "Prévia: o que o cliente vê ao tocar em Agendar"]) assert.ok(servicos.includes(trecho), trecho);
  });

  it("calendário do app: as duas setas sempre à vista e o mês seguinte para ver", () => {
    const fluxo = ler("../../agendar/components/fluxo-agendar.tsx");
    assert.ok(!fluxo.includes("navegacao.mostrar ?"));
    assert.ok(fluxo.includes('accessibilityLabel="Mês anterior"') && fluxo.includes('accessibilityLabel="Próximo mês"'));
    assert.ok(fluxo.includes("mesesDoCalendario(agenda.primeiraData, agenda.ultimaData)") && fluxo.includes("avisoDiasDepoisDaJanela(mes, ultimaData)"));
  });
});
