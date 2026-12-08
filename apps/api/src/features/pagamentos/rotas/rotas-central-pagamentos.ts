import type { Banco } from "@jaa/banco";
import type { ErroApi } from "@jaa/contratos";
import type { FastifyInstance } from "fastify";
import * as z from "zod";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAutenticada, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { consultarCentralPagamentos } from "../casos-de-uso/central-pagamentos.js";
import type { RegistroProvedoresPagamento } from "../registro-provedores.js";

const parametrosEmpresaSchema = z.object({ empresaId: z.uuid() });

const EMPRESA_NAO_ENCONTRADA: ErroApi = { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." };

/**
 * CENTRAL DE PAGAMENTOS (Perfil → Recursos). Só leitura nesta etapa: configurar cada provedor continua nas
 * rotas dele (o Pix direto em `/empresas/:empresaId/recebimento-pix`). Sem acesso e inexistente = 404.
 */
export function registrarRotasCentralPagamentos(
  servidor: FastifyInstance,
  dependencias: { banco: Banco; autenticacao: Autenticacao; provedoresPagamento: RegistroProvedoresPagamento },
) {
  const preHandler = exigirIdentidadeAutenticada(dependencias);

  servidor.get("/empresas/:empresaId/pagamentos/provedores", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    if (!parametros.success) return resposta.code(400).send({ codigo: "DADOS_INVALIDOS", mensagem: "Empresa inválida." } satisfies ErroApi);
    const central = await consultarCentralPagamentos(dependencias, usuarioId, parametros.data.empresaId);
    return central ?? resposta.code(404).send(EMPRESA_NAO_ENCONTRADA);
  });
}
