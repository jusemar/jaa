import {
  ativacaoProvedorSchema,
  centralPagamentosSchema,
  conexaoOauthIniciadaSchema,
  type AtivacaoProvedor,
  type CentralPagamentos,
  type ConexaoOauthIniciada,
  type IdProvedorPagamento,
} from "@jaa/contratos";
import * as z from "zod";
import { requisitarApi, type ResultadoApi } from "@/lib/api";

/*
 * CENTRAL DE PAGAMENTOS: os provedores disponíveis para a empresa, decididos no servidor (nunca uma lista
 * fixa aqui). Configurar a chave do Pix direto continua no cliente HTTP dele (`features/pix`).
 */
const base = (empresaId: string) => `/empresas/${encodeURIComponent(empresaId)}/pagamentos/provedores`;

export function obterCentralPagamentos(empresaId: string): Promise<ResultadoApi<CentralPagamentos>> {
  return requisitarApi(base(empresaId), centralPagamentosSchema);
}

// Ativar/desativar preserva a configuração do provedor (chave Pix, conexão).
export function alterarAtivacaoProvedor(empresaId: string, provedor: IdProvedorPagamento, ativo: boolean): Promise<ResultadoApi<AtivacaoProvedor>> {
  return requisitarApi(`${base(empresaId)}/${provedor}/ativacao`, ativacaoProvedorSchema, { method: "PUT", body: JSON.stringify({ ativo }) });
}

// Conexão OAuth: o servidor devolve o endereço do provedor, aberto numa aba nova.
export function iniciarConexaoProvedor(empresaId: string, provedor: IdProvedorPagamento): Promise<ResultadoApi<ConexaoOauthIniciada>> {
  return requisitarApi(`${base(empresaId)}/${provedor}/conexao`, conexaoOauthIniciadaSchema, { method: "POST" });
}

export function desconectarProvedor(empresaId: string, provedor: IdProvedorPagamento): Promise<ResultadoApi<{ desconectado: true }>> {
  return requisitarApi(`${base(empresaId)}/${provedor}/conexao`, z.object({ desconectado: z.literal(true) }), { method: "DELETE" });
}
