import * as z from "zod";
import { assinaturaMercadoPagoValida } from "../lib/assinatura-webhook-mercado-pago.js";
import {
  adiarNotificacao,
  buscarCobrancaPorIdExterno,
  concluirNotificacao,
  gravarNotificacao,
  listarCobrancasCriandoDaConta,
  listarNotificacoesVencidas,
  revogarConexoesDaConta,
  type NotificacaoProvedorRegistro,
} from "../repositorios/repositorio-cobrancas-provedor.js";
import { conciliarCobrancaMercadoPago, type DependenciasCobrancaMercadoPago } from "./cobranca-mercado-pago.js";

/*
 * WEBHOOKS DO MERCADO PAGO (Orders: tópico "Order (Mercado Pago)"; vinculação: "mp-connect").
 *
 * Receber: assinatura conferida (sem segredo configurado ou assinatura inválida = 401, nada gravado) →
 * só os IDENTIFICADORES vão para `notificacoes_provedor_pagamento` → 200. O conteúdo do aviso NUNCA
 * confirma nada: o processamento consulta a order na API do Mercado Pago com o token da empresa.
 * Processar: logo depois de responder; o que falhar fica pendente e é retomado pela rotina sob demanda
 * (também na subida da API). Repetido, atrasado ou fora de ordem: inofensivo (as transições só avançam).
 */
const corpoSchema = z
  .object({
    type: z.string().max(64).optional(),
    action: z.string().max(64).optional(),
    id: z.union([z.string(), z.number()]).optional(),
    user_id: z.union([z.string(), z.number()]).optional(),
    live_mode: z.boolean().optional(),
    data: z.object({ id: z.union([z.string(), z.number()]).optional() }).partial().optional(),
  })
  .catch({});

const consultaSchema = z.object({ "data.id": z.string().max(128).optional(), type: z.string().max(64).optional(), topic: z.string().max(64).optional() }).catch({});

export type ResultadoWebhook = { status: 200 | 401; notificacao: NotificacaoProvedorRegistro | null };

export async function receberWebhookMercadoPago(
  dependencias: DependenciasCobrancaMercadoPago,
  entrada: { consulta: unknown; corpo: unknown; assinatura: unknown; idRequisicao: unknown },
): Promise<ResultadoWebhook> {
  const segredo = dependencias.mercadoPago.segredoWebhook;
  const consulta = consultaSchema.parse(entrada.consulta);
  const corpo = corpoSchema.parse(entrada.corpo);
  const dataId = consulta["data.id"] ?? (corpo.data?.id !== undefined ? String(corpo.data.id) : null);
  if (!segredo || !assinaturaMercadoPagoValida({ cabecalhoAssinatura: entrada.assinatura, idRequisicao: entrada.idRequisicao, dataId, segredo })) {
    return { status: 401, notificacao: null };
  }
  // Aviso do OUTRO ambiente (produção chegando no servidor de teste, ou o contrário): reconhecido e ignorado.
  if (corpo.live_mode !== undefined && corpo.live_mode === dependencias.mercadoPago.modoTeste) return { status: 200, notificacao: null };

  const tipo = (corpo.type ?? consulta.type ?? consulta.topic ?? "desconhecido").toLowerCase();
  const acao = corpo.action ?? null;
  const contaExternaId = corpo.user_id !== undefined ? String(corpo.user_id) : null;
  const recursoId = tipo === "mp-connect" ? contaExternaId : dataId;
  const notificacao = await gravarNotificacao(dependencias.banco, {
    provedor: "mercado_pago",
    chave: `${tipo}:${acao ?? ""}:${recursoId ?? (corpo.id !== undefined ? String(corpo.id) : "")}`.slice(0, 200),
    tipo,
    acao,
    recursoId,
    contaExternaId,
  });
  return { status: 200, notificacao };
}

export async function processarNotificacaoMercadoPago(dependencias: DependenciasCobrancaMercadoPago, notificacao: NotificacaoProvedorRegistro): Promise<void> {
  const { banco } = dependencias;
  try {
    if (notificacao.tipo === "order" && notificacao.recursoId) {
      const cobranca = await buscarCobrancaPorIdExterno(banco, "mercado_pago", notificacao.recursoId);
      if (cobranca) await conciliarCobrancaMercadoPago(dependencias, cobranca);
      // Order que ainda não conhecemos pelo id: talvez uma reserva que caiu no meio — retomá-la com a
      // MESMA chave devolve a order já criada (idempotência), sem criar outra.
      else if (notificacao.contaExternaId) {
        for (const reserva of await listarCobrancasCriandoDaConta(banco, "mercado_pago", notificacao.contaExternaId)) await conciliarCobrancaMercadoPago(dependencias, reserva);
      }
    } else if (notificacao.tipo === "mp-connect" && notificacao.acao === "application.deauthorized" && notificacao.contaExternaId) {
      await revogarConexoesDaConta(banco, "mercado_pago", notificacao.contaExternaId);
    }
    await concluirNotificacao(banco, notificacao.id);
  } catch (erro) {
    await adiarNotificacao(banco, notificacao, erro instanceof Error ? erro.name : "erro");
  }
}

export async function processarNotificacoesVencidas(dependencias: DependenciasCobrancaMercadoPago, limite = 20): Promise<number> {
  const vencidas = await listarNotificacoesVencidas(dependencias.banco, limite);
  for (const notificacao of vencidas) {
    if (notificacao.provedor === "mercado_pago") await processarNotificacaoMercadoPago(dependencias, notificacao);
  }
  return vencidas.length;
}
