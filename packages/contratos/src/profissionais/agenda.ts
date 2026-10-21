import * as z from "zod";
import { dataLocalSchema, type DataLocal } from "../pedidos/periodo-pedidos.ts";
import { PASSO_HORARIOS_AGENDA_MINUTOS } from "./disponibilidade.ts";
import { minutosDoDia } from "./horarios-atendimento.ts";

/*
 * AGENDA PROFISSIONAL — regras e exceções da disponibilidade. Ainda NÃO há reserva de cliente.
 *
 * - Horário semanal = quando normalmente trabalha (`periodos_atendimento`, por atividade);
 * - Configuração = antecedência mínima, até quantos dias à frente, intervalo depois de cada atendimento e
 *   de quanto em quanto tempo saem os horários de início (o "passo");
 * - Bloqueio = exceção numa data (dia inteiro, vários dias ou um trecho do dia), sem mexer na grade.
 *
 * Datas e horas são LOCAIS do perfil (`fusoHorario`), como a grade semanal.
 */

// Mantidos em sincronia com os padrões e CHECKs de `configuracoes_agenda`.
export const CONFIGURACAO_AGENDA_PADRAO = {
  antecedenciaMinimaMinutos: 60,
  janelaMaximaDias: 30,
  intervaloMinutos: 0,
  lembretesMinutos: [1440, 60],
  antecedenciaAlteracaoClienteMinutos: 0,
  passoHorariosMinutos: PASSO_HORARIOS_AGENDA_MINUTOS,
} as const;

/*
 * PASSO DOS HORÁRIOS DE INÍCIO: de quanto em quanto tempo o cliente pode começar um atendimento. NÃO é a
 * duração do serviço nem o intervalo entre atendimentos. Os inícios contam a partir do INÍCIO de cada
 * período de atendimento: 08:30–12:00 com 60 → 08:30, 09:30…; o período da tarde (13:15) tem a sua grade.
 * Mantido em sincronia com o CHECK de `configuracoes_agenda.passo_horarios_minutos`.
 */
export const OPCOES_PASSO_HORARIOS_MINUTOS = [15, 30, 60] as const;

export type PassoHorariosMinutos = (typeof OPCOES_PASSO_HORARIOS_MINUTOS)[number];

/**
 * JANELA DE MARCAÇÃO (`janelaMaximaDias`) em palavras: DIAS CORRIDOS à frente, com HOJE incluído — 7 =
 * de hoje até hoje + 7 (sábados, domingos e feriados contam; se há horário, quem diz é a agenda). Por isso
 * "hoje e os próximos 7 dias", nunca "7 dias disponíveis". `janelaDeDatas` (API) é a regra.
 */
export const textoJanelaAgendamento = (dias: number): string => (dias === 1 ? "hoje e amanhã" : `hoje e os próximos ${dias} dias`);

/** "A cada 15 min", "A cada 30 min", "A cada 1 h". */
export const rotuloPassoHorarios = (minutos: number): string => (minutos === 60 ? "A cada 1 h" : `A cada ${minutos} min`);

/*
 * LEMBRETES antes do atendimento (para o cliente): quais o profissional deixa ligados. Lista de minutos
 * para poder crescer (ex.: 2 horas antes) sem mudar o formato; hoje, só estes dois, ambos ligados por
 * padrão. Mantida em sincronia com o CHECK de `configuracoes_agenda.lembretes_minutos`.
 */
export const LEMBRETES_AGENDAMENTO_MINUTOS = [1440, 60] as const;

export type LembreteAgendamentoMinutos = (typeof LEMBRETES_AGENDAMENTO_MINUTOS)[number];

/** "24 horas antes", "1 hora antes". */
export const rotuloLembrete = (minutos: number): string => (minutos === 60 ? "1 hora antes" : `${minutos / 60} horas antes`);

export const LIMITES_AGENDA = {
  antecedenciaMaximaMinutos: 10_080,
  janelaMinimaDias: 1,
  janelaMaximaDias: 180,
  intervaloMaximoMinutos: 120,
  // Até quanto antes do atendimento o cliente ainda cancela/reagenda (0 = até o horário começar).
  alteracaoClienteMaximaMinutos: 10_080,
  // Bloqueios de hoje em diante, por perfil.
  maximoBloqueiosFuturos: 100,
  // Um bloqueio cobre no máximo este número de dias além do primeiro (CHECK do banco).
  maximoDiasPorBloqueio: 366,
  // Até quanto tempo à frente se pode bloquear.
  bloqueioAteDiasAFrente: 366,
  motivoMaximo: 80,
} as const;

/* ---------- Escolhas oferecidas na tela (a API aceita qualquer valor dentro dos limites) ---------- */

export const OPCOES_ANTECEDENCIA_MINUTOS = [0, 30, 60, 120, 240, 720, 1440, 2880, 10_080] as const;
export const OPCOES_JANELA_DIAS = [7, 14, 30, 60, 90, 180] as const;
export const OPCOES_INTERVALO_MINUTOS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120] as const;
export const OPCOES_ALTERACAO_CLIENTE_MINUTOS = [0, 60, 120, 240, 720, 1440, 2880] as const;

/**
 * "Até o horário do atendimento", "Até 1 hora antes", "Até 24 horas antes". Diferente da antecedência
 * para MARCAR: esta é até quando o cliente ainda muda (cancela ou reagenda) o que já marcou.
 */
export function rotuloAlteracaoCliente(minutos: number): string {
  if (minutos === 0) return "Até o horário do atendimento";
  if (minutos % 60 === 0) return minutos === 60 ? "Até 1 hora antes" : `Até ${minutos / 60} horas antes`;
  return `Até ${minutos} minutos antes`;
}

/** "Sem antecedência", "30 minutos", "1 hora", "12 horas", "1 dia", "7 dias". */
export function rotuloAntecedencia(minutos: number): string {
  if (minutos === 0) return "Sem antecedência";
  if (minutos % 1440 === 0) return minutos === 1440 ? "1 dia" : `${minutos / 1440} dias`;
  if (minutos % 60 === 0) return minutos === 60 ? "1 hora" : `${minutos / 60} horas`;
  return `${minutos} minutos`;
}

/** "Sem intervalo", "15 minutos", "1 hora", "1 h 30 min". */
export function rotuloIntervalo(minutos: number): string {
  if (minutos === 0) return "Sem intervalo";
  if (minutos < 60) return `${minutos} minutos`;
  const resto = minutos % 60;
  return resto === 0 ? (minutos === 60 ? "1 hora" : `${minutos / 60} horas`) : `${Math.floor(minutos / 60)} h ${resto} min`;
}

/**
 * Fusos do Brasil oferecidos na tela (sem horário de verão hoje). O perfil aceita qualquer nome IANA
 * válido; estes são os que as pessoas reconhecem.
 */
export const FUSOS_HORARIOS_BRASIL = [
  { fuso: "America/Sao_Paulo", rotulo: "Horário de Brasília" },
  { fuso: "America/Manaus", rotulo: "Amazonas, Mato Grosso, Rondônia e Roraima (−1 h)" },
  { fuso: "America/Rio_Branco", rotulo: "Acre e oeste do Amazonas (−2 h)" },
  { fuso: "America/Noronha", rotulo: "Fernando de Noronha (+1 h)" },
] as const;

/* ---------- Configuração ---------- */

export const configuracaoAgendaEntradaSchema = z
  .object({
    antecedenciaMinimaMinutos: z.number().int().min(0).max(LIMITES_AGENDA.antecedenciaMaximaMinutos, "Antecedência de no máximo 7 dias.").optional(),
    janelaMaximaDias: z.number().int().min(LIMITES_AGENDA.janelaMinimaDias, "Pelo menos 1 dia.").max(LIMITES_AGENDA.janelaMaximaDias, "No máximo 180 dias à frente.").optional(),
    intervaloMinutos: z.number().int().min(0).max(LIMITES_AGENDA.intervaloMaximoMinutos, "Intervalo de no máximo 2 horas.").optional(),
    // Sem repetição, em ordem decrescente (o banco guarda assim). [] = nenhum lembrete.
    lembretesMinutos: z
      .array(z.union([z.literal(1440), z.literal(60)]))
      .max(LEMBRETES_AGENDAMENTO_MINUTOS.length)
      .transform((lista) => [...new Set(lista)].sort((a, b) => b - a))
      .optional(),
    antecedenciaAlteracaoClienteMinutos: z.number().int().min(0).max(LIMITES_AGENDA.alteracaoClienteMaximaMinutos, "No máximo 7 dias antes.").optional(),
    passoHorariosMinutos: z.literal(OPCOES_PASSO_HORARIOS_MINUTOS, "Escolha horários a cada 15 min, 30 min ou 1 h.").optional(),
  })
  .refine((dados) => Object.values(dados).some((valor) => valor !== undefined), "Nada para alterar.");

export type ConfiguracaoAgendaEntrada = z.input<typeof configuracaoAgendaEntradaSchema>;

/* ---------- Datas locais ---------- */

// Datas "AAAA-MM-DD" e a conversão instante → data local já existem no período de pedidos: reaproveitadas.

/** Dias entre duas datas "AAAA-MM-DD" (b − a). */
export function diasEntre(a: DataLocal, b: DataLocal): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/* ---------- Bloqueios ---------- */

const HORA_INICIO = /^([01]\d|2[0-3]):[0-5]\d$/;
const HORA_FIM = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

/**
 * Dia(s) inteiro(s): sem horas (`dataFim` ausente = um dia só). Trecho do dia: `horaInicio` e
 * `horaFim` numa data só. Que a data não esteja no passado é conferido pelo servidor, no fuso do perfil.
 */
export const bloqueioAgendaEntradaSchema = z
  .object({
    dataInicio: dataLocalSchema,
    dataFim: dataLocalSchema.optional(),
    horaInicio: z.string().regex(HORA_INICIO, "Início no formato HH:MM.").optional(),
    horaFim: z.string().regex(HORA_FIM, "Fim no formato HH:MM (até 24:00).").optional(),
    motivo: z
      .string()
      .transform((valor) => valor.replace(/\s+/g, " ").trim())
      .pipe(z.string().max(LIMITES_AGENDA.motivoMaximo, `Motivo de no máximo ${LIMITES_AGENDA.motivoMaximo} caracteres.`))
      .transform((valor) => (valor === "" ? null : valor))
      .optional(),
  })
  .transform(({ dataInicio, dataFim, horaInicio, horaFim, motivo }) => ({
    dataInicio,
    dataFim: dataFim ?? dataInicio,
    horaInicio: horaInicio ?? null,
    horaFim: horaFim ?? null,
    motivo: motivo ?? null,
  }))
  .refine((dados) => dados.dataFim >= dados.dataInicio, "A data final precisa ser igual ou depois da inicial.")
  .refine((dados) => diasEntre(dados.dataInicio, dados.dataFim) <= LIMITES_AGENDA.maximoDiasPorBloqueio, "Um bloqueio cobre no máximo um ano.")
  .refine((dados) => (dados.horaInicio === null) === (dados.horaFim === null), "Informe início e fim do horário, ou bloqueie o dia inteiro.")
  .refine((dados) => dados.horaInicio === null || dados.dataInicio === dados.dataFim, "Bloqueio de horário vale para um dia só.")
  .refine((dados) => dados.horaInicio === null || dados.horaFim === null || minutosDoDia(dados.horaInicio) < minutosDoDia(dados.horaFim), "O início precisa ser antes do fim.");

export type BloqueioAgendaEntrada = z.input<typeof bloqueioAgendaEntradaSchema>;

export const bloqueioAgendaSchema = z.object({
  id: z.uuid(),
  dataInicio: z.string(),
  dataFim: z.string(),
  // null = dia(s) inteiro(s).
  horaInicio: z.string().nullable(),
  horaFim: z.string().nullable(),
  motivo: z.string().nullable(),
});

export type BloqueioAgenda = z.infer<typeof bloqueioAgendaSchema>;

/* ---------- Visão do dono ---------- */

export const agendaDoDonoSchema = z.object({
  fusoHorario: z.string(),
  antecedenciaMinimaMinutos: z.number().int(),
  janelaMaximaDias: z.number().int(),
  intervaloMinutos: z.number().int(),
  lembretesMinutos: z.array(z.number().int()),
  antecedenciaAlteracaoClienteMinutos: z.number().int(),
  passoHorariosMinutos: z.number().int(),
  // De hoje em diante (no fuso do perfil), em ordem de data.
  bloqueios: z.array(bloqueioAgendaSchema),
});

export type AgendaDoDono = z.infer<typeof agendaDoDonoSchema>;

const DIA_DA_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"] as const;

/** "seg, 20/10". */
export function rotuloData(data: string): string {
  const instante = new Date(`${data}T12:00:00Z`);
  return `${DIA_DA_SEMANA[instante.getUTCDay()]}, ${data.slice(8, 10)}/${data.slice(5, 7)}`;
}

/** "seg, 20/10 · dia inteiro", "seg, 20/10 a sex, 24/10", "ter, 21/10 · 14:00–15:30". */
export function descreverBloqueio(bloqueio: Pick<BloqueioAgenda, "dataInicio" | "dataFim" | "horaInicio" | "horaFim">): string {
  if (bloqueio.horaInicio && bloqueio.horaFim) return `${rotuloData(bloqueio.dataInicio)} · ${bloqueio.horaInicio}–${bloqueio.horaFim}`;
  if (bloqueio.dataInicio === bloqueio.dataFim) return `${rotuloData(bloqueio.dataInicio)} · dia inteiro`;
  return `${rotuloData(bloqueio.dataInicio)} a ${rotuloData(bloqueio.dataFim)}`;
}
