import { recebimentoPixSchema, situacaoRecebimentoPixSchema, type DefinirRecebimentoPixEntrada, type RecebimentoPix, type SituacaoRecebimentoPix } from "@jaa/contratos";
import * as z from "zod";
import { requisitarApi, type ResultadoApi } from "@/lib/api";

/*
 * RECEBIMENTO PIX da empresa (a chave Pix PRÓPRIA dela, para o Pix direto da Compra Rápida). A empresa vem
 * da rota; quem pode ver e alterar é decidido no servidor pela permissão da conta.
 */

export function obterRecebimentoPix(empresaId: string): Promise<ResultadoApi<SituacaoRecebimentoPix>> {
  return requisitarApi(`/empresas/${encodeURIComponent(empresaId)}/recebimento-pix`, situacaoRecebimentoPixSchema);
}

export function salvarRecebimentoPix(empresaId: string, entrada: DefinirRecebimentoPixEntrada): Promise<ResultadoApi<RecebimentoPix>> {
  return requisitarApi(`/empresas/${encodeURIComponent(empresaId)}/recebimento-pix`, recebimentoPixSchema, { method: "PUT", body: JSON.stringify(entrada) });
}

export function removerRecebimentoPix(empresaId: string): Promise<ResultadoApi<{ removido: boolean }>> {
  return requisitarApi(`/empresas/${encodeURIComponent(empresaId)}/recebimento-pix`, z.object({ removido: z.boolean() }), { method: "DELETE" });
}
