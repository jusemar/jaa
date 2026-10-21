import * as z from "zod";
import { bloqueioAgendaSchema } from "../profissionais/agenda.ts";
import { fusoHorarioSchema, periodoAtendimentoSchema } from "../profissionais/horarios-atendimento.ts";
import { servicoOferecidoSchema } from "../profissionais/servicos-oferecidos.ts";

/*
 * AGENDA DA IDENTIDADE (independente do Perfil Profissional). Quem tem a agenda a ATIVA e opera pelas
 * rotas `/agenda/...`; quem quer marcar a encontra por `/identidades/:identidadeId/agenda`. Ter agenda
 * NÃO cria Perfil Profissional nem coloca ninguém na busca profissional.
 *
 * ATIVIDADE LIVRE: sem Perfil Profissional não é preciso escolher profissão do catálogo — a atividade
 * tem nome próprio ("Aulas particulares"). Atividades do Perfil Profissional continuam do catálogo (com
 * especialidades, opções e áreas); as livres não têm nada disso e não entram na busca profissional.
 * Serviços, horários, regras, bloqueios e agendamentos são os MESMOS de sempre.
 */

export const LIMITES_ATIVIDADES_AGENDA = {
  // Atividades LIVRES por agenda (as do Perfil Profissional seguem o limite do perfil).
  maximoLivres: 10,
  nomeMaximo: 60,
} as const;

const tamanho = (valor: string) => [...valor].length;

// Espaços repetidos colapsam e as pontas somem: "  Aulas   particulares " = "Aulas particulares". Maiúsculas e
// acentos o banco compara (`jaa_normalizar`), como no nome dos serviços.
export const nomeAtividadeAgendaSchema = z
  .string()
  .transform((valor) => valor.normalize("NFC").replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(1, "Dê um nome à atividade.")
      .refine((valor) => tamanho(valor) <= LIMITES_ATIVIDADES_AGENDA.nomeMaximo, `O nome deve ter no máximo ${LIMITES_ATIVIDADES_AGENDA.nomeMaximo} caracteres.`)
      .refine((valor) => !/[\p{Cc}]/u.test(valor), "O nome contém caracteres inválidos."),
  );

export const criarAtividadeAgendaEntradaSchema = z.object({ nome: nomeAtividadeAgendaSchema }).strict();

export type CriarAtividadeAgendaEntrada = z.input<typeof criarAtividadeAgendaEntradaSchema>;

// Renomear (só a atividade livre) e/ou ligar "Permitir agendamento" (qualquer atividade da agenda).
export const editarAtividadeAgendaEntradaSchema = z
  .object({ nome: nomeAtividadeAgendaSchema.optional(), permiteAgendamento: z.boolean().optional() })
  .strict()
  .refine((dados) => dados.nome !== undefined || dados.permiteAgendamento !== undefined, "Nada para alterar.");

export type EditarAtividadeAgendaEntrada = z.input<typeof editarAtividadeAgendaEntradaSchema>;

export const preferenciasAgendaEntradaSchema = z.object({ fusoHorario: fusoHorarioSchema }).strict();

export type PreferenciasAgendaEntrada = z.input<typeof preferenciasAgendaEntradaSchema>;

export const ORIGENS_ATIVIDADE_AGENDA = ["livre", "catalogo"] as const;

export const atividadeDaAgendaSchema = z
  .object({
    id: z.uuid(),
    nome: z.string(),
    // "livre": nome próprio; "catalogo": atividade do catálogo profissional (do Perfil Profissional).
    origem: z.enum(ORIGENS_ATIVIDADE_AGENDA),
    periodos: z.array(periodoAtendimentoSchema),
    permiteAgendamento: z.boolean(),
    servicosOferecidos: z.array(servicoOferecidoSchema),
  })
  .strict();

export type AtividadeDaAgenda = z.infer<typeof atividadeDaAgendaSchema>;

/** A agenda na visão da DONA (privada): estado, fuso, regras, bloqueios de hoje em diante e atividades. */
export const agendaDaIdentidadeSchema = z
  .object({
    id: z.uuid(),
    identidadeId: z.uuid(),
    ativa: z.boolean(),
    fusoHorario: z.string(),
    antecedenciaMinimaMinutos: z.number().int(),
    janelaMaximaDias: z.number().int(),
    intervaloMinutos: z.number().int(),
    lembretesMinutos: z.array(z.number().int()),
    antecedenciaAlteracaoClienteMinutos: z.number().int(),
    passoHorariosMinutos: z.number().int(),
    bloqueios: z.array(bloqueioAgendaSchema),
    atividades: z.array(atividadeDaAgendaSchema),
  })
  .strict();

export type AgendaDaIdentidade = z.infer<typeof agendaDaIdentidadeSchema>;

// null = a identidade ainda não ativou a agenda.
export const respostaAgendaDaIdentidadeSchema = z.object({ agenda: agendaDaIdentidadeSchema.nullable() }).strict();

export type RespostaAgendaDaIdentidade = z.infer<typeof respostaAgendaDaIdentidadeSchema>;
