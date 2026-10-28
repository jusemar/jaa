import type { Banco } from "@jaa/banco";
import {
  MAXIMO_NOTIFICACOES,
  consultaNotificacoesSchema,
  dadosNotificacaoAgendamentoSchema,
  marcarNotificacoesLidasEntradaSchema,
  textoNotificacao,
  type Notificacao,
  type PaginaNotificacoes,
} from "@jaa/contratos";
import { contarNaoLidas, listarNotificacoes, marcarLidas, type NotificacaoRegistro } from "../repositorios/repositorio-notificacoes.js";

/*
 * NOTIFICAÇÕES DO JAAA da identidade da sessão: listar (com o número de não lidas) e marcar como lidas.
 * Sempre escopadas pela identidade atuante: não existe rota que leia a notificação de outra pessoa.
 */

type DadosInvalidos = { tipo: "dados-invalidos"; mensagem: string };

/** Título e texto montados pelo contrato (os mesmos na Web e no app) a partir do que foi gravado. */
export function serializarNotificacao(registro: NotificacaoRegistro): Notificacao {
  const dados = dadosNotificacaoAgendamentoSchema.parse(registro.dados);
  return {
    id: registro.id,
    tipo: registro.tipo,
    ...textoNotificacao(registro.tipo, dados),
    agendamento: { id: registro.agendamentoId, papel: dados.papel },
    lida: registro.lidaEm !== null,
    criadoEm: registro.criadoEm.toISOString(),
  };
}

export async function listarNotificacoesDaIdentidade(banco: Banco, identidadeId: string, consulta: unknown): Promise<{ tipo: "ok"; pagina: PaginaNotificacoes } | DadosInvalidos> {
  const lida = consultaNotificacoesSchema.safeParse(consulta ?? {});
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Consulta inválida." };
  // A central inteira numa resposta: a retenção garante que não há mais que MAXIMO_NOTIFICACOES.
  const [itens, naoLidas] = await Promise.all([listarNotificacoes(banco, identidadeId, MAXIMO_NOTIFICACOES, lida.data.antesDe), contarNaoLidas(banco, identidadeId)]);
  return { tipo: "ok", pagina: { itens: itens.map(serializarNotificacao), naoLidas, proximoCursor: null } };
}

export async function marcarNotificacoesLidas(banco: Banco, identidadeId: string, entrada: unknown): Promise<{ tipo: "ok"; naoLidas: number } | DadosInvalidos> {
  const lida = marcarNotificacoesLidasEntradaSchema.safeParse(entrada ?? {});
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." };
  await marcarLidas(banco, identidadeId, lida.data.ids);
  return { tipo: "ok", naoLidas: await contarNaoLidas(banco, identidadeId) };
}
