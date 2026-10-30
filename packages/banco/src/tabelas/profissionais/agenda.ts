import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, pgTable, text, time, timestamp, uuid } from "drizzle-orm/pg-core";
import { agendas } from "../agendas/agendas.js";
import { vinculosProfissionais } from "../equipe/vinculos-profissionais.js";
import { perfisProfissionais } from "./perfis-profissionais.js";

/*
 * AGENDA PROFISSIONAL — as REGRAS e as EXCEÇÕES da disponibilidade de um perfil. Não há reserva ainda.
 *
 * Três coisas que não se misturam:
 * - HORÁRIO SEMANAL = quando a pessoa normalmente trabalha: `periodos_atendimento` (por atividade).
 *   Não existe uma segunda grade;
 * - BLOQUEIO = exceção numa data específica (`bloqueios_agenda`);
 * - AGENDAMENTO = reserva de cliente (futura). Ela respeitará as duas coisas acima e estas regras.
 *
 * As regras são da PESSOA (do perfil), não de cada atividade: é a mesma pessoa que atende, e dois
 * atendimentos não acontecem ao mesmo tempo em atividades diferentes.
 */

/**
 * CONFIGURAÇÃO DA AGENDA (1:1 com o perfil). Linha OPCIONAL: sem ela valem os padrões, que são os
 * mesmos da coluna (mantidos em sincronia com `CONFIGURACAO_AGENDA_PADRAO` em @jaa/contratos).
 *
 * `intervalo_minutos` é o tempo indisponível DEPOIS de cada atendimento (Corte de 60 min às 10:00 +
 * intervalo de 15 → o próximo começa às 11:15 ou depois). Vale para todos os serviços; um intervalo
 * PRÓPRIO de um serviço, se um dia for preciso, entra como coluna opcional em `servicos_oferecidos`
 * que, quando preenchida, substitui esta — sem mudar nada aqui.
 */
export const configuracoesAgenda = pgTable(
  "configuracoes_agenda",
  {
    // Uma configuração por AGENDA: a chave (desde a 0068; antes era o perfil).
    agendaId: uuid()
      .primaryKey()
      .references(() => agendas.id, { onDelete: "cascade" }),
    // Opcional (0068): o Perfil Profissional da MESMA identidade, quando existe. A agenda vive sem ele.
    perfilId: uuid().references(() => perfisProfissionais.id, { onDelete: "cascade" }),
    // Quanto antes do horário o cliente precisa marcar (0 = até a hora).
    antecedenciaMinimaMinutos: integer().notNull().default(60),
    // Até quantos dias à frente aceita marcação.
    janelaMaximaDias: integer().notNull().default(30),
    intervaloMinutos: integer().notNull().default(0),
    // Lembretes ao cliente antes do atendimento, em minutos (decrescente). Hoje: 24 h e/ou 1 h.
    lembretesMinutos: integer().array().notNull().default(sql`'{1440,60}'::integer[]`),
    // Até quanto antes do início o CLIENTE ainda cancela/reagenda (0 = até o horário começar). Vale para
    // NOVOS agendamentos: cada agendamento guarda a sua cópia (`agendamentos`, mesma coluna).
    antecedenciaAlteracaoClienteMinutos: integer().notNull().default(0),
    // De quanto em quanto tempo saem os horários de INÍCIO (15, 30 ou 60), contados da meia-noite local.
    // Não é duração nem intervalo. 15 = o comportamento de sempre (PASSO_HORARIOS_AGENDA_MINUTOS).
    passoHorariosMinutos: integer().notNull().default(15),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (tabela) => [
    // Até 7 dias de antecedência; janela de 1 a 180 dias; intervalo de até 2 h.
    check("configuracoes_agenda_antecedencia_valida", sql`${tabela.antecedenciaMinimaMinutos} between 0 and 10080`),
    check("configuracoes_agenda_janela_valida", sql`${tabela.janelaMaximaDias} between 1 and 180`),
    check("configuracoes_agenda_intervalo_valido", sql`${tabela.intervaloMinutos} between 0 and 120`),
    check("configuracoes_agenda_alteracao_cliente_valida", sql`${tabela.antecedenciaAlteracaoClienteMinutos} between 0 and 10080`),
    // Só os passos oferecidos (OPCOES_PASSO_HORARIOS_MINUTOS em @jaa/contratos).
    check("configuracoes_agenda_passo_horarios_valido", sql`${tabela.passoHorariosMinutos} in (15, 30, 60)`),
    // Só os lembretes oferecidos (LEMBRETES_AGENDAMENTO_MINUTOS em @jaa/contratos).
    check("configuracoes_agenda_lembretes_validos", sql`${tabela.lembretesMinutos} <@ '{1440,60}'::integer[] and cardinality(${tabela.lembretesMinutos}) <= 2`),
  ],
);

/**
 * BLOQUEIO DA AGENDA: exceção da grade semanal numa data (ou num período de datas), sem mexer nela.
 *
 * - dia(s) inteiro(s): `hora_inicio` e `hora_fim` nulos (folga, férias de `data_inicio` a `data_fim`);
 * - só um trecho do dia: horas preenchidas e uma data só (consulta médica 14:00–15:30).
 *
 * Datas e horas são LOCAIS do perfil (o mesmo `fuso_horario` da grade semanal), como a própria grade:
 * "dia 20 inteiro" é o dia 20 de quem trabalha, nunca um instante UTC. Fim da hora é exclusivo;
 * 24:00 = até o fim do dia. Bloqueios podem se sobrepor: vale a união. `motivo` é só do profissional.
 */
export const bloqueiosAgenda = pgTable(
  "bloqueios_agenda",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    agendaId: uuid()
      .notNull()
      .references(() => agendas.id, { onDelete: "cascade" }),
    // Opcional (0068): o Perfil Profissional da MESMA identidade, quando existe. A agenda vive sem ele.
    perfilId: uuid().references(() => perfisProfissionais.id, { onDelete: "cascade" }),
    dataInicio: date().notNull(),
    dataFim: date().notNull(),
    horaInicio: time(),
    horaFim: time(),
    motivo: text(),
    // Imprevisto (0073), não folga planejada: quem bloqueou decide o que fazer com os atendimentos afetados.
    extraordinario: boolean().notNull().default(false),
    // Na agenda da EMPRESA, o bloqueio pode ser de UM profissional (o vínculo); sem ele, vale para a empresa toda.
    vinculoId: uuid().references(() => vinculosProfissionais.id, { onDelete: "cascade" }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    // "Bloqueios deste perfil a partir de hoje" (a consulta de sempre e a da reserva futura).
    index("bloqueios_agenda_perfil_fim_idx").on(tabela.perfilId, tabela.dataFim),
    index("bloqueios_agenda_agenda_fim_idx").on(tabela.agendaId, tabela.dataFim),
    check("bloqueios_agenda_datas_em_ordem", sql`${tabela.dataFim} >= ${tabela.dataInicio}`),
    // Um bloqueio cobre no máximo um ano (férias longas cabem; "para sempre" é desligar o perfil).
    check("bloqueios_agenda_ate_um_ano", sql`${tabela.dataFim} - ${tabela.dataInicio} <= 366`),
    check(
      "bloqueios_agenda_horas_coerentes",
      sql`(${tabela.horaInicio} is null and ${tabela.horaFim} is null)
       or (${tabela.horaInicio} is not null and ${tabela.horaFim} is not null and ${tabela.dataInicio} = ${tabela.dataFim}
           and ${tabela.horaInicio} < ${tabela.horaFim} and ${tabela.horaFim} <= '24:00'::time
           and extract(second from ${tabela.horaInicio}) = 0 and extract(second from ${tabela.horaFim}) = 0)`,
    ),
    check("bloqueios_agenda_motivo_valido", sql`${tabela.motivo} is null or (char_length(${tabela.motivo}) between 1 and 80 and ${tabela.motivo} = btrim(${tabela.motivo}))`),
  ],
);
