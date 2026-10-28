import type { Banco } from "@jaa/banco";
import { mensagens } from "@jaa/banco/schema";
import { eq, sql } from "drizzle-orm";
import { existeBloqueioCom, travarPar } from "../../bloqueios/repositorios/repositorio-bloqueios.js";
import { obterOuCriarConversaDiretaNaTransacao } from "../../conversas/repositorios/repositorio-conversas.js";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import { colunasMensagemCompleta } from "../../mensagens/repositorios/repositorio-mensagens.js";
import type { Transacao } from "../repositorios/repositorio-agendamentos.js";

/*
 * O AGENDAMENTO NA CONVERSA entre cliente e profissional. A conversa não substitui a Agenda: é o lugar
 * onde os dois falam sobre o atendimento, e o card mostra o compromisso a ambos.
 *
 * - O card nasce na MESMA transação da confirmação (o banco confere no commit: `agendamentos_com_card`),
 *   na conversa direta CANÔNICA do par — a que já existir, ou criada ali. Retry e clique duplo caem na
 *   idempotência do agendamento antes de chegar aqui; o índice único garante um card por agendamento.
 * - O card só REFERENCIA o agendamento: status e horário são lidos dele. Reagendar, cancelar, concluir
 *   ou "não compareceu" não criam mensagem nova — o mesmo card é republicado (`mensagem-atualizada`).
 * - Bloqueio entre as duas pessoas (em qualquer sentido) impede o agendamento: sem conversa possível,
 *   não há compromisso — a mesma regra das mensagens, conferida com a mesma trava do par.
 */

export type DependenciasCard = { banco: Banco; eventosMensagens: CanalEventosMensagens };

/** Dentro da transação da confirmação. "bloqueado" = há bloqueio entre as partes: quem chama desfaz tudo. */
export async function gravarCardDoAgendamento(
  transacao: Transacao,
  dados: {
    agendamentoId: string;
    clienteIdentidadeId: string;
    profissionalIdentidadeId: string;
    idCliente: string;
    operadorUsuarioId?: string | undefined;
    // Quem marcou "envia" o card: o cliente (padrão) ou o profissional que agendou o cliente.
    remetenteIdentidadeId?: string | undefined;
  },
): Promise<"gravado" | "bloqueado"> {
  await travarPar(transacao, dados.clienteIdentidadeId, dados.profissionalIdentidadeId);
  if (await existeBloqueioCom(transacao, dados.clienteIdentidadeId, [dados.profissionalIdentidadeId])) return "bloqueado";
  const { conversaId } = await obterOuCriarConversaDiretaNaTransacao(transacao, dados.clienteIdentidadeId, dados.profissionalIdentidadeId);
  await transacao.insert(mensagens).values({
    conversaId,
    // Quem marcou é quem "envia" o card (como no Pedido); a outra parte o recebe como mensagem nova.
    remetenteIdentidadeId: dados.remetenteIdentidadeId ?? dados.clienteIdentidadeId,
    idCliente: dados.idCliente,
    tipo: "agendamento",
    conteudo: "",
    agendamentoId: dados.agendamentoId,
    operadorUsuarioId: dados.operadorUsuarioId ?? null,
  });
  return "gravado";
}

/**
 * Depois do commit: o card novo (mensagem nova para os dois — o profissional recebe aviso e não lida)
 * ou o card atualizado (substituído pelo id, sem reordenar nem contar não lida). Na atualização, só
 * quem ainda vê o card (não o apagou para si nem limpou a conversa depois dele).
 */
export async function publicarCardDoAgendamento({ banco, eventosMensagens }: DependenciasCard, agendamentoId: string, como: "criado" | "atualizado"): Promise<void> {
  const [mensagem] = await banco.select(colunasMensagemCompleta).from(mensagens).where(eq(mensagens.agendamentoId, agendamentoId)).limit(1);
  // Agendamento anterior ao card (sem mensagem): nada a publicar.
  if (!mensagem) return;
  const linhas = await banco.execute<{ identidade_id: string }>(sql`
    select participante.identidade_id
    from participantes_conversa participante
    where participante.conversa_id = ${mensagem.conversaId}
      ${
        como === "atualizado"
          ? sql`and (participante.limpa_ate_mensagem_id is null or participante.limpa_ate_mensagem_id < ${mensagem.id})
      and not exists (
        select 1 from mensagens_excluidas_para_identidade oculta
        where oculta.mensagem_id = ${mensagem.id} and oculta.identidade_id = participante.identidade_id
      )`
          : sql``
      }
  `);
  const destinatariosIdentidadeIds = linhas.rows.map((linha) => linha.identidade_id);
  if (destinatariosIdentidadeIds.length === 0) return;
  eventosMensagens.publicar({ tipo: como === "criado" ? "mensagem-criada" : "mensagem-atualizada", mensagem, destinatariosIdentidadeIds });
}
