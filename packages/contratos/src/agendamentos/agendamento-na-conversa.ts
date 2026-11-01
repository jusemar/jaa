import * as z from "zod";
import { statusAgendamentoSchema, type StatusAgendamento } from "./agendamento.ts";
import { ROTULO_ETAPA_ATENDIMENTO, etapaAtendimentoSchema, type EtapaAtendimento } from "./atendimento.ts";
import { formatarCentavos } from "../financeiro/regras.ts";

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
    // Marcado por uma EMPRESA (vínculo profissional ↔ empresa): na conversa, o outro lado é a empresa.
    viaEmpresa: z.boolean().optional(),
    // A etapa de agora (Chegou, Em atendimento), lida do próprio agendamento como o resto.
    etapa: etapaAtendimentoSchema.optional(),
    /*
     * O VALOR REAL, quando já difere do contratado ou foi registrado: `pago` (conclusão registrada), `a_pagar` (com
     * desconto aplicado ou extra autorizado) ou `total` (concluído com extra, sem registro de pagamento). Null = só
     * o contratado. Nunca comissão, divisão ou pedido de desconto em aberto.
     */
    cobranca: z.object({ situacao: z.enum(["pago", "a_pagar", "total"]), valorCentavos: z.number().int(), descontoCentavos: z.number().int() }).strict().nullable().optional(),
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
export const tituloCardAgendamento = (status: StatusAgendamento, etapa?: EtapaAtendimento): string =>
  etapa === "chegou" || etapa === "em_atendimento" ? ROTULO_ETAPA_ATENDIMENTO[etapa] : TITULO_CARD[status];

const ROTULO_COBRANCA = { pago: "Pago", a_pagar: "A pagar", total: "Total" } as const;

/** O valor do card, igual na Web e no app: nunca o contratado como se fosse o pago. */
export function valorDoCardAgendamento(resumo: Pick<ResumoAgendamentoNaConversa, "precoCentavos" | "cobranca">): { principal: string; detalhe: string | null } {
  const { cobranca } = resumo;
  if (!cobranca) return { principal: formatarCentavos(resumo.precoCentavos), detalhe: null };
  const { situacao, valorCentavos, descontoCentavos } = cobranca;
  return {
    principal: `${ROTULO_COBRANCA[situacao]} ${formatarCentavos(valorCentavos)}`,
    detalhe: descontoCentavos > 0 ? `Valor original ${formatarCentavos(valorCentavos + descontoCentavos)}, desconto de ${formatarCentavos(descontoCentavos)}` : null,
  };
}

/** "20/10 às 10:00". */
export const quandoCardAgendamento = (resumo: Pick<ResumoAgendamentoNaConversa, "data" | "hora">): string => `${resumo.data.slice(8, 10)}/${resumo.data.slice(5, 7)} às ${resumo.hora}`;

/**
 * De que lado do agendamento quem vê o card está: o cliente dele, ou o outro participante — o profissional,
 * ou a EMPRESA quando o atendimento foi marcado por ela (a conversa é entre o cliente e a empresa).
 */
export const papelNoCardAgendamento = (resumo: Pick<ResumoAgendamentoNaConversa, "clienteIdentidadeId" | "viaEmpresa">, identidadeAtualId: string): "cliente" | "profissional" | "empresa" =>
  resumo.clienteIdentidadeId === identidadeAtualId ? "cliente" : resumo.viaEmpresa ? "empresa" : "profissional";
