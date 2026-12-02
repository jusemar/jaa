import type { Banco } from "@jaa/banco";
import { respostaAgendaDaIdentidadeSchema, type CodigoErroApi, type ErroApi } from "@jaa/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import * as z from "zod";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAtuante, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { exigirCapacidadeDaIdentidadeAtuante } from "../../empresas/lib/autorizacao-empresas.js";
import { obterAgendaPublicaDaIdentidade } from "../../profissionais/casos-de-uso/consultar-disponibilidade.js";
import { adicionarBloqueioAgenda, definirConfiguracaoAgenda, removerBloqueioAgenda } from "../../profissionais/casos-de-uso/gerir-agenda.js";
import { adicionarServicoOferecido, editarServicoOferecido, excluirServicoOferecido, ordenarServicosOferecidos } from "../../profissionais/casos-de-uso/gerir-oferta-profissional.js";
import { definirHorariosAtendimentoServico } from "../../profissionais/casos-de-uso/gerir-perfil-profissional.js";
import {
  ativarAgenda,
  criarAtividadeLivre,
  definirPreferenciasAgenda,
  desativarAgenda,
  editarAtividadeDaAgenda,
  lerAgendaDaIdentidade,
  removerAtividadeDaAgenda,
} from "../casos-de-uso/gerir-agenda-da-identidade.js";
import { buscarAgendaDaIdentidade } from "../repositorios/repositorio-agendas.js";
import { registrarRotasAgendaPublica } from "./agenda-publica.js";

/*
 * AGENDA DA IDENTIDADE — a porta SEM Perfil Profissional. Toda rota age sobre a agenda da identidade
 * ATUANTE (pessoal ou empresarial, cada uma com a SUA): nenhum id de agenda/identidade vem do cliente; ids de
 * atividade, serviço e bloqueio na URL são procurados DENTRO dessa agenda (de outra = 404). Toda mutação
 * devolve a agenda atualizada (visão da dona). Os agendamentos dela (dia, mês, listas, marcar, cancelar,
 * reagendar, concluir) estão em `/agenda/...` nas rotas de agendamentos — os mesmos de `/profissional/...`.
 * A pública por identidade (`/identidades/:identidadeId/agenda`) é a que o Mensageiro vai perguntar.
 */

const ERROS: Record<string, { status: number; codigo: CodigoErroApi; mensagem: string }> = {
  "agenda-nao-encontrada": { status: 404, codigo: "AGENDA_NAO_ENCONTRADA", mensagem: "Ative sua agenda primeiro." },
  "servico-nao-encontrado": { status: 404, codigo: "ATIVIDADE_NAO_ENCONTRADA", mensagem: "Atividade não encontrada." },
  "atividade-duplicada": { status: 409, codigo: "ATIVIDADE_DUPLICADA", mensagem: "Já existe uma atividade com esse nome na sua agenda." },
  "atividade-do-perfil": { status: 409, codigo: "ATIVIDADE_DO_PERFIL_PROFISSIONAL", mensagem: "Esta atividade é do seu Perfil Profissional: altere-a por lá." },
  "limite-atividades": { status: 409, codigo: "LIMITE_DE_ATIVIDADES_ATINGIDO", mensagem: "Máximo de 10 atividades próprias." },
  "atividade-com-agendamentos": { status: 409, codigo: "ATIVIDADE_COM_AGENDAMENTOS", mensagem: "Esta atividade tem serviços com agendamentos e não pode ser removida." },
  "atividade-em-uso": { status: 409, codigo: "ATIVIDADE_COM_AGENDAMENTOS", mensagem: "Esta atividade tem serviços em propostas de profissionais ou na fila de espera e não pode ser removida." },
  "servico-oferecido-nao-encontrado": { status: 404, codigo: "SERVICO_OFERECIDO_NAO_ENCONTRADO", mensagem: "Serviço não encontrado." },
  "servico-oferecido-duplicado": { status: 409, codigo: "SERVICO_OFERECIDO_DUPLICADO", mensagem: "Já existe um serviço com esse nome nesta atividade." },
  "limite-servicos-oferecidos": { status: 409, codigo: "LIMITE_DE_SERVICOS_OFERECIDOS_ATINGIDO", mensagem: "Máximo de 20 serviços por atividade." },
  "servico-com-agendamentos": { status: 409, codigo: "SERVICO_COM_AGENDAMENTOS", mensagem: "Este serviço já tem agendamentos. Desative-o em vez de excluir." },
  "servico-em-uso": { status: 409, codigo: "SERVICO_COM_AGENDAMENTOS", mensagem: "Este serviço está numa proposta de profissional ou na fila de espera. Desative-o em vez de excluir." },
  "bloqueio-nao-encontrado": { status: 404, codigo: "BLOQUEIO_AGENDA_NAO_ENCONTRADO", mensagem: "Bloqueio não encontrado." },
  "limite-bloqueios": { status: 409, codigo: "LIMITE_DE_BLOQUEIOS_ATINGIDO", mensagem: "Máximo de 100 bloqueios a partir de hoje." },
};

export const MENSAGEM_SEM_AGENDA = "Esta empresa não usa Serviços e agenda. Ative o recurso no Perfil da empresa.";

const parametrosAtividade = z.object({ atividadeId: z.uuid() });
const parametrosServico = z.object({ atividadeId: z.uuid(), servicoId: z.uuid() });
const parametrosBloqueio = z.object({ bloqueioId: z.uuid() });

function responder(resposta: FastifyReply, status: number, erro: ErroApi) {
  return resposta.code(status).send(erro);
}

export function registrarRotasAgenda(servidor: FastifyInstance, dependencias: { banco: Banco; autenticacao: Autenticacao }) {
  // Agindo como EMPRESA, ela precisa da capacidade `agenda` (a pessoa não tem capacidades de empresa).
  const preHandler = [exigirIdentidadeAtuante(dependencias), exigirCapacidadeDaIdentidadeAtuante(dependencias.banco, "agenda", MENSAGEM_SEM_AGENDA)];
  const { banco } = dependencias;

  /*
   * A agenda é da identidade ATUANTE — pessoal ou empresarial —, já validada pelo preHandler contra os
   * vínculos da conta (agir como uma empresa que a conta não opera = 403 antes de chegar aqui). Nenhum id
   * de dono vem do cliente: a agenda é sempre a DESTA identidade, e a de outra nunca é alcançável.
   */
  function identidadeDona(requisicao: FastifyRequest): string {
    return obterIdentidadeExigida(requisicao).identidadeId;
  }

  // Erro conhecido → resposta de erro; sucesso → a agenda atualizada.
  async function concluir(resposta: FastifyReply, identidadeId: string, resultado: { tipo: string; mensagem?: string }) {
    if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem ?? "Dados inválidos." });
    const erro = ERROS[resultado.tipo];
    if (erro) return responder(resposta, erro.status, { codigo: erro.codigo, mensagem: erro.mensagem });
    return respostaAgendaDaIdentidadeSchema.parse({ agenda: await lerAgendaDaIdentidade(banco, identidadeId) });
  }

  function parametros<T>(schema: z.ZodType<T>, requisicao: FastifyRequest, resposta: FastifyReply, erro: keyof typeof ERROS): T | null {
    const lidos = schema.safeParse(requisicao.params);
    if (lidos.success) return lidos.data;
    const conhecido = ERROS[erro];
    if (conhecido) responder(resposta, conhecido.status, { codigo: conhecido.codigo, mensagem: conhecido.mensagem });
    return null;
  }

  /* ---------- A agenda ---------- */

  servidor.get("/agenda", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    return respostaAgendaDaIdentidadeSchema.parse({ agenda: await lerAgendaDaIdentidade(banco, identidadeId) });
  });

  servidor.post("/agenda/ativar", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    return concluir(resposta, identidadeId, await ativarAgenda(banco, identidadeId));
  });

  servidor.post("/agenda/desativar", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    return concluir(resposta, identidadeId, await desativarAgenda(banco, identidadeId));
  });

  servidor.patch("/agenda/preferencias", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    return concluir(resposta, identidadeId, await definirPreferenciasAgenda(banco, identidadeId, requisicao.body));
  });

  servidor.patch("/agenda/configuracao", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    return concluir(resposta, identidadeId, await definirConfiguracaoAgenda(banco, identidadeId, requisicao.body, "agenda"));
  });

  servidor.post("/agenda/bloqueios", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    const resultado = await adicionarBloqueioAgenda(banco, identidadeId, requisicao.body, new Date(), "agenda");
    if (resultado.tipo === "bloqueado") resposta.code(201);
    return concluir(resposta, identidadeId, resultado);
  });

  servidor.delete("/agenda/bloqueios/:bloqueioId", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    const lidos = parametros(parametrosBloqueio, requisicao, resposta, "bloqueio-nao-encontrado");
    if (!lidos) return resposta;
    return concluir(resposta, identidadeId, await removerBloqueioAgenda(banco, identidadeId, lidos.bloqueioId, "agenda"));
  });

  /* ---------- Atividades (livres) e o que é delas ---------- */

  servidor.post("/agenda/atividades", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    const resultado = await criarAtividadeLivre(banco, identidadeId, requisicao.body);
    if (resultado.tipo === "criada") resposta.code(201);
    return concluir(resposta, identidadeId, resultado);
  });

  servidor.patch("/agenda/atividades/:atividadeId", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    const lidos = parametros(parametrosAtividade, requisicao, resposta, "servico-nao-encontrado");
    if (!lidos) return resposta;
    return concluir(resposta, identidadeId, await editarAtividadeDaAgenda(banco, identidadeId, lidos.atividadeId, requisicao.body));
  });

  servidor.delete("/agenda/atividades/:atividadeId", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    const lidos = parametros(parametrosAtividade, requisicao, resposta, "servico-nao-encontrado");
    if (!lidos) return resposta;
    return concluir(resposta, identidadeId, await removerAtividadeDaAgenda(banco, identidadeId, lidos.atividadeId));
  });

  servidor.put("/agenda/atividades/:atividadeId/horarios", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    const lidos = parametros(parametrosAtividade, requisicao, resposta, "servico-nao-encontrado");
    if (!lidos) return resposta;
    return concluir(resposta, identidadeId, await definirHorariosAtendimentoServico(banco, identidadeId, lidos.atividadeId, requisicao.body, "agenda"));
  });

  servidor.post("/agenda/atividades/:atividadeId/servicos", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    const lidos = parametros(parametrosAtividade, requisicao, resposta, "servico-nao-encontrado");
    if (!lidos) return resposta;
    const resultado = await adicionarServicoOferecido(banco, identidadeId, lidos.atividadeId, requisicao.body, "agenda");
    if (resultado.tipo === "adicionado") resposta.code(201);
    return concluir(resposta, identidadeId, resultado);
  });

  servidor.put("/agenda/atividades/:atividadeId/servicos/ordem", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    const lidos = parametros(parametrosAtividade, requisicao, resposta, "servico-nao-encontrado");
    if (!lidos) return resposta;
    return concluir(resposta, identidadeId, await ordenarServicosOferecidos(banco, identidadeId, lidos.atividadeId, requisicao.body, "agenda"));
  });

  servidor.patch("/agenda/atividades/:atividadeId/servicos/:servicoId", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    const lidos = parametros(parametrosServico, requisicao, resposta, "servico-oferecido-nao-encontrado");
    if (!lidos) return resposta;
    return concluir(resposta, identidadeId, await editarServicoOferecido(banco, identidadeId, lidos.atividadeId, lidos.servicoId, requisicao.body, "agenda"));
  });

  servidor.delete("/agenda/atividades/:atividadeId/servicos/:servicoId", { preHandler }, async (requisicao, resposta) => {
    const identidadeId = identidadeDona(requisicao);
    const lidos = parametros(parametrosServico, requisicao, resposta, "servico-oferecido-nao-encontrado");
    if (!lidos) return resposta;
    return concluir(resposta, identidadeId, await excluirServicoOferecido(banco, identidadeId, lidos.atividadeId, lidos.servicoId, "agenda"));
  });

  /* ---------- Pública, por identidade (sem Perfil Profissional) ---------- */

  registrarRotasAgendaPublica(servidor, banco, {
    base: "/identidades/:identidadeId/agenda",
    obterAgenda: (banco, identidadeId) => obterAgendaPublicaDaIdentidade(banco, identidadeId),
    aberta: async (banco, identidadeId) => Boolean((await buscarAgendaDaIdentidade(banco, identidadeId))?.ativa),
  });
}
