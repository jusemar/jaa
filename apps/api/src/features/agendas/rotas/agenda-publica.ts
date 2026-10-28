import type { Banco } from "@jaa/banco";
import { agendaPublicaSchema, diasDisponiveisServicoSchema, disponibilidadeServicoSchema, type AgendaPublica, type ErroApi } from "@jaa/contratos";
import type { FastifyInstance, FastifyReply } from "fastify";
import * as z from "zod";
import { consultarDiasDisponiveis, consultarDisponibilidade } from "../../profissionais/casos-de-uso/consultar-disponibilidade.js";

function responder(resposta: FastifyReply, status: number, erro: ErroApi) {
  return resposta.code(status).send(erro);
}

/*
 * AGENDA PÚBLICA — só leitura e sem sessão (inclusive visitante): a agenda, os horários de UM serviço numa
 * data LOCAL (?data=) e os dias do mês com horário (?mes=). Conta só é exigida para CONFIRMAR. Pelo id da
 * IDENTIDADE pública, nunca pelo da agenda ou do perfil. Projeção pública e estrita: grade, bloqueios,
 * motivos e regras pesam no cálculo, mas nunca saem daqui. A MESMA para as duas portas:
 * - `/profissionais/:identidadeId/agenda` (a de sempre): só com Perfil Profissional ATIVO;
 * - `/identidades/:identidadeId/agenda`: só com a AGENDA ativa e algum serviço agendável (sem perfil).
 * Pendente antes de abrir ao público em escala: rate limit específico e cache (como o catálogo).
 */
export function registrarRotasAgendaPublica(
  servidor: FastifyInstance,
  banco: Banco,
  porta: { base: string; obterAgenda: (banco: Banco, identidadeId: string) => Promise<AgendaPublica | null>; aberta: (banco: Banco, identidadeId: string) => Promise<boolean> },
) {
  const naoEncontrado = (resposta: FastifyReply) => responder(resposta, 404, { codigo: "SERVICO_OFERECIDO_NAO_ENCONTRADO", mensagem: "Serviço não encontrado." });

  servidor.get(porta.base, async (requisicao, resposta) => {
    const parametros = z.object({ identidadeId: z.uuid() }).safeParse(requisicao.params);
    const agenda = parametros.success ? await porta.obterAgenda(banco, parametros.data.identidadeId) : null;
    if (!agenda) return responder(resposta, 404, { codigo: "AGENDA_NAO_ENCONTRADA", mensagem: "Agenda não encontrada." });
    // Schemas ESTRITOS: um campo a mais vira erro aqui, nunca dado privado na resposta pública.
    return agendaPublicaSchema.parse(agenda);
  });

  servidor.get(`${porta.base}/servicos/:servicoId/disponibilidade`, async (requisicao, resposta) => {
    const parametros = z.object({ identidadeId: z.uuid(), servicoId: z.uuid() }).safeParse(requisicao.params);
    if (!parametros.success || !(await porta.aberta(banco, parametros.data.identidadeId))) return naoEncontrado(resposta);
    const resultado = await consultarDisponibilidade(banco, parametros.data.identidadeId, parametros.data.servicoId, requisicao.query);
    if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    if (resultado.tipo === "servico-nao-encontrado") return naoEncontrado(resposta);
    // Muda a cada agendamento, cancelamento ou bloqueio: nenhum cache guarda a resposta.
    resposta.header("cache-control", "no-store");
    return disponibilidadeServicoSchema.parse(resultado.disponibilidade);
  });

  servidor.get(`${porta.base}/servicos/:servicoId/dias`, async (requisicao, resposta) => {
    const parametros = z.object({ identidadeId: z.uuid(), servicoId: z.uuid() }).safeParse(requisicao.params);
    if (!parametros.success || !(await porta.aberta(banco, parametros.data.identidadeId))) return naoEncontrado(resposta);
    const resultado = await consultarDiasDisponiveis(banco, parametros.data.identidadeId, parametros.data.servicoId, requisicao.query);
    if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    if (resultado.tipo === "servico-nao-encontrado") return naoEncontrado(resposta);
    resposta.header("cache-control", "no-store");
    return diasDisponiveisServicoSchema.parse(resultado.dias);
  });
}
