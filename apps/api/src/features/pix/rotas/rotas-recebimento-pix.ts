import type { Banco } from "@jaa/banco";
import { definirRecebimentoPixEntradaSchema, type ErroApi } from "@jaa/contratos";
import type { FastifyInstance, FastifyReply } from "fastify";
import * as z from "zod";
import { consumirLimiteDeUso } from "../../../lib/limite-de-uso.js";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAutenticada, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import type { PixDireto } from "../../pedidos/lib/pix-direto.js";
import { consultarRecebimentoPix, definirRecebimentoPix, removerRecebimentoPixAutorizado } from "../casos-de-uso/recebimento-pix.js";

const parametrosEmpresaSchema = z.object({ empresaId: z.uuid() });

/*
 * Trocar a chave é trocar para onde vai o dinheiro dos clientes: poucas alterações por hora bastam para
 * quem corrige um engano e limitam o estrago de uma sessão roubada.
 */
const LIMITE_ALTERACOES_POR_EMPRESA = { janelaSegundos: 3600, maximo: 10 };

const EMPRESA_NAO_ENCONTRADA: ErroApi = { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." };

function responder(resposta: FastifyReply, status: number, erro: ErroApi) {
  return resposta.code(status).send(erro);
}

/**
 * RECEBIMENTO PIX da empresa (Perfil → Recursos, na Compra Rápida). A chave nunca vai a log; o corpo
 * só sai para quem tem a permissão. Sem acesso e inexistente respondem igual (404).
 */
export function registrarRotasRecebimentoPix(servidor: FastifyInstance, dependencias: { banco: Banco; autenticacao: Autenticacao; pixDireto: PixDireto }) {
  const { banco } = dependencias;
  const preHandler = exigirIdentidadeAutenticada(dependencias);

  servidor.get("/empresas/:empresaId/recebimento-pix", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Empresa inválida." });
    const situacao = await consultarRecebimentoPix(banco, dependencias.pixDireto, usuarioId, parametros.data.empresaId);
    return situacao ?? responder(resposta, 404, EMPRESA_NAO_ENCONTRADA);
  });

  servidor.put("/empresas/:empresaId/recebimento-pix", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Empresa inválida." });
    const entrada = definirRecebimentoPixEntradaSchema.safeParse(requisicao.body);
    if (!entrada.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: entrada.error.issues[0]?.message ?? "Dados inválidos." });

    // Por conta E empresa: quem não tem acesso gasta só a própria cota, nunca a da empresa.
    const limite = await consumirLimiteDeUso(banco, `recebimento-pix:${usuarioId}:${parametros.data.empresaId}`, LIMITE_ALTERACOES_POR_EMPRESA);
    if (!limite.permitido) {
      return resposta
        .header("retry-after", String(limite.tenteNovamenteEmSegundos))
        .code(429)
        .send({ codigo: "LIMITE_DE_TENTATIVAS_ATINGIDO", mensagem: "Muitas alterações da chave Pix em pouco tempo. Aguarde um pouco." } satisfies ErroApi);
    }

    const recebimento = await definirRecebimentoPix(banco, usuarioId, parametros.data.empresaId, entrada.data);
    return recebimento ?? responder(resposta, 404, EMPRESA_NAO_ENCONTRADA);
  });

  servidor.delete("/empresas/:empresaId/recebimento-pix", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Empresa inválida." });
    // Remover também é alteração (fecha a Compra Rápida): mesma cota de gravar.
    const limite = await consumirLimiteDeUso(banco, `recebimento-pix:${usuarioId}:${parametros.data.empresaId}`, LIMITE_ALTERACOES_POR_EMPRESA);
    if (!limite.permitido) {
      return resposta
        .header("retry-after", String(limite.tenteNovamenteEmSegundos))
        .code(429)
        .send({ codigo: "LIMITE_DE_TENTATIVAS_ATINGIDO", mensagem: "Muitas alterações da chave Pix em pouco tempo. Aguarde um pouco." } satisfies ErroApi);
    }
    if (!(await removerRecebimentoPixAutorizado(banco, usuarioId, parametros.data.empresaId))) return responder(resposta, 404, EMPRESA_NAO_ENCONTRADA);
    return { removido: true };
  });
}
