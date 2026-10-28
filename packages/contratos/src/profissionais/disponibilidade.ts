import * as z from "zod";
import { dataLocalSchema } from "../pedidos/periodo-pedidos.ts";

/*
 * DISPONIBILIDADE DA AGENDA (só leitura): "em que horários este profissional poderia atender este
 * serviço neste dia?". Ainda não há reserva. Tudo em data e hora LOCAIS do profissional (`fusoHorario`);
 * cada horário também vem como instante (`inicio`, ISO) para ninguém precisar converter fuso no cliente.
 *
 * Só aparece o que é PÚBLICO: nome, descrição, preço e duração do serviço, a atividade e os horários.
 * Grade semanal, bloqueios (e seus motivos), regras e base continuam privados.
 */

/**
 * Os horários de início andam de 15 em 15 minutos (ou o passo do profissional) a partir do início de cada
 * período de atendimento (09:00, 09:15, 09:30…), e só aparecem aqueles em que o serviço INTEIRO cabe.
 * Este é o passo PADRÃO (o profissional pode escolher 30 ou 60 na configuração da agenda).
 */
export const PASSO_HORARIOS_AGENDA_MINUTOS = 15;

export const consultaDisponibilidadeSchema = z.object({ data: dataLocalSchema }).strict();

export type ConsultaDisponibilidade = z.input<typeof consultaDisponibilidadeSchema>;

export const horarioDisponivelSchema = z
  .object({
    // "09:15", hora local do profissional.
    hora: z.string(),
    // O mesmo início como instante (ISO, UTC).
    inicio: z.iso.datetime(),
  })
  .strict();

export type HorarioDisponivel = z.infer<typeof horarioDisponivelSchema>;

export const disponibilidadeServicoSchema = z
  .object({
    data: z.string(),
    fusoHorario: z.string(),
    duracaoMinutos: z.number().int(),
    // Vazio = nada neste dia (fechado, bloqueado, fora da janela ou já sem antecedência).
    horarios: z.array(horarioDisponivelSchema),
  })
  .strict();

export type DisponibilidadeServico = z.infer<typeof disponibilidadeServicoSchema>;

/*
 * DIAS COM HORÁRIO de um serviço num MÊS (?mes=AAAA-MM), para o calendário: uma data só entra quando o
 * MESMO motor da consulta do dia devolve pelo menos um início em que o serviço inteiro cabe (grade,
 * duração, ocupações, intervalo, bloqueios, antecedência, janela, fuso). É uma VISÃO do momento: a
 * confirmação recalcula tudo no servidor.
 */
export const consultaDiasDisponiveisSchema = z.object({ mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mês no formato AAAA-MM.") }).strict();

export type ConsultaDiasDisponiveis = z.input<typeof consultaDiasDisponiveisSchema>;

export const diasDisponiveisServicoSchema = z
  .object({
    mes: z.string(),
    fusoHorario: z.string(),
    duracaoMinutos: z.number().int(),
    // Datas LOCAIS (AAAA-MM-DD) do mês com pelo menos um horário, em ordem. Vazio = nenhum dia.
    datas: z.array(z.string()),
  })
  .strict();

export type DiasDisponiveisServico = z.infer<typeof diasDisponiveisServicoSchema>;

export const servicoAgendavelSchema = z
  .object({
    id: z.uuid(),
    nome: z.string(),
    descricao: z.string().nullable(),
    precoCentavos: z.number().int(),
    duracaoMinutos: z.number().int(),
    atividade: z.object({ nome: z.string() }).strict(),
  })
  .strict();

export type ServicoAgendavel = z.infer<typeof servicoAgendavelSchema>;

/**
 * O que um profissional oferece para agendar e o intervalo de datas que pode ser consultado
 * (`primeiraData` = hoje no fuso dele; `ultimaData` = hoje + janela). Sem serviço agendável = lista vazia.
 */
export const agendaPublicaSchema = z
  .object({
    identidadeId: z.uuid(),
    fusoHorario: z.string(),
    primeiraData: z.string(),
    ultimaData: z.string(),
    servicos: z.array(servicoAgendavelSchema),
  })
  .strict();

export type AgendaPublica = z.infer<typeof agendaPublicaSchema>;
