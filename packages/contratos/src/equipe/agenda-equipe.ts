import * as z from "zod";
import { agendamentoSchema, observacaoAgendamentoSchema } from "../agendamentos/agendamento.ts";
import { dataLocalSchema } from "../pedidos/periodo-pedidos.ts";
import { periodoAtendimentoSchema } from "../profissionais/horarios-atendimento.ts";
import { statusVinculoSchema } from "./vinculo-profissional.ts";

/*
 * AGENDA DA EQUIPE e AGENDAR NA EMPRESA.
 *
 * DISPONIBILIDADE FÍSICA É UMA SÓ: o profissional é uma pessoa. Tudo o que ele atende — sozinho ou por
 * qualquer empresa — fica na agenda física DELE, e um horário ocupado em qualquer lugar fica ocupado em
 * todos (o banco garante, com a mesma trava do conflito de sempre).
 *
 * PRIVACIDADE: a empresa vê os detalhes só dos atendimentos marcados POR ELA. O resto do tempo do
 * profissional (outra empresa, atendimento próprio, bloqueio) aparece apenas como "Indisponível" —
 * sem cliente, serviço, preço, local ou de quem é. Quem garante é o servidor.
 */

/** Dia (1) ou semana (7) a partir de `de`; opcionalmente um só profissional (o vínculo). */
export const consultaAgendaEquipeSchema = z
  .object({
    de: dataLocalSchema,
    dias: z.coerce.number().int().refine((valor) => valor === 1 || valor === 7, "Consulte 1 dia ou 7 dias."),
    vinculoId: z.uuid().optional(),
  })
  .strict();

export type ConsultaAgendaEquipe = z.input<typeof consultaAgendaEquipeSchema>;

export const itemAgendaEquipeSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("agendamento"), agendamento: agendamentoSchema }).strict(),
  // Tempo ocupado fora desta empresa (ou bloqueado): só o intervalo.
  z.object({ tipo: z.literal("indisponivel"), inicio: z.iso.datetime(), fim: z.iso.datetime() }).strict(),
]);

export type ItemAgendaEquipe = z.infer<typeof itemAgendaEquipeSchema>;

export const profissionalNaAgendaEquipeSchema = z
  .object({
    // Em atendimento além do previsto: os próximos deste profissional podem ser afetados. Nunca remaneja sozinho.
    atrasoMinutos: z.number().int().nullable().optional(),
    vinculoId: z.uuid(),
    status: statusVinculoSchema,
    profissional: z.object({ identidadeId: z.uuid(), nomeExibicao: z.string(), nomeUsuario: z.string() }).strict(),
    // A grade VIGENTE do vínculo (horas locais da agenda da empresa).
    periodos: z.array(periodoAtendimentoSchema),
    itens: z.array(itemAgendaEquipeSchema),
  })
  .strict();

export type ProfissionalNaAgendaEquipe = z.infer<typeof profissionalNaAgendaEquipeSchema>;

export const agendaEquipeSchema = z
  .object({ de: z.string(), ate: z.string(), fusoHorario: z.string(), profissionais: z.array(profissionalNaAgendaEquipeSchema) })
  .strict();

export type AgendaEquipe = z.infer<typeof agendaEquipeSchema>;

/* ---------- Agendar na empresa (público + cliente + recepção) ---------- */

export const ofertaPublicaSchema = z
  .object({
    // A oferta da versão VIGENTE do vínculo: é o que se agenda.
    id: z.uuid(),
    vinculoId: z.uuid(),
    // O serviço de base (agrupa "o mesmo serviço" entre profissionais quando é da empresa).
    servicoId: z.uuid(),
    nome: z.string(),
    descricao: z.string().nullable(),
    precoCentavos: z.number().int(),
    duracaoMinutos: z.number().int(),
  })
  .strict();

export type OfertaPublica = z.infer<typeof ofertaPublicaSchema>;

const profissionalPublicoSchema = z.object({ vinculoId: z.uuid(), identidadeId: z.uuid(), nomeExibicao: z.string(), nomeUsuario: z.string() }).strict();

/**
 * A EQUIPE PÚBLICA da empresa, pelos dois caminhos: por profissional (cada um com suas ofertas) e por
 * serviço (cada serviço com quem o faz). Só vínculos ATIVOS com oferta; nada interno (sem comissão,
 * condições, grade, outras empresas).
 */
export const equipePublicaSchema = z
  .object({
    empresa: z.object({ identidadeId: z.uuid(), nomeExibicao: z.string() }).strict(),
    fusoHorario: z.string(),
    // A janela de marcação da EMPRESA (hoje até hoje + janela), para o calendário.
    primeiraData: z.string(),
    ultimaData: z.string(),
    profissionais: z.array(profissionalPublicoSchema.extend({ ofertas: z.array(ofertaPublicaSchema) }).strict()),
    servicos: z.array(
      z
        .object({
          servicoId: z.uuid(),
          nome: z.string(),
          descricao: z.string().nullable(),
          ofertas: z.array(ofertaPublicaSchema.extend({ profissional: profissionalPublicoSchema }).strict()),
        })
        .strict(),
    ),
  })
  .strict();

export type EquipePublica = z.infer<typeof equipePublicaSchema>;

/** O CLIENTE marca na empresa (`POST /agendamentos/equipe`): a oferta e o início que a disponibilidade mostrou. */
export const agendarNaEmpresaEntradaSchema = z
  .object({
    idCliente: z.uuid(),
    empresaIdentidadeId: z.uuid(),
    ofertaId: z.uuid(),
    inicio: z.iso.datetime({ offset: true }),
    observacao: observacaoAgendamentoSchema.optional(),
    // "Pode ser outro profissional": a empresa pode trocar sem pedir de novo.
    aceitaOutroProfissional: z.boolean().optional(),
  })
  .strict();

export type AgendarNaEmpresaEntrada = z.input<typeof agendarNaEmpresaEntradaSchema>;

/**
 * A EMPRESA (recepção) agenda um cliente num horário livre da equipe. O cliente é uma PESSOA com conta no
 * Jaaa (achada pelo @usuario/Contatos); cliente sem conta não é criado aqui — nada de identidade falsa.
 */
export const agendarClienteNaEquipeEntradaSchema = z
  .object({
    idCliente: z.uuid(),
    clienteIdentidadeId: z.uuid(),
    ofertaId: z.uuid(),
    inicio: z.iso.datetime({ offset: true }),
    observacao: observacaoAgendamentoSchema.optional(),
    aceitaOutroProfissional: z.boolean().optional(),
    // "Agendar retorno": o atendimento concluído de onde este nasceu.
    retornoDeId: z.uuid().optional(),
  })
  .strict();

export type AgendarClienteNaEquipeEntrada = z.input<typeof agendarClienteNaEquipeEntradaSchema>;
