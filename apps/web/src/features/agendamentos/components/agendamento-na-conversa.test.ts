import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Mensagem, ResumoAgendamentoNaConversa, StatusAgendamento } from "@jaa/contratos";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BalaoMensagem } from "../../conversas/components/balao-mensagem.tsx";
import { AgendamentoNaConversaApresentacao } from "./agendamento-na-conversa.tsx";

// O card do agendamento na conversa, renderizado de verdade (sem navegador).

const CLIENTE = "eeeeeeee-0000-4000-8000-000000000000";
const PROFISSIONAL = "ffffffff-0000-4000-8000-000000000000";
const resumo = (status: StatusAgendamento = "confirmado"): ResumoAgendamentoNaConversa => ({
  id: "01a0a394-0000-7000-8000-00000000a9e0",
  status,
  clienteIdentidadeId: CLIENTE,
  servicoNome: "Corte",
  data: "2026-10-20",
  hora: "10:00",
  duracaoMinutos: 60,
  precoCentavos: 4000,
});
const texto = (marcacao: string) => marcacao.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ /g, " ");
const card = (status?: StatusAgendamento) => renderToStaticMarkup(createElement(AgendamentoNaConversaApresentacao, { resumo: resumo(status), aoVer: () => {} }));

const mensagem = (status: StatusAgendamento = "confirmado"): Mensagem => ({
  id: "01a0a394-0001-7000-8000-000000000000",
  conversaId: "aaaaaaaa-0000-4000-8000-000000000000",
  remetenteIdentidadeId: CLIENTE,
  tipo: "agendamento",
  conteudo: "",
  criadoEm: new Date().toISOString(),
  estado: "lida",
  mensagemRespondida: null,
  editadaEm: null,
  excluidaEm: null,
  pedido: null,
  agendamento: resumo(status),
  anexo: null,
});
const balao = (identidadeAtualId: string) =>
  renderToStaticMarkup(
    createElement(BalaoMensagem, { mensagem: mensagem(), identidadeAtualId, nomeRemetente: "Ana", menuAberto: true, aoResponder: () => {}, aoEditar: () => {}, aoCopiar: () => {}, aoExcluirParaMim: () => {}, aoExcluirParaTodos: () => {} }),
  );

describe("card do agendamento na conversa", () => {
  it("confirmado: título, serviço, quando, valor e UMA ação — Ver agendamento", () => {
    const html = card();
    const conteudo = texto(html);
    assert.match(conteudo, /Agendamento confirmado/);
    assert.match(conteudo, /Corte/);
    assert.match(conteudo, /20\/10 às 10:00/);
    assert.match(conteudo, /R\$ 40,00 · 1 h/);
    assert.equal((html.match(/<button/g) ?? []).length, 1);
    assert.match(html, /data-ver-agendamento/);
    assert.doesNotMatch(conteudo, /Reagendar|Cancelar|Concluído|Não compareceu/);
  });

  it("o título acompanha o status real; cancelado risca o horário", () => {
    assert.match(texto(card("cancelado")), /Agendamento cancelado/);
    assert.match(card("cancelado"), /line-through/);
    assert.match(texto(card("concluido")), /Atendimento concluído/);
    assert.match(texto(card("nao_compareceu")), /Não compareceu/);
    assert.doesNotMatch(card("confirmado"), /line-through/);
  });

  it("no balão: do lado de quem marcou, com hora; menu só com Responder e Apagar para mim", () => {
    const doCliente = balao(CLIENTE);
    assert.match(doCliente, /data-mensagem-de-agendamento/);
    assert.match(doCliente, /justify-end/);
    assert.match(doCliente, /data-rodape/);
    assert.match(doCliente, /data-acao-mensagem="responder"/);
    assert.match(doCliente, /data-acao-mensagem="apagar-para-mim"/);
    assert.doesNotMatch(doCliente, /data-acao-mensagem="(editar|copiar|apagar-para-todos)"/);
    const daProfissional = balao(PROFISSIONAL);
    assert.match(daProfissional, /justify-start/);
    assert.match(daProfissional, /data-card-agendamento/);
  });
});
