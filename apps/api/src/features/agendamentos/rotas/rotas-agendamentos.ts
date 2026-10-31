import type { Banco } from "@jaa/banco";
import { AVISO_ENCAIXE_COM_RISCO, agendaDoDiaSchema, agendamentoSchema, detalheAgendamentoSchema, resumoMesAgendaSchema, diasDisponiveisServicoSchema, diasParaReagendarSchema, disponibilidadeServicoSchema, listaAgendamentosPaginadaSchema, listaAgendamentosSchema, type ErroApi, type PapelNoAgendamento } from "@jaa/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import * as z from "zod";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import { exigirIdentidadeAtuante, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { MENSAGEM_SEM_AGENDA } from "../../agendas/rotas/rotas-agenda.js";
import { exigirCapacidadeDaIdentidadeAtuante } from "../../empresas/lib/autorizacao-empresas.js";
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
    case "fora-da-janela":
      return responder(resposta, 409, { codigo: "FORA_DA_JANELA_DE_CHEGADA", mensagem: "Avise que chegou perto do horário do atendimento." });
    case "risco":
      return responder(resposta, 409, { codigo: "ENCAIXE_COM_RISCO", mensagem: AVISO_ENCAIXE_COM_RISCO });
    case "recusado":
      return responder(resposta, 409, { codigo: resultado.codigo, mensagem: resultado.mensagem });
  }
}

/**
 * AGENDAMENTOS. Ver serviços e horários é público (`/profissionais/:id/agenda...`); o resto exige conta
 * (visitante = CONTA_NECESSARIA pelo preHandler, sem `permitirVisitante`).
 *
 * Dois LADOS — o papel vem da ROTA, a identidade da SESSÃO:
 * - `/agendamentos...`: o CLIENTE (identidade atuante) vê os seus, cancela e reagenda;
 * - o DONO DA AGENDA (identidade pessoal; papel legado "profissional") vê os recebidos, marca, cancela,
 *   reagenda, conclui e marca não comparecimento. Por DUAS PORTAS, com os mesmos casos de uso:
 *   `/profissional/...` (as de sempre, do Perfil Profissional) e `/agenda/...` (agenda sem perfil).
 * Agendamento de outra pessoa = 404 (indistinguível de inexistente). Empresa ainda não tem agenda.
 */

/*
 * As portas do dono: a do Perfil Profissional (apps instalados; só a identidade PESSOAL, dona do perfil) e
 * a da agenda independente (a identidade ATUANTE, pessoal ou empresarial — cada uma com a sua agenda).
 * `naoPessoal`: a recusa de quem não é pessoa; null = a porta aceita qualquer identidade operável.
 */
const PORTAS_DO_DONO: ReadonlyArray<{ agendamentos: string; agenda: string; naoPessoal: string | null; semAgenda: string }> = [
  { agendamentos: "/profissional/agendamentos", agenda: "/profissional/agenda", naoPessoal: "Os agendamentos recebidos são do seu perfil profissional pessoal.", semAgenda: "Você ainda não tem perfil profissional." },
  { agendamentos: "/agenda/agendamentos", agenda: "/agenda", naoPessoal: null, semAgenda: "Ative sua agenda primeiro." },
];
export function registrarRotasAgendamentos(servidor: FastifyInstance, dependencias: { banco: Banco; autenticacao: Autenticacao; eventosMensagens: CanalEventosMensagens }) {
  const preHandler = exigirIdentidadeAtuante(dependencias);
  const { banco } = dependencias;
  // Dono pela porta da AGENDA agindo como empresa: a empresa precisa da capacidade `agenda`.
  const comAgendaHabilitada = [preHandler, exigirCapacidadeDaIdentidadeAtuante(banco, "agenda", MENSAGEM_SEM_AGENDA)];
  const doDono = (prefixo: string) => (prefixo === "/agenda" || prefixo.startsWith("/agenda/") ? comAgendaHabilitada : preHandler);
  // O card do agendamento na conversa é publicado pelo mesmo canal das mensagens.
  const comCard = { banco, eventosMensagens: dependencias.eventosMensagens };

  // Lado da requisição. Dono pela porta do perfil: só a identidade PESSOAL; pela da agenda: a atuante.
  function lado(requisicao: FastifyRequest, resposta: FastifyReply, papel: PapelNoAgendamento, naoPessoal: string | null): { papel: PapelNoAgendamento; identidadeId: string } | null {
    const contexto = obterIdentidadeExigida(requisicao);
    if (papel === "profissional" && naoPessoal !== null && contexto.tipoIdentidade !== "pessoal") {
      responder(resposta, 403, { codigo: "IDENTIDADE_NAO_AUTORIZADA", mensagem: naoPessoal });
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
   * O DONO agenda um cliente direto na própria Agenda (combinou com ele) — a identidade dona da agenda
   * (pela porta do perfil, só a pessoal). Horários pelas regras de quem administra a Agenda: sem a antecedência mínima (ela é para
   * o cliente marcar online), com todo o resto.
   */
  for (const porta of PORTAS_DO_DONO) {
    servidor.post(porta.agendamentos, { preHandler: doDono(porta.agenda) }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, "profissional", porta.naoPessoal);
      if (!quem) return resposta;
      const { usuarioId } = obterIdentidadeExigida(requisicao);
      return responderConfirmacao(resposta, await agendarClienteComoProfissional(comCard, quem.identidadeId, requisicao.body, { operadorUsuarioId: usuarioId }));
    });

    servidor.get(`${porta.agenda}/servicos/:servicoId/disponibilidade`, { preHandler: doDono(porta.agenda) }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, "profissional", porta.naoPessoal);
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
    servidor.get(`${porta.agenda}/servicos/:servicoId/dias`, { preHandler: doDono(porta.agenda) }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, "profissional", porta.naoPessoal);
      if (!quem) return resposta;
      const servico = z.object({ servicoId: z.uuid() }).safeParse(requisicao.params);
      if (!servico.success) return responder(resposta, 404, { codigo: "SERVICO_OFERECIDO_NAO_ENCONTRADO", mensagem: "Serviço não encontrado." });
      const resultado = await consultarDiasDisponiveis(banco, quem.identidadeId, servico.data.servicoId, requisicao.query, new Date(), "profissional");
      if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
      if (resultado.tipo === "servico-nao-encontrado") return responder(resposta, 404, { codigo: "SERVICO_OFERECIDO_NAO_ENCONTRADO", mensagem: "Serviço não encontrado." });
      resposta.header("cache-control", "no-store");
      return diasDisponiveisServicoSchema.parse(resultado.dias);
    });
  }

  /* ---------- Rotas de cada lado ---------- */

  for (const [prefixo, papel, naoPessoal] of [
    ["/agendamentos", "cliente", null],
    ...PORTAS_DO_DONO.map((porta) => [porta.agendamentos, "profissional", porta.naoPessoal] as const),
  ] as const) {
    servidor.get(prefixo, { preHandler: doDono(prefixo) }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, papel, naoPessoal);
      if (!quem) return resposta;
      const resultado = await listarAgendamentos(banco, quem, requisicao.query);
      if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
      // Com `porPagina` vem o total (lista paginada); sem ele, exatamente a resposta de sempre.
      return "total" in resultado.lista ? listaAgendamentosPaginadaSchema.parse(resultado.lista) : listaAgendamentosSchema.parse(resultado.lista);
    });

    servidor.get(`${prefixo}/:agendamentoId`, { preHandler: doDono(prefixo) }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, papel, naoPessoal);
      const id = quem && idDoAgendamento(requisicao, resposta);
      if (!quem || !id) return resposta;
      return concluir(resposta, await obterAgendamento(banco, quem, id));
    });

    // Horários para reagendar numa data (?data=AAAA-MM-DD): mesma duração, sem o próprio agendamento.
    servidor.get(`${prefixo}/:agendamentoId/horarios`, { preHandler: doDono(prefixo) }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, papel, naoPessoal);
      const id = quem && idDoAgendamento(requisicao, resposta);
      if (!quem || !id) return resposta;
      const resultado = await horariosParaReagendar(banco, quem, id, requisicao.query);
      if (resultado.tipo !== "ok") return concluir(resposta, resultado);
      resposta.header("cache-control", "no-store");
      return disponibilidadeServicoSchema.parse(resultado.disponibilidade);
    });

    // Dias para reagendar num mês (?mes=AAAA-MM): o calendário, com as mesmas regras dos horários acima.
    servidor.get(`${prefixo}/:agendamentoId/dias`, { preHandler: doDono(prefixo) }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, papel, naoPessoal);
      const id = quem && idDoAgendamento(requisicao, resposta);
      if (!quem || !id) return resposta;
      const resultado = await diasParaReagendar(banco, quem, id, requisicao.query);
      if (resultado.tipo !== "ok") return concluir(resposta, resultado);
      resposta.header("cache-control", "no-store");
      return diasParaReagendarSchema.parse(resultado.dias);
    });

    servidor.post(`${prefixo}/:agendamentoId/cancelar`, { preHandler: doDono(prefixo) }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, papel, naoPessoal);
      const id = quem && idDoAgendamento(requisicao, resposta);
      if (!quem || !id) return resposta;
      return concluir(resposta, await cancelarAgendamento(comCard, quem, id, new Date(), requisicao.body));
    });

    servidor.post(`${prefixo}/:agendamentoId/reagendar`, { preHandler: doDono(prefixo) }, async (requisicao, resposta) => {
      const quem = lado(requisicao, resposta, papel, naoPessoal);
      const id = quem && idDoAgendamento(requisicao, resposta);
      if (!quem || !id) return resposta;
      return concluir(resposta, await reagendarAgendamento(comCard, quem, id, requisicao.body));
    });
  }

  /* ---------- Só o dono da agenda ---------- */

  // Área "Agenda": um dia (agendamentos + bloqueios; sem ?data = hoje no fuso da agenda) e o mês (calendário).
  for (const porta of PORTAS_DO_DONO) {
    for (const [caminho, consultar, schema] of [
      [`${porta.agenda}/dia`, agendaDoDia, agendaDoDiaSchema],
      [`${porta.agenda}/mes`, resumoDoMes, resumoMesAgendaSchema],
    ] as const) {
      servidor.get(caminho, { preHandler: doDono(porta.agenda) }, async (requisicao, resposta) => {
        const quem = lado(requisicao, resposta, "profissional", porta.naoPessoal);
        if (!quem) return resposta;
        const resultado = await consultar(banco, quem.identidadeId, requisicao.query);
        if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
        if (resultado.tipo === "sem-agenda") return responder(resposta, 404, { codigo: "AGENDA_NAO_ENCONTRADA", mensagem: porta.semAgenda });
        return schema.parse("agenda" in resultado ? resultado.agenda : resultado.resumo);
      });
    }
  }

  for (const porta of PORTAS_DO_DONO) {
    for (const [caminho, final] of [
      ["concluir", "concluido"],
      ["nao-compareceu", "nao_compareceu"],
    ] as const) {
      servidor.post(`${porta.agendamentos}/:agendamentoId/${caminho}`, { preHandler: doDono(porta.agenda) }, async (requisicao, resposta) => {
        const quem = lado(requisicao, resposta, "profissional", porta.naoPessoal);
        const id = quem && idDoAgendamento(requisicao, resposta);
        if (!quem || !id) return resposta;
        return concluir(resposta, await encerrarAgendamento(comCard, quem, id, final, new Date(), { entrada: requisicao.body, operadorUsuarioId: obterIdentidadeExigida(requisicao).usuarioId }));
      });
    }
  }
}
