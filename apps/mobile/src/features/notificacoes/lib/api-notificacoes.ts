import { paginaNotificacoesSchema, type PaginaNotificacoes } from "@jaa/contratos";
import * as z from "zod";
import { requisitarApi, type RespostaApi } from "@/lib/api";
import { cabecalhosIdentidadeAtuante } from "@/lib/identidade-atuante";

/* NOTIFICAÇÕES DO JAAA — cliente da API (sempre as da identidade atuante). As MESMAS rotas da Web. */

export function listarNotificacoes(antesDe?: string): Promise<RespostaApi<PaginaNotificacoes>> {
  return requisitarApi(`/notificacoes?incluir=vinculos${antesDe ? `&antesDe=${antesDe}` : ""}`, paginaNotificacoesSchema, { headers: cabecalhosIdentidadeAtuante() });
}

/** Sem ids: todas. Devolve quantas continuam não lidas. */
export function marcarNotificacoesLidas(ids?: string[]): Promise<RespostaApi<{ naoLidas: number }>> {
  return requisitarApi("/notificacoes/lidas", z.object({ naoLidas: z.number().int() }), { method: "POST", headers: cabecalhosIdentidadeAtuante(), body: JSON.stringify(ids ? { ids } : {}) });
}
