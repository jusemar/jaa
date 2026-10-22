import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { CONFIGURACAO_AGENDA_PADRAO, type AgendaDaIdentidade, type AtividadeDaAgenda } from "@jaa/contratos";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OPERACOES_DO_PERFIL } from "../../profissional/lib/api-perfil-profissional.ts";
import { buscarAgendaPublica, buscarDiasComHorario, buscarHorarios, buscarHorariosDoProfissional } from "../../agendar/lib/api-agendar.ts";
import { OPERACOES_DA_AGENDA, ativarAgenda, criarAtividade, desativarAgenda, editarAtividade, removerAtividade } from "../lib/api-agenda.ts";
import { AtividadesDaAgenda, EdicaoAtividade } from "./atividades-da-agenda.tsx";
import { ConfiguracaoAgenda, TEXTO_DESATIVAR_AGENDA } from "./configuracao-agenda.tsx";
import { CartaoEntradaAgenda } from "./entrada-agenda.tsx";

/*
 * AGENDA PESSOAL INDEPENDENTE (5C2B) na Web: o card no Perfil, a área Agenda com Atividades (livres e
 * do Perfil Profissional), a configuração pela agenda da identidade e a descoberta do "Agendar" no
 * Mensageiro — uma agenda só, com ou sem Perfil Profissional.
 */
const fonte = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");
const texto = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const nada = () => undefined;

const atividade = (id: string, nome: string, origem: AtividadeDaAgenda["origem"]): AtividadeDaAgenda => ({ id, nome, origem, periodos: [], permiteAgendamento: true, servicosOferecidos: [] });
const LIVRE = atividade("aaaaaaaa-0000-4000-8000-0000000000a1", "Aulas particulares", "livre");
const CATALOGO = atividade("aaaaaaaa-0000-4000-8000-0000000000a2", "Eletricista", "catalogo");
const agendaCom = (atividades: AtividadeDaAgenda[], ativa = true): AgendaDaIdentidade => ({
  id: "aaaaaaaa-0000-4000-8000-000000000001",
  identidadeId: "aaaaaaaa-0000-4000-8000-000000000002",
  ativa,
  ...CONFIGURACAO_AGENDA_PADRAO,
  fusoHorario: "America/Sao_Paulo",
  lembretesMinutos: [...CONFIGURACAO_AGENDA_PADRAO.lembretesMinutos],
  bloqueios: [],
  atividades,
});
const props = (agenda: AgendaDaIdentidade) => ({ agenda, aplicar: async () => null, pendente: null });

// Cada chamada da API, como saiu (caminho e método), sem servidor de verdade.
const fetchOriginal = globalThis.fetch;
function gravarChamadas() {
  const chamadas: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    chamadas.push(`${init?.method ?? "GET"} ${new URL(String(url)).pathname}`);
    return new Response(JSON.stringify({ agenda: null }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return chamadas;
}
afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

describe("1–3. card Agenda no Perfil pessoal", () => {
  it("sem agenda: título Agenda, texto curto e 'Ativar Agenda' — sem profissão, empresa, plano ou cobrança", () => {
    const html = texto(renderToStaticMarkup(createElement(CartaoEntradaAgenda, { estado: "sem-agenda", aoAtivar: nada, aoAbrir: nada, aoDesativar: nada })));
    for (const trecho of ["Agenda", "Organize seus horários e receba agendamentos diretamente pelo Jaaa.", "Ativar Agenda"]) assert.ok(html.includes(trecho), trecho);
    for (const proibido of ["Perfil Profissional", "profiss", "empresa", "plano", "cobrança", "Abrir Agenda"]) assert.ok(!html.toLowerCase().includes(proibido.toLowerCase()), proibido);
  });

  it("ativa: status 'Ativa' e 'Abrir Agenda'; desativada: 'Desativada' e 'Reativar Agenda'", () => {
    const ativa = texto(renderToStaticMarkup(createElement(CartaoEntradaAgenda, { estado: "ativa", aoAtivar: nada, aoAbrir: nada, aoDesativar: nada })));
    assert.ok(ativa.includes("Ativa") && ativa.includes("Abrir Agenda") && !ativa.includes("Ativar Agenda"));
    const desativada = texto(renderToStaticMarkup(createElement(CartaoEntradaAgenda, { estado: "desativada", aoAtivar: nada, aoAbrir: nada, aoDesativar: nada })));
    assert.ok(desativada.includes("Desativada") && desativada.includes("Reativar Agenda"));
  });

  it("o card mora na aba Agenda do Perfil DA IDENTIDADE atuante (pessoa ou empresa; cada uma a sua)", () => {
    const perfil = fonte("../../perfil/components/area-perfil.tsx");
    assert.ok(perfil.includes('{aba === "agenda" && <EntradaAgenda'));
  });

  it("4. ativar chama POST /agenda/ativar e abre a área pronta para a primeira atividade", async () => {
    const chamadas = gravarChamadas();
    await ativarAgenda();
    await desativarAgenda();
    assert.deepEqual(chamadas, ["POST /agenda/ativar", "POST /agenda/desativar"]);
    const entrada = fonte("./entrada-agenda.tsx");
    assert.match(entrada, /await ativarAgenda\(\)[\s\S]*aoAbrir\(\(resposta\.dados\.agenda\?\.atividades\.length \?\? 0\) === 0\)/);
    // No app: a área aparece já (antes das capacidades relidas) e abre em Atividades.
    const app = fonte("../../../components/navegacao/app-jaa.tsx");
    assert.ok(app.includes('agenda: comAgendaPossivel && (temAgenda || areaPedida === "agenda")'));
    assert.match(app, /setSecaoAgendaPedida\("atividades"\);\s*setAgendaRecemAtivada\(true\);/);
  });
});

describe("7. a área Agenda abre sem Perfil Profissional", () => {
  it("lê só a agenda da identidade; nada de 'Sem Perfil Profissional'", () => {
    const area = fonte("./area-agenda.tsx");
    assert.ok(area.includes("useAgendaDaIdentidade()"));
    for (const arquivo of ["./area-agenda.tsx", "./configuracao-agenda.tsx", "./atividades-da-agenda.tsx"]) {
      const codigo = fonte(arquivo);
      assert.ok(!codigo.includes("usePerfilProfissionalDoDono") && !codigo.includes("Sem Perfil Profissional"), arquivo);
    }
  });

  it("estados vazios: 'Sua Agenda está pronta' (recém-ativada) e 'Crie sua primeira atividade', ambos com 'Criar atividade'", () => {
    const pronta = texto(renderToStaticMarkup(createElement(AtividadesDaAgenda, { ...props(agendaCom([])), recemAtivada: true })));
    assert.ok(pronta.includes("Sua Agenda está pronta") && pronta.includes("Crie sua primeira atividade para começar a receber agendamentos.") && pronta.includes("Criar atividade"));
    const vazia = texto(renderToStaticMarkup(createElement(AtividadesDaAgenda, props(agendaCom([])))));
    assert.ok(vazia.includes("Crie sua primeira atividade") && vazia.includes("Defina o que você oferece, os horários e os serviços disponíveis."));
  });
});

describe("8–14. Atividades da agenda", () => {
  it("lista todas, com o selo 'Perfil profissional' só na do catálogo; 'Nova atividade' disponível", () => {
    const html = renderToStaticMarkup(createElement(AtividadesDaAgenda, props(agendaCom([LIVRE, CATALOGO]))));
    const linhas = texto(html);
    assert.ok(linhas.includes("Aulas particulares") && linhas.includes("Eletricista") && html.includes("data-nova-atividade"));
    assert.equal(linhas.match(/Perfil profissional/g)?.length, 1);
    assert.ok(linhas.includes("defina os horários"), "sem horários: dito claramente");
  });

  it("8 + 9. criar pede só o nome (POST /agenda/atividades) e renomear usa PATCH /agenda/atividades/:id", async () => {
    const chamadas = gravarChamadas();
    await criarAtividade("Aulas particulares");
    await editarAtividade(LIVRE.id, { nome: "Mentoria" });
    await editarAtividade(LIVRE.id, { permiteAgendamento: false });
    await removerAtividade(LIVRE.id);
    assert.deepEqual(chamadas, ["POST /agenda/atividades", `PATCH /agenda/atividades/${LIVRE.id}`, `PATCH /agenda/atividades/${LIVRE.id}`, `DELETE /agenda/atividades/${LIVRE.id}`]);
    const componente = fonte("./atividades-da-agenda.tsx");
    assert.ok(componente.includes('placeholder="Ex.: Aulas particulares, Consultoria, Mentoria"'));
    // Criada, abre para configurar.
    assert.ok(componente.includes("setAberta(nova.atividades.find((atividade) => !antes.has(atividade.id))?.id ?? null)"));
  });

  it("livre: renomear, permitir agendamento, horários, serviços e remover", () => {
    const html = texto(renderToStaticMarkup(createElement(EdicaoAtividade, { atividade: LIVRE, aplicar: async () => null, pendente: null })));
    for (const trecho of ["Nome da atividade", "Permitir agendamento", "Horários", "Ainda sem horários", "Remover atividade"]) assert.ok(html.includes(trecho), trecho);
  });

  it("13 + 14. do Perfil Profissional: identificada; nome não editável e sem 'Remover' — a UI não oferece o que o servidor recusaria", () => {
    const html = texto(renderToStaticMarkup(createElement(EdicaoAtividade, { atividade: CATALOGO, aplicar: async () => null, pendente: null })));
    assert.ok(!html.includes("Nome da atividade") && !html.includes("Remover atividade") && !html.includes("Salvar nome"));
    assert.ok(html.includes("Permitir agendamento") && html.includes("Horários"), "horários, serviços e agendamento continuam ajustáveis");
  });

  it("10 + 11. horários e serviços: os MESMOS componentes, pela porta da agenda ou do perfil", async () => {
    const chamadas = gravarChamadas();
    const servico = { nome: "Aula", duracao: 60, unidadeDuracao: "minutos", preco: null } as never;
    for (const operacoes of [OPERACOES_DA_AGENDA, OPERACOES_DO_PERFIL]) {
      await operacoes.salvarHorarios("a1", { periodos: [] });
      await operacoes.adicionarServico("a1", servico);
      await operacoes.editarServico("a1", "s1", { ativo: false });
      await operacoes.excluirServico("a1", "s1");
      await operacoes.ordenarServicos("a1", ["s1"]);
    }
    assert.deepEqual(chamadas, [
      "PUT /agenda/atividades/a1/horarios",
      "POST /agenda/atividades/a1/servicos",
      "PATCH /agenda/atividades/a1/servicos/s1",
      "DELETE /agenda/atividades/a1/servicos/s1",
      "PUT /agenda/atividades/a1/servicos/ordem",
      "PUT /profissional/perfil/atividades/a1/horarios",
      "POST /profissional/perfil/atividades/a1/servicos",
      "PATCH /profissional/perfil/atividades/a1/servicos/s1",
      "DELETE /profissional/perfil/atividades/a1/servicos/s1",
      "PUT /profissional/perfil/atividades/a1/servicos/ordem",
    ]);
    const agenda = fonte("./atividades-da-agenda.tsx");
    const perfil = fonte("../../profissional/components/secao-atividades.tsx");
    assert.ok(agenda.includes("<EditorHorarios") && agenda.includes("operacoes={OPERACOES_DA_AGENDA}") && agenda.includes("<ServicosOferecidos"));
    assert.ok(perfil.includes("operacoes={OPERACOES_DO_PERFIL}"), "o Perfil Profissional continua com tudo");
  });

  it("erros chegam como a mensagem do servidor (em português), nunca o código", () => {
    const hook = fonte("../hooks/use-agenda-da-identidade.ts");
    assert.ok(hook.includes("resposta.mensagem") && !hook.includes("resposta.codigo"));
  });
});

describe("15–17. desativar sem perder nada", () => {
  it("'Desativar Agenda' fica nas Regras, com a confirmação combinada; desativada, o botão some", () => {
    assert.equal(TEXTO_DESATIVAR_AGENDA, "Novos agendamentos deixarão de ficar disponíveis. Seus compromissos e histórico serão mantidos.");
    const ativa = renderToStaticMarkup(createElement(ConfiguracaoAgenda, { parte: "regras", erroAcao: null, ...props(agendaCom([LIVRE])) }));
    assert.ok(ativa.includes("data-desativar-agenda"));
    const desativada = renderToStaticMarkup(createElement(ConfiguracaoAgenda, { parte: "regras", erroAcao: null, ...props(agendaCom([LIVRE], false)) }));
    assert.ok(!desativada.includes("data-desativar-agenda"));
  });

  it("desativada: aviso discreto com 'Reativar Agenda' e as seções continuam (histórico, próximos, configuração)", () => {
    const area = fonte("./area-agenda.tsx");
    for (const trecho of ["Agenda desativada", "Novos agendamentos não estão disponíveis.", "Reativar Agenda", "data-agenda-desativada"]) assert.ok(area.includes(trecho), trecho);
    // As seções não dependem de a agenda estar ativa; só o "+ Agendar" (cliente novo) some.
    assert.ok(area.includes("agenda.ativa && (") && area.includes('<AbasAgenda rotulo="Seções da Agenda"'));
  });
});

describe("18–20. Mensageiro: um 'Agendar' para agenda pura e profissional", () => {
  it("a descoberta pergunta pela agenda da IDENTIDADE (/identidades/:id/agenda), e o fluxo usa as mesmas rotas", async () => {
    const chamadas = gravarChamadas();
    await buscarAgendaPublica("i1");
    await buscarHorarios("i1", "s1", "2026-10-22");
    await buscarDiasComHorario("i1", "s1", "2026-10");
    await buscarHorariosDoProfissional("s1", "2026-10-22");
    assert.deepEqual(chamadas, ["GET /identidades/i1/agenda", "GET /identidades/i1/agenda/servicos/s1/disponibilidade", "GET /identidades/i1/agenda/servicos/s1/dias", "GET /agenda/servicos/s1/disponibilidade"]);
  });

  it("escondido (não desabilitado) sem agenda, desativada, sem serviço ou 404; e quando quem age é empresa (empresa não é cliente)", () => {
    const hook = fonte("../../agendar/hooks/use-tem-agenda.ts");
    assert.ok(hook.includes("resposta.ok && resposta.dados.servicos.length > 0"));
    assert.ok(hook.includes("return identidadeId !== null && tem?.id === identidadeId && tem.tem;"), "até a resposta chegar: escondido, sem piscar");
    const conversa = fonte("../../conversas/components/conversa-tecnica.tsx");
    assert.ok(conversa.includes('useTemAgenda(tipoIdentidade === "pessoal" ? conversa.outraIdentidade.identidadeId : null)'));
  });

  it("a conversa abre o MESMO fluxo de agendar (FluxoAgendar), sem fluxo paralelo", () => {
    const fluxo = fonte("../../agendar/components/fluxo-agendar.tsx");
    assert.ok(fluxo.includes("buscarAgendaPublica(profissional.identidadeId)"));
  });
});
