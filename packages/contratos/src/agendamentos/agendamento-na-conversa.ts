import * as z from "zod";
import { statusAgendamentoSchema, type Agendamento, type StatusAgendamento } from "./agendamento.ts";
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

/* ---------- Card inteligente: o MESMO modelo de apresentação na Web e no app ---------- */

const DIAS_DA_SEMANA = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];

/** "35 minutos", "1 hora", "1h30" — a duração por extenso no card. */
export function duracaoPorExtenso(minutos: number): string {
  if (minutos < 60) return `${minutos} ${minutos === 1 ? "minuto" : "minutos"}`;
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  if (resto === 0) return `${horas} ${horas === 1 ? "hora" : "horas"}`;
  return `${horas}h${String(resto).padStart(2, "0")}`;
}

export type TomCardAgendamento = "confirmado" | "andamento" | "concluido" | "cancelado" | "falta";

export interface ModeloCardAgendamento {
  titulo: string;
  tom: TomCardAgendamento;
  servico: string;
  // "02/12/2026" e "Quarta-feira"; "10h15" e "35 minutos".
  data: string;
  diaDaSemana: string;
  hora: string;
  duracao: string;
  // Cancelado: data riscada (o compromisso não vale mais), sem nenhuma ação de confirmação.
  riscado: boolean;
  /*
   * O VALOR, sem presumir pagamento: "Pagamento registrado" só com a conclusão que registrou o pagamento
   * (`cobranca.situacao = "pago"`); "Total" (concluído com extra, sem registro) e "A pagar" (desconto/extra)
   * vêm do servidor; senão é o "Valor do serviço" contratado.
   */
  valor: { rotulo: string; valor: string; detalhe: string | null };
}

const ROTULO_VALOR = { pago: "Pagamento registrado", a_pagar: "A pagar", total: "Total do atendimento" } as const;

/** O card de agendamento, pronto para desenhar, a partir do resumo que já vem na mensagem (estado ATUAL). */
export function modeloCardAgendamento(resumo: ResumoAgendamentoNaConversa): ModeloCardAgendamento {
  const andamento = resumo.etapa === "chegou" || resumo.etapa === "em_atendimento";
  const tom: TomCardAgendamento = resumo.status === "confirmado" ? (andamento ? "andamento" : "confirmado") : resumo.status === "concluido" ? "concluido" : resumo.status === "cancelado" ? "cancelado" : "falta";
  const { cobranca } = resumo;
  return {
    titulo: tituloCardAgendamento(resumo.status, resumo.etapa),
    tom,
    servico: resumo.servicoNome,
    data: `${resumo.data.slice(8, 10)}/${resumo.data.slice(5, 7)}/${resumo.data.slice(0, 4)}`,
    diaDaSemana: DIAS_DA_SEMANA[new Date(`${resumo.data}T12:00:00Z`).getUTCDay()] ?? "",
    hora: resumo.hora.replace(":", "h"),
    duracao: duracaoPorExtenso(resumo.duracaoMinutos),
    riscado: resumo.status === "cancelado",
    valor: cobranca
      ? {
          rotulo: ROTULO_VALOR[cobranca.situacao],
          valor: formatarCentavos(cobranca.valorCentavos),
          detalhe: cobranca.descontoCentavos > 0 ? `Valor original ${formatarCentavos(cobranca.valorCentavos + cobranca.descontoCentavos)}, desconto de ${formatarCentavos(cobranca.descontoCentavos)}` : null,
        }
      : { rotulo: "Valor do serviço", valor: formatarCentavos(resumo.precoCentavos), detalhe: null },
  };
}

export type LinhaDetalheCard = { rotulo: string; valor: string };

/**
 * "MAIS DETALHES", conforme QUEM VÊ (o detalhe vem da rota do agendamento, que já respeita o lado de cada um).
 * Só o que o card ainda não mostra e é pertinente: cliente vê empresa e profissional; profissional vê cliente e
 * empresa; empresa vê cliente e profissional. Observação: cliente e profissional. Nunca comissão, remuneração
 * ou valores internos (o detalhe nem é lido para isso).
 */
export function detalhesDoCardAgendamento(agendamento: Pick<Agendamento, "profissional" | "cliente" | "clienteExterno" | "empresa" | "observacao">, papel: "cliente" | "profissional" | "empresa", contraparte?: string): LinhaDetalheCard[] {
  const cliente = agendamento.clienteExterno?.nome ?? agendamento.cliente.nomeExibicao;
  const empresa = agendamento.empresa?.nomeExibicao ?? null;
  // Sem empresa, o profissional É o prestador (agenda própria); com empresa e o mesmo nome, é a agenda da empresa.
  const profissional = empresa && agendamento.profissional.nomeExibicao !== empresa ? agendamento.profissional.nomeExibicao : !empresa ? agendamento.profissional.nomeExibicao : null;
  const linhas: (LinhaDetalheCard | null)[] =
    papel === "cliente"
      ? [empresa ? { rotulo: "Empresa", valor: empresa } : null, profissional ? { rotulo: "Profissional", valor: profissional } : null]
      : papel === "profissional"
        ? [{ rotulo: "Cliente", valor: cliente }, empresa ? { rotulo: "Empresa", valor: empresa } : null]
        : [{ rotulo: "Cliente", valor: cliente }, profissional ? { rotulo: "Profissional", valor: profissional } : null];
  const observacao = papel !== "empresa" && agendamento.observacao?.trim() ? { rotulo: "Observação", valor: agendamento.observacao.trim() } : null;
  // A contraparte já está no cabeçalho do card: não se repete nos detalhes.
  return [...linhas, observacao].filter((linha): linha is LinhaDetalheCard => linha !== null && !(linha.rotulo !== "Observação" && linha.valor === contraparte));
}
