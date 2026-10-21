import type { Banco } from "@jaa/banco";
import { agendaDoDiaSchema, agendamentoSchema, detalheAgendamentoSchema, resumoMesAgendaSchema, diasDisponiveisServicoSchema, diasParaReagendarSchema, disponibilidadeServicoSchema, listaAgendamentosPaginadaSchema, listaAgendamentosSchema, type ErroApi, type PapelNoAgendamento } from "@jaa/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import * as z from "zod";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import { exigirIdentidadeAtuante, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { agendaDoDia, resumoDoMes } from "../casos-de-uso/agenda-do-profissional.js";
import { agendarClienteComoProfissional, confirmarAgendamento, type ResultadoConfirmarAgendamento } from "../casos-de-uso/confirmar-agendamento.js";
import { consultarDiasDisponiveis, consultarDisponibilidade } from "../../profissionais/casos-de-uso/consultar-disponibilidade.js";
import {
  cancelarAgendamento,
  diasParaReagendar,
  encerrarAgendamento,
  horariosParaReagendar,
  listarAgendamentos,
  obterAgendamento,
  reagendarAgendamento,
  type ResultadoGestao,
} from "../casos-de-uso/gerir-agendamento.js";

function responder(resposta: FastifyReply, status: number, erro: ErroApi) {
  return resposta.code(status).send(erro);
}

const parametrosAgendamento = z.object({ agendamentoId: z.uuid() });

// Erro de regra → resposta HTTP; sucesso → o detalhe (agendamento + histórico) do lado de quem pediu.
function concluir(resposta: FastifyReply, resultado: ResultadoGestao | Exclude<Awaited<ReturnType<typeof horariosParaReagendar>>, { tipo: "ok" }> | Exclude<Awaited<ReturnType<typeof diasParaReagendar>>, { tipo: "ok" }>) {
  switch (resultado.tipo) {
    case "ok":
      return detalheAgendamentoSchema.parse(resultado.detalhe);
    case "nao-encontrado":
      return responder(resposta, 404, { codigo: "AGENDAMENTO_NAO_ENCONTRADO", mensagem: "Agendamento não encontrado." });
    case "transicao-invalida":
      return responder(resposta, 409, { codigo: "TRANSICAO_DE_AGENDAMENTO_INVALIDA", mensagem: "Este agendamento não permite mais essa ação." });
    case "prazo-encerrado":
      return responder(resposta, 409, { codigo: "PRAZO_ALTERACAO_AGENDAMENTO_ENCERRADO", mensagem: "O prazo para cancelar ou reagendar este agendamento já terminou." });
    case "ainda-nao-comecou":
      return responder(resposta, 409, { codigo: "AGENDAMENTO_AINDA_NAO_COMECOU", mensagem: "Só depois do horário marcado." });
    case "horario-indisponivel":
      return responder(resposta, 409, { codigo: "HORARIO_INDISPONIVEL", mensagem: resultado.mensagem ?? "Esse horário não está mais disponível. Escolha outro." });
    case "dados-invalidos":
      return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
  }
}

/**
 * AGENDAMENTOS. Ver serviços e horários é público (`/profissionais/:id/agenda...`); o resto exige conta
 * (visitante = CONTA_NECESSARIA pelo preHandler, sem `permitirVisitante`).
 *
 * Dois LADOS, duas famílias de rotas — o papel vem da ROTA, a identidade da SESSÃO:
 * - `/agendamentos...`: o CLIENTE (identidade atuante) vê os seus, cancela e reagenda;
 * - `/profissional/agendamentos...`: o PROFISSIONAL (identidade pessoal dona do perfil) vê os recebidos,
 *   cancela, reagenda, conclui e marca não comparecimento.
 * Agendamento de outra pessoa = 404 (indistinguível de inexistente).
 */
export function registrarRotasAgendamentos(servidor: FastifyInstance, dependencias: { banco: Banco; autenticacao: Autenticacao; eventosMensagens: CanalEventosMensagens }) {
  const preHandler = exigirIdentidadeAtuante(dependencias);
  const { banco } = dependencias;
  // O card do agendamento na conversa é publicado pelo mesmo canal das mensagens.
  const comCard = { banco, eventosMensagens: dependencias.eventosMensagens };

  // Lado da requisição. Profissional: só a identidade PESSOAL (o perfil profissional é da pessoa).
  function lado(requisicao: FastifyRequest, resposta: FastifyReply, papel: PapelNoAgendamento): { papel: PapelNoAgendamento; identidadeId: string } | null {
    const contexto = obterIdentidadeExigida(requisicao);
    if (papel === "profissional" && contexto.tipoIdentidade !== "pessoal") {
      responder(resposta, 403, { codigo: "IDENTIDADE_NAO_AUTORIZADA", mensagem: "Os agendamentos recebidos são do seu perfil profissional pessoal." });
      return null;
    }
    return { papel, identidadeId: contexto.identidadeId };
  }

  function idDoAgendamento(requisicao: FastifyRequest, resposta: FastifyReply): string | null {
    const lidos = parametrosAgendamento.safeParse(requisicao.params);
    if (lidos.success) return lidos.data.agendamentoId;
    responder(resposta, 404, { codigo: "AGENDAMENTO_NAO_ENCONTRADO", mensagem: "Agendamento não encontrado." });
    return null;
  }

  /* ---------- Confirmar (cliente) ---------- */

  servidor.post("/agendamentos", { preHandler }, async (requisicao, resposta) => {
    const { identidadeId, usuarioId, tipoIdentidade } = obterIdentidadeExigida(requisicao);
    // Marcar horário é da PESSOA (é ela quem acompanha em "Seus agendamentos"); agindo como empresa, não.
    if (tipoIdentidade !== "pessoal") return responder(resposta, 403, { codigo: "IDENTIDADE_NAO_AUTORIZADA", mensagem: "Para agendar, use sua conta pessoal." });
    return responderConfirmacao(resposta, await confirmarAgendamento(comCard, identidadeId, requisicao.body, { operadorUsuarioId: usuarioId }));
  });

  // Criado → 201; repetição da mesma tentativa → 200; recusa → erro de regra. Igual para quem marca.
  function responderConfirmacao(resposta: FastifyReply, resultado: ResultadoConfirmarAgendamento) {
    switch (resultado.tipo) {
      case "criado":
        return resposta.code(201).send(agendamentoSchema.parse(resultado.agendamento));
      case "ja-existente":
        return agendamentoSchema.parse(resultado.agendamento);
      case "dados-invalidos":
        return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
      case "servico-nao-encontrado":
        return responder(resposta, 404, { codigo: "SERVICO_OFERECIDO_NAO_ENCONTRADO", mensagem: "Serviço não encontrado." });
      case "horario-indisponivel":
        return responder(resposta, 409, { codigo: "HORARIO_INDISPONIVEL", mensagem: "Esse horário não está mais disponível. Escolha outro." });
      case "id-cliente-reutilizado":
        return responder(resposta, 409, { codigo: "ID_CLIENTE_REUTILIZADO", mensagem: "Essa confirmação já foi usada com outros dados." });
      case "comunicacao-bloqueada":
        return responder(resposta, 403, { codigo: "COMUNICACAO_BLOQUEADA", mensagem: "Não é possível agendar com esta pessoa." });
      case "cliente-nao-encontrado":
        return responder(resposta, 404, { codigo: "IDENTIDADE_NAO_ENCONTRADA", mensagem: "Cliente não encontrado. Ele precisa ter conta no Jaaa." });
    }
  }

  /*
   * O PROFISSIONAL agenda um cliente direto na própria Agenda (combinou com ele) — só a identidade
   * PESSOAL dona do perfil. Horários pelas regras de quem administra a Agenda: sem a antecedência
   * mínima (ela é para o cliente marcar online), com todo o resto.
   */
  servidor.post("/profissional/agendamentos", { preHandler }, async (requisicao, resposta) => {
    const quem = lado(requisicao, resposta, "profissional");
    if (!quem) return resposta;
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    return responderConfirmacao(resposta, await agendarClienteComoProfissional(comCard, quem.identidadeId, requisicao.body, { operadorUsuarioId: usuarioId }));
  });

  servidor.get("/profissional/agenda/servicos/:servicoId/disponibilidade", { preHandler }, async (requisicao, resposta) => {
    const quem = lado(requisicao, resposta, "profissional");
    if (!quem) return resposta;
    const servico = z.object({ servicoId: z.uuid() }).safeParse(requisicao.params);
    if (!servico.success) return responder(resposta, 404, { codigo: "SERVICO_OFERECIDO_NAO_ENCONTRADO", mensagem: "Serviço não encontrado." });
    const resultado = await consultarDisponibilidade(banco, quem.identidadeId, servico.data.servicoId, requisicao.query, new Date(), "profissional");
    if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    if (resultado.tipo === "servico-nao-encontrado") return responder(resposta, 404, { codigo: "SERVICO_OFERECIDO_NAO_ENCONTRADO", mensagem: "Serviço não encontrado." });
    resposta.header("cache-control", "no-store");
    return disponibilidadeServicoSchema.parse(resultado.disponibilidade);
  });

  // Dias do mês com horário, pelas regras do profissional (como os horários acima).
  servidor.get("/profissional/agenda/servicos/:servicoId/dias", { preHandler }, async (requisicao, resposta) => {
    const quem = lado(requisicao, resposta, "profissional");
    if (!quem) return resposta;
    const servico = z.object({ servicoId: z.uuid() }).safeParse(requisicao.params);
    if (!servico.success) return responder(resposta, 404, { codigo: "SERVICO_OFERECIDO_NAO_ENCONTRADO", mensagem: "Serviço não encontrado." });
    const resultado = await consultarDiasDisponiveis(banco, quem.identidadeId, servico.data.servicoId, requisicao.query, new Date(), "profissional");
    if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    if (resultado.tipo === "servico-nao-encontrado") return responder(resposta, 404, { codigo: "SERVICO_OFERECIDO_NAO_ENCONTRADO", mensagem: "Serviço não encontrado." });
    resposta.header("cache-control", "no-store");
    return diasDisponiveisServicoSchema.parse(resultado.dias);
  });

  /* ---------- Rotas de cada lado ---------- */

  for (const [prefixo, papel] of [
    ["/agendamentos", "cliente"],
    ["/profissional/agendamentos", "profissional"],
  ] as const) {
    servidor.get(prefixo, { preHandler }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, papel);
      if (!quem) return resposta;
      const resultado = await listarAgendamentos(banco, quem, requisicao.query);
      if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
      // Com `porPagina` vem o total (lista paginada); sem ele, exatamente a resposta de sempre.
      return "total" in resultado.lista ? listaAgendamentosPaginadaSchema.parse(resultado.lista) : listaAgendamentosSchema.parse(resultado.lista);
    });

    servidor.get(`${prefixo}/:agendamentoId`, { preHandler }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, papel);
      const id = quem && idDoAgendamento(requisicao, resposta);
      if (!quem || !id) return resposta;
      return concluir(resposta, await obterAgendamento(banco, quem, id));
    });

    // Horários para reagendar numa data (?data=AAAA-MM-DD): mesma duração, sem o próprio agendamento.
    servidor.get(`${prefixo}/:agendamentoId/horarios`, { preHandler }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, papel);
      const id = quem && idDoAgendamento(requisicao, resposta);
      if (!quem || !id) return resposta;
      const resultado = await horariosParaReagendar(banco, quem, id, requisicao.query);
      if (resultado.tipo !== "ok") return concluir(resposta, resultado);
      resposta.header("cache-control", "no-store");
      return disponibilidadeServicoSchema.parse(resultado.disponibilidade);
    });

    // Dias para reagendar num mês (?mes=AAAA-MM): o calendário, com as mesmas regras dos horários acima.
    servidor.get(`${prefixo}/:agendamentoId/dias`, { preHandler }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, papel);
      const id = quem && idDoAgendamento(requisicao, resposta);
      if (!quem || !id) return resposta;
      const resultado = await diasParaReagendar(banco, quem, id, requisicao.query);
      if (resultado.tipo !== "ok") return concluir(resposta, resultado);
      resposta.header("cache-control", "no-store");
      return diasParaReagendarSchema.parse(resultado.dias);
    });

    servidor.post(`${prefixo}/:agendamentoId/cancelar`, { preHandler }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, papel);
      const id = quem && idDoAgendamento(requisicao, resposta);
      if (!quem || !id) return resposta;
      return concluir(resposta, await cancelarAgendamento(comCard, quem, id));
    });

    servidor.post(`${prefixo}/:agendamentoId/reagendar`, { preHandler }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, papel);
      const id = quem && idDoAgendamento(requisicao, resposta);
      if (!quem || !id) return resposta;
      return concluir(resposta, await reagendarAgendamento(comCard, quem, id, requisicao.body));
    });
  }

  /* ---------- Só o profissional ---------- */

  // Área "Agenda": um dia (agendamentos + bloqueios; sem ?data = hoje no fuso do perfil) e o mês (calendário).
  for (const [caminho, consultar, schema] of [
    ["/profissional/agenda/dia", agendaDoDia, agendaDoDiaSchema],
    ["/profissional/agenda/mes", resumoDoMes, resumoMesAgendaSchema],
  ] as const) {
    servidor.get(caminho, { preHandler }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, "profissional");
      if (!quem) return resposta;
      const resultado = await consultar(banco, quem.identidadeId, requisicao.query);
      if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
      if (resultado.tipo === "sem-perfil") return responder(resposta, 404, { codigo: "AGENDA_NAO_ENCONTRADA", mensagem: "Você ainda não tem perfil profissional." });
      return schema.parse("agenda" in resultado ? resultado.agenda : resultado.resumo);
    });
  }

  for (const [caminho, final] of [
    ["concluir", "concluido"],
    ["nao-compareceu", "nao_compareceu"],
  ] as const) {
    servidor.post(`/profissional/agendamentos/:agendamentoId/${caminho}`, { preHandler }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, "profissional");
      const id = quem && idDoAgendamento(requisicao, resposta);
      if (!quem || !id) return resposta;
      return concluir(resposta, await encerrarAgendamento(comCard, quem.identidadeId, id, final));
    });
  }
}
