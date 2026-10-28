import type { Banco } from "@jaa/banco";
import { paginaNotificacoesSchema, type ErroApi } from "@jaa/contratos";
import type { FastifyInstance } from "fastify";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAtuante, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { listarNotificacoesDaIdentidade, marcarNotificacoesLidas } from "../casos-de-uso/notificacoes.js";

/**
 * NOTIFICAÇÕES DO JAAA da identidade atuante. Exige conta (visitante = CONTA_NECESSARIA pelo preHandler).
 * - `GET /notificacoes?antesDe=`: as mais novas primeiro, com o número de não lidas;
 * - `POST /notificacoes/lidas` `{ ids? }`: marca como lidas (sem ids = todas).
 */
export function registrarRotasNotificacoes(servidor: FastifyInstance, dependencias: { banco: Banco; autenticacao: Autenticacao }) {
  const preHandler = exigirIdentidadeAtuante(dependencias);

  servidor.get("/notificacoes", { preHandler }, async (requisicao, resposta) => {
    const { identidadeId } = obterIdentidadeExigida(requisicao);
    const resultado = await listarNotificacoesDaIdentidade(dependencias.banco, identidadeId, requisicao.query);
    if (resultado.tipo === "dados-invalidos") {
      const erro: ErroApi = { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem };
      return resposta.code(400).send(erro);
    }
    return paginaNotificacoesSchema.parse(resultado.pagina);
  });

  servidor.post("/notificacoes/lidas", { preHandler }, async (requisicao, resposta) => {
    const { identidadeId } = obterIdentidadeExigida(requisicao);
    const resultado = await marcarNotificacoesLidas(dependencias.banco, identidadeId, requisicao.body);
    if (resultado.tipo === "dados-invalidos") {
      const erro: ErroApi = { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem };
      return resposta.code(400).send(erro);
    }
    return { naoLidas: resultado.naoLidas };
  });
}
