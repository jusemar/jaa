import type { Banco } from "@jaa/banco";
import {
  TERMO_BUSCA_TAMANHO_MINIMO,
  agendaPublicaSchema,
  diasDisponiveisServicoSchema,
  disponibilidadeServicoSchema,
  localizarEnderecoPesquisaEntradaSchema,
  type ErroApi,
  type RespostaIntencoesProfissionais,
  type SugestaoLocalizacao,
} from "@jaa/contratos";
import type { FastifyInstance, FastifyReply } from "fastify";
import * as z from "zod";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAtuante, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import type { GeocodificadorEndereco } from "../../enderecos/lib/geocodificador.js";
import { buscarProfissionais, resolverIntencoesProfissionais } from "../casos-de-uso/buscar-profissionais.js";
import { consultarDiasDisponiveis, consultarDisponibilidade, obterAgendaPublica } from "../casos-de-uso/consultar-disponibilidade.js";

function responder(resposta: FastifyReply, status: number, erro: ErroApi) {
  return resposta.code(status).send(erro);
}

/**
 * BUSCA DE PROFISSIONAIS para qualquer identidade autenticada (não exige empresa nem perfil
 * profissional). Quem pesquisa vem da SESSÃO; o local da pesquisa é só parâmetro da consulta e nada
 * aqui grava endereço, ponto ou "base". A própria pessoa nunca aparece no resultado.
 */
export function registrarRotasBuscaProfissionais(
  servidor: FastifyInstance,
  dependencias: { banco: Banco; autenticacao: Autenticacao; geocodificador: GeocodificadorEndereco },
) {
  const preHandler = exigirIdentidadeAtuante(dependencias);
  const { banco, geocodificador } = dependencias;

  // Texto → intenções estruturadas (dicionário de termos, nunca os perfis).
  servidor.get("/profissionais/intencoes", { preHandler }, async (requisicao) => {
    const consulta = z.object({ termo: z.string().max(80).optional() }).safeParse(requisicao.query);
    const termo = consulta.success ? (consulta.data.termo ?? "").trim() : "";
    const resposta: RespostaIntencoesProfissionais = {
      intencoes: termo.length < TERMO_BUSCA_TAMANHO_MINIMO || termo.startsWith("@") ? [] : await resolverIntencoesProfissionais(banco, termo),
    };
    return resposta;
  });

  servidor.get("/profissionais/busca", { preHandler }, async (requisicao, resposta) => {
    const { identidadePessoalId } = obterIdentidadeExigida(requisicao);
    const resultado = await buscarProfissionais(banco, identidadePessoalId, requisicao.query);
    if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    if (resultado.tipo === "intencao-invalida") return responder(resposta, 404, { codigo: "ATIVIDADE_NAO_ENCONTRADA", mensagem: "Atividade não encontrada." });
    return resultado.pagina;
  });

  /*
   * AGENDA DE UM PROFISSIONAL — PÚBLICA e só leitura (sem sessão, como o catálogo de empresa): quem abre o
   * perfil, inclusive visitante sem conta, escolhe serviço, data e horário; conta só será exigida para
   * CONFIRMAR o agendamento. Pelo id da IDENTIDADE pública — o mesmo da busca —, nunca pelo id do perfil.
   * A projeção é a pública (`agendaPublicaSchema`/`disponibilidadeServicoSchema`, estritas): grade,
   * bloqueios, motivos, regras e base pesam no cálculo, mas nunca saem daqui. Sem perfil ativo = 404.
   * Pendente antes de abrir ao público em escala: rate limit específico e cache (como o catálogo).
   */
  servidor.get("/profissionais/:identidadeId/agenda", async (requisicao, resposta) => {
    const parametros = z.object({ identidadeId: z.uuid() }).safeParse(requisicao.params);
    const agenda = parametros.success ? await obterAgendaPublica(banco, parametros.data.identidadeId) : null;
    if (!agenda) return responder(resposta, 404, { codigo: "AGENDA_NAO_ENCONTRADA", mensagem: "Agenda não encontrada." });
    // Schemas ESTRITOS: um campo a mais vira erro aqui, nunca dado privado na resposta pública.
    return agendaPublicaSchema.parse(agenda);
  });

  // Horários livres de UM serviço numa data LOCAL do profissional (?data=AAAA-MM-DD).
  servidor.get("/profissionais/:identidadeId/agenda/servicos/:servicoId/disponibilidade", async (requisicao, resposta) => {
    const parametros = z.object({ identidadeId: z.uuid(), servicoId: z.uuid() }).safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 404, { codigo: "SERVICO_OFERECIDO_NAO_ENCONTRADO", mensagem: "Serviço não encontrado." });
    const resultado = await consultarDisponibilidade(banco, parametros.data.identidadeId, parametros.data.servicoId, requisicao.query);
    if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    if (resultado.tipo === "servico-nao-encontrado") return responder(resposta, 404, { codigo: "SERVICO_OFERECIDO_NAO_ENCONTRADO", mensagem: "Serviço não encontrado." });
    // Muda a cada agendamento, cancelamento ou bloqueio: nenhum cache guarda a resposta.
    resposta.header("cache-control", "no-store");
    return disponibilidadeServicoSchema.parse(resultado.disponibilidade);
  });

  // Dias do MÊS com pelo menos um horário para o serviço (?mes=AAAA-MM): o calendário pergunta uma vez por mês.
  servidor.get("/profissionais/:identidadeId/agenda/servicos/:servicoId/dias", async (requisicao, resposta) => {
    const parametros = z.object({ identidadeId: z.uuid(), servicoId: z.uuid() }).safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 404, { codigo: "SERVICO_OFERECIDO_NAO_ENCONTRADO", mensagem: "Serviço não encontrado." });
    const resultado = await consultarDiasDisponiveis(banco, parametros.data.identidadeId, parametros.data.servicoId, requisicao.query);
    if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    if (resultado.tipo === "servico-nao-encontrado") return responder(resposta, 404, { codigo: "SERVICO_OFERECIDO_NAO_ENCONTRADO", mensagem: "Serviço não encontrado." });
    resposta.header("cache-control", "no-store");
    return diasDisponiveisServicoSchema.parse(resultado.dias);
  });

  // Endereço digitado → palpite para ABRIR o mapa. Não grava nada; o ponto só vale depois de confirmado.
  servidor.post("/profissionais/busca/localizar-endereco", { preHandler }, async (requisicao, resposta) => {
    const entrada = localizarEnderecoPesquisaEntradaSchema.safeParse(requisicao.body);
    if (!entrada.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: entrada.error.issues[0]?.message ?? "Endereço inválido." });
    const sugestao: SugestaoLocalizacao = {
      disponivel: geocodificador.disponivel,
      coordenadas: geocodificador.disponivel ? await geocodificador.sugerir(entrada.data) : null,
    };
    return sugestao;
  });
}
