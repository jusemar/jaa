import { dataLocalDoInstante, horarioLocal, type PapelNoAgendamento, type TipoNotificacaoAgendamento } from "@jaa/contratos";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import { inserirNotificacao, type NotificacaoRegistro } from "../../notificacoes/repositorios/repositorio-notificacoes.js";
import type { AgendamentoRegistro, Transacao } from "../repositorios/repositorio-agendamentos.js";

/*
 * AVISOS DO AGENDAMENTO — notificações do PRÓPRIO Jaaa (nunca mensagens na conversa). Regra única:
 * avisa a OUTRA parte de quem agiu; quem fez a ação já está vendo o resultado na própria tela.
 * - novo agendamento → profissional;
 * - reagendado / cancelado → a outra parte (cliente ou profissional);
 * - concluído e "não compareceu" → ninguém (acontecem depois do atendimento e não pedem ação).
 *
 * Gravados na MESMA transação da mudança (se ela desfizer, o aviso some junto) e publicados só depois
 * do commit. A `chave` da ocorrência é única por destinatário: repetir não grava outro.
 */

type Parte = { identidadeId: string; nomeExibicao: string };

const dataEHora = (instante: Date, fuso: string) => ({ data: dataLocalDoInstante(instante, fuso), hora: horarioLocal(instante, fuso).hora });

export async function avisarParte(
  transacao: Transacao,
  {
    agendamento,
    para,
    destinatario,
    outraParte,
    tipo,
    chave,
    anterior,
    pedido,
  }: {
    agendamento: Pick<AgendamentoRegistro, "id" | "inicio" | "fusoHorario" | "servicoNome">;
    // Lado do destinatário no agendamento (qual detalhe o aviso abre).
    para: PapelNoAgendamento;
    destinatario: Parte;
    outraParte: Parte;
    tipo: Exclude<TipoNotificacaoAgendamento, "agendamento_lembrete">;
    chave: string;
    // Reagendamento: o horário de antes.
    anterior?: Date;
    // Operação: o que se pede ao cliente (ou, no desconto acima do limite, ao outro lado).
    pedido?: "antecipar" | "trocar_profissional" | "servico_extra" | "desconto";
  },
): Promise<NotificacaoRegistro | null> {
  // Cliente SEM conta (0078): a "parte" cliente leva o id do próprio agendamento (não há identidade) — não há a quem avisar.
  if (para === "cliente" && destinatario.identidadeId === agendamento.id) return null;
  const antes = anterior ? dataEHora(anterior, agendamento.fusoHorario) : null;
  return inserirNotificacao(transacao, {
    identidadeId: destinatario.identidadeId,
    tipo,
    agendamentoId: agendamento.id,
    chave,
    dados: {
      papel: para,
      servicoNome: agendamento.servicoNome,
      outraParteNome: outraParte.nomeExibicao,
      ...dataEHora(agendamento.inicio, agendamento.fusoHorario),
      ...(antes ? { dataAnterior: antes.data, horaAnterior: antes.hora } : {}),
      ...(pedido ? { pedido } : {}),
    },
  });
}

/** Depois do commit: cada aviso novo vai só para o seu destinatário. */
export function publicarAvisos(eventosMensagens: CanalEventosMensagens, avisos: ReadonlyArray<NotificacaoRegistro | null>): void {
  for (const notificacao of avisos) {
    if (notificacao) eventosMensagens.publicar({ tipo: "notificacao-jaa", notificacao, destinatariosIdentidadeIds: [notificacao.identidadeId] });
  }
}
