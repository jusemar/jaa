import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/*
 * AGENDA PESSOAL INDEPENDENTE (5C2B) no app — a mesma da Web, adaptada ao app: card no Perfil, aba
 * Agenda com Serviços (atividades livres e do Perfil Profissional como categorias), configuração pela agenda da identidade
 * (`/agenda/...`) e o "Agendar" da conversa pela agenda pública da identidade. Os componentes de
 * telas nativas não renderizam no Node: a conferência é pelo código-fonte (como nos outros testes do app).
 */
const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");

const api = ler("./api-agenda.ts");
const tela = ler("../components/tela-agenda.tsx");
const atividades = ler("../components/servicos-da-agenda.tsx");
const configuracao = ler("../components/configuracao-agenda.tsx");
const entrada = ler("../components/entrada-agenda.tsx");

describe("24–25. card Agenda no Perfil pessoal", () => {
  it("sem agenda 'Ativar Agenda'; ativa 'Ativa' + 'Abrir Agenda'; desativada 'Desativada' + 'Reativar Agenda' — sem falar de profissão, empresa ou plano", () => {
    for (const trecho of ['rotulo="Ativar Agenda"', 'rotulo="Abrir Agenda"', 'rotulo="Reativar Agenda"', '"Ativa" : "Desativada"', "Organize seus horários e receba agendamentos diretamente pelo Jaaa."])
      assert.ok(entrada.includes(trecho), trecho);
    const visivel = entrada.slice(entrada.indexOf("export function CartaoEntradaAgenda"));
    for (const proibido of ["Perfil Profissional", "profissão", "empresa", "plano", "cobrança"]) assert.ok(!visivel.includes(proibido), proibido);
  });

  it("no Perfil da identidade ATUANTE (pessoa ou empresa, cada uma a sua; na empresa, na aba Agenda)", () => {
    assert.ok(ler("../../perfil/components/tela-perfil.tsx").includes('{mostra("agenda") && <EntradaAgenda />}'));
  });

  it("26. ativar: POST /agenda/ativar, relê o contexto e abre a aba já pronta para a primeira atividade", () => {
    assert.ok(api.includes('export const ativarAgenda = () => mutar("/ativar", "POST")') && api.includes("requisitarApi(`/agenda${caminho}`"));
    assert.match(entrada, /await ativarAgenda\(\)[\s\S]*void recarregar\(\);\s*\/\/[^\n]*\n\s*if \(primeiraVez\) abrirArea\("agenda", \(resposta\.dados\.agenda\?\.atividades\.length \?\? 0\) === 0 \? \{ secao: "pronta" \} : \{\}\)/);
    // A aba aparece antes de o contexto relido chegar; "pronta" abre em Atividades com o estado vazio certo.
    assert.ok(ler("../../../app/(abas)/_layout.tsx").includes("agenda: comAgenda && (Boolean(navegacao.agenda) || agendaPedidaPor === ativa.identidadeId)"));
    assert.ok(ler("../../navegacao/components/tela-da-area.tsx").includes('secaoInicial={secao === "pronta" ? "atividades" : secaoDaAgenda(secao)} recemAtivada={secao === "pronta"}'));
  });
});

describe("27. a aba Agenda abre sem Perfil Profissional", () => {
  it("lê só a agenda da identidade; estados vazios combinados", () => {
    assert.ok(tela.includes("useAgendaDaIdentidade()"));
    for (const codigo of [tela, atividades, configuracao]) assert.ok(!codigo.includes("usePerfilProfissionalDoDono") && !codigo.includes("Sem Perfil Profissional"));
    for (const trecho of ["Sua Agenda está pronta", "Nenhum serviço cadastrado", "Serviços oferecidos", "Horários de atendimento", 'rotulo="Novo serviço"', "BackHandler"]) assert.ok(atividades.includes(trecho), trecho);
    assert.ok(tela.includes('titulo="Cadastre seu primeiro serviço"'), "a operação também convida, sem serviço");
  });
});

describe("28–31. Serviços (atividades como categorias)", () => {
  it("28. 'Novo serviço' usa as rotas de sempre, pela orquestração da regra copiada da Web", () => {
    assert.ok(api.includes('export const criarAtividade = (nome: string) => mutar("/atividades", "POST", { nome })'));
    assert.ok(atividades.includes("cadastrarServico(") && atividades.includes('from "../lib/servicos-da-agenda"'));
    assert.equal(ler("./servicos-da-agenda.ts").replace("o MESMO arquivo na Web", "").length, ler("../../../../../web/src/features/agenda/lib/servicos-da-agenda.ts").replace("o MESMO arquivo no Mobile", "").length, "cópia da Web");
  });

  it("29. livre: renomear e remover; do Perfil Profissional: selo, sem renomear e sem remover", () => {
    assert.ok(api.includes("mutar(`/atividades/${id}`, \"PATCH\", entrada)") && api.includes("mutar(`/atividades/${id}`, \"DELETE\")"));
    // Nome e remoção ficam em "Gerenciar grupos" (não na tela de horários): só no grupo livre; remover, só o vazio.
    const horarios = atividades.slice(atividades.indexOf("function ConfiguracaoCategoria"), atividades.indexOf("function GerenciarGrupos"));
    assert.ok(!horarios.includes("removerAtividade") && !horarios.includes("nomeAtividadeAgendaSchema"));
    const grupos = atividades.slice(atividades.indexOf("function GerenciarGrupos"));
    assert.ok(grupos.includes("{livre && (") && grupos.includes("motivoParaNaoRemover(atividade) === null"));
    assert.ok(atividades.includes('{atividade.origem === "catalogo" && <Selo rotulo="Perfil profissional" />}'));
  });

  it("30 + 31. horários pelo MESMO editor do Perfil Profissional, pela porta da agenda", () => {
    assert.ok(atividades.includes("<EditorHorarios") && atividades.includes("operacoes={OPERACOES_DA_AGENDA}"));
    for (const rota of ["mutar(`/atividades/${id}/horarios`, \"PUT\", entrada)", "mutar(`/atividades/${atividadeId}/servicos`, \"POST\", entrada)", "mutar(`/atividades/${atividadeId}/servicos/ordem`, \"PUT\", { ids })"])
      assert.ok(api.includes(rota), rota);
    const doPerfil = ler("../../profissional/components/etapa-atividades.tsx");
    assert.equal(doPerfil.match(/operacoes=\{OPERACOES_DO_PERFIL\}/g)?.length, 2);
    const servicos = ler("../../profissional/components/servicos-oferecidos.tsx");
    assert.ok(servicos.includes("operacoes.editarServico(") && !servicos.includes("api-perfil-profissional"));
  });

  it("'Permitir agendamento' pela agenda; erros mostram a mensagem do servidor, nunca o código", () => {
    assert.ok(atividades.includes("editarAtividade(atividade.id, { permiteAgendamento: ligado })"));
    const hook = ler("../hooks/use-agenda-da-identidade.ts");
    assert.ok(hook.includes("resposta.mensagem") && !hook.includes("resposta.codigo"));
  });
});

describe("32. regras, bloqueios e desativação pela agenda da identidade", () => {
  it("regras, fuso e bloqueios: /agenda/configuracao, /agenda/preferencias, /agenda/bloqueios", () => {
    for (const trecho of ['mutar("/configuracao", "PATCH", entrada)', 'mutar("/preferencias", "PATCH", { fusoHorario })', 'mutar("/bloqueios", "POST", entrada)', "requisitarApi(`/agenda/dia", "requisitarApi(`/agenda/mes"])
      assert.ok(api.includes(trecho), trecho);
    const secoes = ler("../../profissional/components/etapa-agenda.tsx");
    assert.ok(secoes.includes("salvarRegrasDaAgenda(entrada)") && secoes.includes("adicionarBloqueio(lido.entrada)") && !secoes.includes("api-perfil-profissional"));
  });

  it("desativar com a confirmação combinada; desativada, aviso + 'Reativar Agenda' e tudo continua acessível", () => {
    assert.ok(configuracao.includes('"Novos agendamentos deixarão de ficar disponíveis. Seus compromissos e histórico serão mantidos."'));
    assert.ok(configuracao.includes("{props.agenda.ativa && (") && configuracao.includes("desativarAgenda()"));
    for (const trecho of ["Agenda desativada", "Novos agendamentos não estão disponíveis.", 'rotulo="Reativar Agenda"']) assert.ok(tela.includes(trecho), trecho);
  });
});

describe("33–34. conversa: um 'Agendar' para agenda pura e profissional", () => {
  it("33. a descoberta e o fluxo usam a agenda pública da IDENTIDADE", () => {
    const agendar = ler("../../agendar/lib/api-agendar.ts");
    for (const trecho of ["requisitarApi(`/identidades/${identidadeId}/agenda`", "`/identidades/${identidadeId}/agenda/servicos/${servicoId}/disponibilidade", "`/identidades/${identidadeId}/agenda/servicos/${servicoId}/dias"])
      assert.ok(agendar.includes(trecho), trecho);
    assert.ok(!agendar.includes("/profissionais/") && !agendar.includes("/profissional/"));
    assert.ok(ler("../../agendar/components/fluxo-agendar.tsx").includes("buscarAgendaPublica("), "o MESMO fluxo de agendar");
  });

  it("34. escondido sem agenda/serviço/404 e agindo como empresa; 'agendar o outro' só com a MINHA agenda ativa", () => {
    const hook = ler("../../agendar/hooks/use-tem-agenda.ts");
    assert.ok(hook.includes("resposta.ok && resposta.dados.servicos.length > 0") && hook.includes("tem?.id === identidadeId && tem.tem"));
    const conversa = ler("../../conversas/components/tela-conversa.tsx");
    assert.ok(conversa.includes('useTemAgenda(tipoIdentidade === "pessoal" ? outro.identidadeId : null)'));
    assert.ok(conversa.includes("capacidadesDeNavegacao(capacidades, ativa.identidadeId).agendaAtiva") && !conversa.includes('"agenda_profissional"'));
  });
});
