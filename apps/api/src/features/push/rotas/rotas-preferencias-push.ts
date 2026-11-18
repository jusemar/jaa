import type { Banco } from "@jaa/banco";
import { atualizarPreferenciasPushEntradaSchema, type ErroApi } from "@jaa/contratos";
import type { FastifyInstance } from "fastify";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAutenticada, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { lerPreferenciasPush, salvarPreferenciasPush } from "../repositorios/repositorio-preferencias-push.js";

/**
 * SOM DOS AVISOS NO CELULAR — da CONTA da sessão (como os dispositivos; nunca de um `usuarioId` do
 * corpo, nem da identidade selecionada). Visitante não tem push, então também não tem esta escolha.
 * - `GET /preferencias-push`: as escolhas atuais (padrão: som ligado nas duas categorias);
 * - `PATCH /preferencias-push` `{ somMensagens?, somAgendamentos? }`: muda só o que vier.
 */
export function registrarRotasPreferenciasPush(servidor: FastifyInstance, dependencias: { banco: Banco; autenticacao: Autenticacao }) {
  servidor.get("/preferencias-push", { preHandler: exigirIdentidadeAutenticada(dependencias) }, async (requisicao) => {
    return lerPreferenciasPush(dependencias.banco, obterIdentidadeExigida(requisicao).usuarioId);
  });

  servidor.patch("/preferencias-push", { preHandler: exigirIdentidadeAutenticada(dependencias) }, async (requisicao, resposta) => {
    const entrada = atualizarPreferenciasPushEntradaSchema.safeParse(requisicao.body);
    if (!entrada.success) {
      const erro: ErroApi = { codigo: "DADOS_INVALIDOS", mensagem: entrada.error.issues[0]?.message ?? "Dados inválidos." };
      return resposta.code(400).send(erro);
    }
    return salvarPreferenciasPush(dependencias.banco, obterIdentidadeExigida(requisicao).usuarioId, entrada.data);
  });
}
