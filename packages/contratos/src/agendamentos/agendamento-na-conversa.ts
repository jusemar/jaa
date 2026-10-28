import * as z from "zod";
import { statusAgendamentoSchema, type StatusAgendamento } from "./agendamento.ts";

/*
 * AGENDAMENTO NA CONVERSA — o card que mostra, na conversa entre cliente e profissional, o compromisso
 * marcado. A mensagem só REFERENCIA o agendamento (como o card de Pedido): o resumo abaixo é lido do
 * próprio agendamento a cada leitura, então mostra SEMPRE o estado e o horário atuais — reagendar
 * muda a data deste mesmo card, nunca cria outro. Detalhe, histórico e ações ficam no agendamento
 * (`GET /agendamentos/:id` ou `/profissional/agendamentos/:id`), nunca no card.
 *
 * Quem "envia" o card é QUEM MARCOU (o cliente, ou o profissional quando ele agenda o cliente). O
 * lado de cada um (qual detalhe abrir) vem do próprio agendamento: `clienteIdentidadeId`.
 */
export const resumoAgendamentoNaConversaSchema = z
  .object({
    id: z.uuid(),
    status: statusAgendamentoSchema,
    // Quem é o cliente deste agendamento (identidade pública): decide o lado de quem vê o card.
    clienteIdentidadeId: z.uuid(),
    servicoNome: z.string(),
    // Dia e hora LOCAIS do profissional (como foram combinados), já atualizados por reagendamento.
    data: z.string(),
    hora: z.string(),
    duracaoMinutos: z.number().int(),
    precoCentavos: z.number().int(),
  })
  .strict();

export type ResumoAgendamentoNaConversa = z.infer<typeof resumoAgendamentoNaConversaSchema>;

// Prévia do card (lista de conversas, notificação in-app, resposta): só o rótulo, nada do agendamento.
export const PREVIA_AGENDAMENTO = "Agendamento";

const TITULO_CARD: Record<StatusAgendamento, string> = {
  confirmado: "Agendamento confirmado",
  cancelado: "Agendamento cancelado",
  concluido: "Atendimento concluído",
  nao_compareceu: "Não compareceu",
};

/** Título do card pelo status REAL de agora — nunca uma frase que o status atual desminta. */
export const tituloCardAgendamento = (status: StatusAgendamento): string => TITULO_CARD[status];

/** "20/10 às 10:00". */
export const quandoCardAgendamento = (resumo: Pick<ResumoAgendamentoNaConversa, "data" | "hora">): string => `${resumo.data.slice(8, 10)}/${resumo.data.slice(5, 7)} às ${resumo.hora}`;

/** De que lado do agendamento quem vê o card está: o cliente dele, ou (o outro participante) o profissional. */
export const papelNoCardAgendamento = (resumo: Pick<ResumoAgendamentoNaConversa, "clienteIdentidadeId">, identidadeAtualId: string): "cliente" | "profissional" =>
  resumo.clienteIdentidadeId === identidadeAtualId ? "cliente" : "profissional";
