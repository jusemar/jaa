import type { ErroApi } from "@jaa/contratos";
import type { FastifyInstance } from "fastify";
import * as z from "zod";
import { consumirLimiteDeUso } from "../../../lib/limite-de-uso.js";
import { descreverErroSeguro } from "../../../lib/erro-seguro.js";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAutenticada, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { autorizarEmpresa } from "../../empresas/lib/autorizacao-empresas.js";
import { conciliarCobrancaMercadoPago, mercadoPagoLiberadoPara, type DependenciasCobrancaMercadoPago } from "../casos-de-uso/cobranca-mercado-pago.js";
import { processarNotificacaoMercadoPago, receberWebhookMercadoPago } from "../casos-de-uso/notificacoes-mercado-pago.js";
import { listarCobrancasParaConciliar } from "../repositorios/repositorio-cobrancas-provedor.js";

const parametrosEmpresaSchema = z.object({ empresaId: z.uuid() });

/**
 * WEBHOOK E CONCILIAÇÃO DO MERCADO PAGO. Só registradas com o Mercado Pago montado no servidor.
 *
 * POST /pagamentos/webhooks/mercado_pago — URL cadastrada no painel do Mercado Pago (Webhooks). Sem
 * sessão: quem autentica é a assinatura (`x-signature`). Grava, responde 200 e processa logo em seguida
 * (o Mercado Pago espera a resposta em até 22 s e reenvia sem ela). Corpo nunca vai a log.
 *
 * POST /empresas/:empresaId/pagamentos/conciliar — conciliação SOB DEMANDA pedida pela empresa: consulta
 * agora no Mercado Pago as cobranças em aberto dela (o webhook pode atrasar ou não vir).
 */
export function registrarRotasWebhooksPagamentos(servidor: FastifyInstance, dependencias: DependenciasCobrancaMercadoPago & { autenticacao: Autenticacao }) {
  const preHandler = exigirIdentidadeAutenticada(dependencias);

  servidor.post("/pagamentos/webhooks/mercado_pago", { bodyLimit: 64 * 1024 }, async (requisicao, resposta) => {
    const resultado = await receberWebhookMercadoPago(dependencias, {
      consulta: requisicao.query,
      corpo: requisicao.body,
      assinatura: requisicao.headers["x-signature"],
      idRequisicao: requisicao.headers["x-request-id"],
    });
    if (resultado.status === 401) {
      requisicao.log.warn("webhook do Mercado Pago com assinatura inválida");
      return resposta.code(401).send({ codigo: "NAO_AUTENTICADO", mensagem: "Assinatura inválida." } satisfies ErroApi);
    }
    const { notificacao } = resultado;
    if (notificacao) {
      // Depois da resposta: o balcão e o cliente veem a confirmação assim que a consulta terminar.
      setImmediate(() => {
        processarNotificacaoMercadoPago(dependencias, notificacao).catch((erro: unknown) => requisicao.log.error({ erro: descreverErroSeguro(erro) }, "Falha ao processar webhook do Mercado Pago"));
      });
    }
    return resposta.code(200).send({ recebido: true });
  });

  servidor.post("/empresas/:empresaId/pagamentos/conciliar", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    const naoEncontrada: ErroApi = { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." };
    if (!parametros.success) return resposta.code(404).send(naoEncontrada);
    const { empresaId } = parametros.data;
    if (!mercadoPagoLiberadoPara(dependencias.mercadoPago, empresaId) || !(await autorizarEmpresa(dependencias.banco, usuarioId, empresaId, "gerenciar-pedidos"))) {
      return resposta.code(404).send(naoEncontrada);
    }
    const limite = await consumirLimiteDeUso(dependencias.banco, `conciliar-pagamentos:${empresaId}`, { janelaSegundos: 60, maximo: 6 });
    if (!limite.permitido) {
      return resposta
        .header("retry-after", String(limite.tenteNovamenteEmSegundos))
        .code(429)
        .send({ codigo: "LIMITE_DE_TENTATIVAS_ATINGIDO", mensagem: "Aguarde um pouco antes de conferir de novo." } satisfies ErroApi);
    }
    const abertas = await listarCobrancasParaConciliar(dependencias.banco, { intervaloMs: 0, janelaMs: 0, limite: 20, empresaId });
    let conciliadas = 0;
    for (const cobranca of abertas) {
      const depois = await conciliarCobrancaMercadoPago(dependencias, cobranca).catch(() => cobranca);
      if (depois.situacao !== cobranca.situacao) conciliadas += 1;
    }
    return { consultadas: abertas.length, atualizadas: conciliadas };
  });
}
