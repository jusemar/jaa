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
type Detalhes = Parameters<typeof AgendamentoNaConversaApresentacao>[0]["detalhes"];
const card = (status?: StatusAgendamento, detalhes: Detalhes = { estado: "fechado" }, extra: Partial<ResumoAgendamentoNaConversa> = {}) =>
  renderToStaticMarkup(createElement(AgendamentoNaConversaApresentacao, { resumo: { ...resumo(status), ...extra }, contraparte: "Barbearia Top", detalhes, aoAlternarDetalhes: () => {}, aoAbrir: () => {} }));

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
  it("confirmado: título, contraparte, serviço, data com dia da semana, hora, duração e valor; só 'Mais detalhes'", () => {
    const html = card();
    const conteudo = texto(html);
    assert.match(conteudo, /Agendamento confirmado Barbearia Top/);
    assert.match(conteudo, /Corte/);
    assert.match(conteudo, /20\/10\/2026 Terça-feira/);
    assert.match(conteudo, /10h00 1 hora/);
    assert.match(conteudo, /Valor do serviço R\$ 40,00/);
    assert.equal((html.match(/<button/g) ?? []).length, 1);
    assert.match(html, /data-mais-detalhes[^>]*aria-expanded="false"/);
    assert.doesNotMatch(conteudo, /Ver agendamento|Reagendar|Cancelar|Comiss/);
  });

  it("detalhes expandem NO card (com 'Abrir agendamento' deste id); concluído só diz 'Pagamento registrado' com registro", () => {
    const aberto = card("confirmado", { estado: "aberto", linhas: [{ rotulo: "Profissional", valor: "Cláudia" }] });
    assert.match(texto(aberto), /Profissional Cláudia Abrir agendamento Menos detalhes/);
    assert.match(aberto, /aria-expanded="true"/);
    assert.doesNotMatch(texto(card("concluido")), /Pagamento registrado/);
    assert.match(texto(card("concluido", { estado: "fechado" }, { cobranca: { situacao: "pago", valorCentavos: 4000, descontoCentavos: 0 } })), /Pagamento registrado R\$ 40,00/);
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
