import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { CONFIGURACAO_AGENDA_PADRAO, type AgendaDaIdentidade } from "@jaa/contratos";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SecaoBloqueios, SecaoLembretesAgenda, SecaoRegrasAgenda } from "../../profissional/components/secao-agenda.tsx";
import { SECOES_AGENDA } from "./area-agenda.tsx";

/*
 * AGENDA × PERFIL PROFISSIONAL: regras, bloqueios e lembretes moram na área Agenda, cada um na sua
 * seção; os horários de atendimento são das atividades. Tudo pela agenda da identidade (`/agenda/...`),
 * a mesma com ou sem Perfil Profissional.
 */
const fonte = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");
const texto = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const agenda: AgendaDaIdentidade = {
  id: "aaaaaaaa-0000-4000-8000-000000000001",
  identidadeId: "aaaaaaaa-0000-4000-8000-000000000002",
  ativa: true,
  ...CONFIGURACAO_AGENDA_PADRAO,
  fusoHorario: "America/Sao_Paulo",
  lembretesMinutos: [...CONFIGURACAO_AGENDA_PADRAO.lembretesMinutos],
  bloqueios: [],
  atividades: [],
};
const props = { agenda, aplicar: async () => null, pendente: null };

describe("configuração da Agenda em seções", () => {
  it("a área Agenda tem a operação e, ao lado, Atividades, Regras, Bloqueios e Lembretes", () => {
    assert.deepEqual(SECOES_AGENDA.map((secao) => secao.id), ["agenda", "fila", "atividades", "regras", "bloqueios", "lembretes"]);
    const area = fonte("./area-agenda.tsx");
    // A operação continua inteira: Dia (hoje), Próximos (com Anteriores), Mês e "+ Agendar".
    for (const trecho of ['["dia", "Dia"]', '["proximos", "Próximos"]', '["mes", "Mês"]', '["anteriores", "Histórico"]', "data-agendar-cliente", "Bloquear horário"]) assert.ok(area.includes(trecho), trecho);
    assert.ok(area.includes("<ConfiguracaoAgenda parte={secao}") && /<ServicosDaAgenda\s+\{\.\.\.props\}/.test(area));
    assert.ok(!area.includes("aoConfigurar"), "nada de mandar a pessoa para o Perfil para configurar a agenda");
  });

  it("Regras: antecedência, janela, horários de início, intervalo, cancelamento e fuso — sem lembretes nem bloqueios", () => {
    const html = texto(renderToStaticMarkup(createElement(SecaoRegrasAgenda, props)));
    for (const trecho of ["Antecedência mínima", "Aceitar marcação até", "Horários de início", "Intervalo entre atendimentos", "Cliente pode cancelar ou reagendar", "Fuso horário"]) assert.ok(html.includes(trecho), trecho);
    assert.ok(!html.includes("Novo bloqueio") && !html.includes("O Jaaa lembra o cliente"));
    // Os horários de atendimento são das atividades: aqui só o resumo.
    assert.ok(html.includes("Horários de atendimento"));
  });

  it("Lembretes e Bloqueios: cada um sozinho, com o que já existia", () => {
    const lembretes = renderToStaticMarkup(createElement(SecaoLembretesAgenda, props));
    assert.ok(lembretes.includes('data-lembrete="1440"') && lembretes.includes('data-lembrete="60"'));
    const bloqueios = texto(renderToStaticMarkup(createElement(SecaoBloqueios, props)));
    for (const trecho of ["Novo bloqueio", "Dia inteiro", "Só um horário", "Motivo (opcional, só você vê)"]) assert.ok(bloqueios.includes(trecho), trecho);
  });

  it("16 + 17. regras, fuso e bloqueios usam a agenda da identidade (`/agenda/...`), lida UMA vez pela área", () => {
    const area = fonte("./area-agenda.tsx");
    assert.ok(area.includes("useAgendaDaIdentidade()"));
    assert.ok(!fonte("./configuracao-agenda.tsx").includes("usePerfilProfissionalDoDono"), "configuração não depende do Perfil Profissional");
    const api = fonte("../lib/api-agenda.ts");
    for (const trecho of ['requisitarApi(`/agenda${caminho}`', 'mutar("/configuracao", "PATCH", entrada)', 'mutar("/preferencias", "PATCH", { fusoHorario })', 'mutar("/bloqueios", "POST", entrada)', "mutar(`/bloqueios/${id}`, \"DELETE\")", 'requisitarApi(`/agenda/dia', "requisitarApi(`/agenda/mes"])
      assert.ok(api.includes(trecho), trecho);
    const secoes = fonte("../../profissional/components/secao-agenda.tsx");
    assert.ok(secoes.includes("salvarRegrasDaAgenda(entrada)") && secoes.includes("salvarFusoDaAgenda(evento.target.value)") && secoes.includes("adicionarBloqueio(lido.entrada)"));
    assert.ok(!secoes.includes("api-perfil-profissional"), "nenhuma seção grava pelo Perfil Profissional");
  });
});

describe("área Profissional", () => {
  const area = fonte("../../profissional/components/area-perfil-profissional.tsx");

  it("seções: visão geral, atividades, onde atende, como encontram — e nada de regras da agenda", () => {
    for (const trecho of ["<VisaoGeral", "<SecaoAtividades", "<SecaoBase", "<SecaoAreas", "<OportunidadesOutrasRegioes", "<SecaoPalavrasChave"]) assert.ok(area.includes(trecho), trecho);
    assert.ok(!area.includes("<SecaoRegrasAgenda") && !area.includes("<SecaoBloqueios") && !area.includes("<SecaoLembretesAgenda"));
  });

  it("o nome antigo `etapaInicial` (até 'agenda') continua aceito e cai na seção que substituiu a etapa", () => {
    assert.match(area, /agenda: "geral"/);
    assert.match(area, /base: "atendimento"/);
    assert.match(area, /etapaInicial \? SECAO_DA_ETAPA_ANTIGA\[etapaInicial\]/);
  });

  it("no app: Perfil leva à área Profissional e à Agenda; os horários da Agenda ficam na aba Atividades dela", () => {
    const app = fonte("../../../components/navegacao/app-jaa.tsx");
    assert.ok(app.includes('aoAbrirProfissional={() => abrir("profissional")}'));
    assert.match(app, /abrir\("agenda"\);\s*if \(recemAtivada\) \{\s*setSecaoAgendaPedida\("atividades"\);/);
    assert.ok(fonte("./area-agenda.tsx").includes('aoIrParaAtividades={() => setSecao("atividades")}'));
    // "Regras da agenda" (na atividade) abre a Agenda já em Regras.
    assert.match(app, /aoAbrirRegrasAgenda: \(\) => \{\s*abrir\("agenda"\);\s*setSecaoAgendaPedida\("regras"\);/);
    // Sem perfil ainda, a área abre quando pedida (é lá que o perfil nasce, pela rota real).
    assert.ok(app.includes('areaPedida === "profissional"'));
  });
});

describe("Fase 1.1 — Profissional: Visão geral, Atividades e a pesquisa de atividade", () => {
  const area = fonte("../../profissional/components/area-perfil-profissional.tsx");
  const atividades = fonte("../../profissional/components/secao-atividades.tsx");
  const horarios = fonte("../../profissional/components/editor-horarios.tsx");
  const servicos = fonte("../../profissional/components/servicos-oferecidos.tsx");

  it("Visão geral: só o Perfil Profissional — sem bloco Agenda (Agenda é outra área) e sem card global de Horários", () => {
    const visao = area.slice(area.indexOf("function VisaoGeral("), area.indexOf("function GrupoDestinos("));
    for (const destino of ['titulo="Atividades"', 'titulo="Área de atendimento"', 'titulo="Como encontram você"', 'titulo="Sua base"']) assert.ok(visao.includes(destino), destino);
    assert.ok(!/titulo="Agenda"/.test(visao) && !visao.includes("Abrir Agenda") && !visao.includes("resumoAgenda"), "nada de Agenda na Visão geral");
    assert.ok(!/titulo="Horários"/.test(visao), "horários são por atividade");
    // As atividades mostram o resumo dos horários delas (descoberta), sem virar um bloco à parte.
    assert.match(visao, /resumoHorarios\(atividade\.periodos\)\[0\]/);
    assert.ok(visao.includes("<PreviaPublica"));
  });

  it("a pesquisa de atividade (catálogo real, até 5 sugestões) continua acessível por 'Nova atividade' — também na lista vazia", () => {
    assert.ok(atividades.includes("<PesquisaAtividade catalogo={doCatalogo}"));
    assert.ok(atividades.includes("data-nova-atividade") && atividades.includes("onClick={() => setEscolhendo(true)}"));
    // Na lista vazia o mesmo botão é a ação do estado vazio; com 3 atividades ele fica à vista, desabilitado, com a explicação.
    assert.ok(atividades.includes("acao={novaAtividade}") && atividades.includes("disabled={cheio || pendente !== null}"));
    assert.ok(atividades.includes("data-limite-atividades"));
    const pesquisa = fonte("../../profissional/components/pesquisa-atividade.tsx");
    assert.ok(pesquisa.includes("pesquisarAtividades(texto.trim())") && pesquisa.includes("ESPERA_PESQUISA_ATIVIDADE_MS"), "debounce e API de sempre");
  });

  it("cartão da atividade: serviços ativos, especialidades, horários, 'Aceita agendamento' e atalhos Serviços/Horários", () => {
    for (const trecho of ["resumoServicosAtivos(atividade.servicosOferecidos)", "resumoHorarios(atividade.periodos)", 'rotulo="Aceita agendamento"', 'data-abrir-aba="servicos"', 'data-abrir-aba="horarios"', "<LinhaSituacao"])
      assert.ok(atividades.includes(trecho), trecho);
  });

  it("detalhe da atividade: voltar, ⋯ Remover, cartão do agendamento e abas Serviços · Horários · Detalhes (montadas: rascunho nunca se perde)", () => {
    for (const trecho of ["<IconeVoltar", 'rotulo: "Remover atividade"', 'rotulo="Permitir agendamento"', "data-regras-da-atividade", "ABAS_ATIVIDADE.map", 'hidden: aba !== id'])
      assert.ok(atividades.includes(trecho), trecho);
    // Serviços, horários e especialidades continuam POR atividade, cada um com a sua persistência.
    assert.match(atividades, /painel\("servicos"\)\}>\{bloco\("servicos", <ServicosOferecidos atividade=\{atividade\}/);
    assert.match(atividades, /bloco\("horarios", <EditorHorarios[^>]*atividade=\{atividade\}[^>]*sempreEditando/);
    assert.match(atividades, /bloco\(\s*"escolhas"/);
  });

  it("serviços da atividade: novo, editar, ordem, ativo/inativo e a prévia do Agendar com os dados reais", () => {
    for (const trecho of ["data-novo-servico", "Subir ${servico.nome}", "Descer ${servico.nome}", "Editar ${servico.nome}", "operacoes.editarServico(atividade.id, servico.id, { ativo })", "operacoes.excluirServico(", "data-previa-servicos"])
      assert.ok(servicos.includes(trecho), trecho);
  });

  it("horários: UMA ação 'Copiar horários', vários períodos, dia fechado e a barra que diz se está salvo", () => {
    assert.equal(horarios.match(/data-copiar-horarios/g)?.length, 1);
    for (const trecho of ["Adicionar período", "Fechado", "Alterações ainda não salvas", "Horários salvos", "operacoes.salvarHorarios(atividade.id, { periodos: periodosDaGrade(grade) })"]) assert.ok(horarios.includes(trecho), trecho);
  });
});
