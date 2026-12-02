import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import { agendas } from "../agendas/agendas.js";
import { identidades } from "../identidades/identidades.js";
import { perfisProfissionais } from "../profissionais/perfis-profissionais.js";
import { servicosPropostaVinculo, vinculosProfissionais } from "../equipe/vinculos-profissionais.js";
import { servicosOferecidos } from "../profissionais/servicos-oferecidos.js";

/*
 * Estados do AGENDAMENTO. Nasce `confirmado` (confirmação automática nesta versão); `cancelado` libera o
 * horário; `concluido` e `nao_compareceu` encerram um atendimento que já aconteceu. As transições
 * permitidas estão em `TRANSICOES_STATUS_AGENDAMENTO` (@jaa/contratos).
 */
export const statusAgendamento = pgEnum("status_agendamento", ["confirmado", "cancelado", "concluido", "nao_compareceu"]);

// Quem fez algo no agendamento: o CLIENTE ou o PROFISSIONAL (sempre a partir da sessão, nunca do corpo).
// `empresa` (0072): a empresa pela qual o atendimento foi marcado (vínculo profissional ↔ empresa).
export const papelNoAgendamento = pgEnum("papel_no_agendamento", ["cliente", "profissional", "empresa"]);

/**
 * AGENDAMENTO JAA: um cliente reservou um horário de um SERVIÇO OFERECIDO de um Perfil Profissional.
 *
 * - O horário é da AGENDA inteira (hoje, a pessoa): dois agendamentos não-cancelados da mesma agenda
 *   nunca se cruzam, contando o intervalo da agenda depois de cada um — garantido pelo TRIGGER
 *   `agendamentos_sem_conflito` (0054; pela agenda desde a 0067), que trava a linha da agenda antes de
 *   conferir, então duas confirmações simultâneas nunca gravam horários que se cruzam;
 * - SNAPSHOT do que foi contratado (nome do serviço e da atividade, preço, duração, fuso): o histórico
 *   não muda quando o profissional edita o serviço;
 * - FKs RESTRICT: serviço, perfil e cliente com agendamento não somem por cascata — o histórico fica.
 *   O serviço é ligado JUNTO com o perfil (FK composta): nunca aponta para serviço de outra pessoa;
 * - `id_cliente` = a TENTATIVA de confirmação: repetir não duplica (mesmo padrão do Pedido).
 */
export const agendamentos = pgTable(
  "agendamentos",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    // Opcional (0068): o perfil do serviço, quando há (imutável como o resto do que foi contratado).
    perfilId: uuid().references(() => perfisProfissionais.id, { onDelete: "restrict" }),
    // A agenda do serviço (obrigatória): é por ela que o domínio da agenda lê e confere.
    agendaId: uuid().notNull().references(() => agendas.id, { onDelete: "restrict" }),
    /*
     * O serviço contratado. Direto com o profissional: o serviço oferecido da agenda (como sempre). Pela
     * EMPRESA (0072): a oferta do vínculo (`servico_vinculo_id`, versão vigente na hora de marcar) e o
     * vínculo — exatamente uma das duas origens. A agenda continua sendo a FÍSICA do profissional.
     */
    servicoOferecidoId: uuid(),
    vinculoId: uuid().references(() => vinculosProfissionais.id, { onDelete: "restrict" }),
    servicoVinculoId: uuid(),
    /*
     * O cliente. Com conta no Jaaa: a identidade dele. SEM conta (0078; marcado pela recepção ou pelo próprio
     * profissional, presencial ou por telefone): só nome (e telefone opcional), como SNAPSHOT do agendamento —
     * nenhuma conta, identidade ou cadastro paralelo é criado. Exatamente um dos dois (CHECK abaixo).
     */
    clienteIdentidadeId: uuid().references(() => identidades.id, { onDelete: "restrict" }),
    clienteExternoNome: text(),
    clienteExternoTelefone: text(),
    inicio: timestamp({ withTimezone: true }).notNull(),
    fim: timestamp({ withTimezone: true }).notNull(),
    status: statusAgendamento().notNull().default("confirmado"),
    servicoNome: text().notNull(),
    atividadeNome: text().notNull(),
    precoCentavos: integer().notNull(),
    duracaoMinutos: integer().notNull(),
    // Fuso do profissional na confirmação: é nele que "dia 20, 10:00" foi combinado.
    fusoHorario: text().notNull(),
    // SNAPSHOT da política de alteração pelo cliente quando ele marcou (0 = até o início). Nunca muda.
    antecedenciaAlteracaoClienteMinutos: integer().notNull().default(0),
    // Do cliente para o profissional; privado entre os dois.
    observacao: text(),
    idCliente: uuid().notNull(),
    // Cancelamento: quando e por qual lado (o detalhe, com a identidade, está no histórico).
    canceladoEm: timestamp({ withTimezone: true }),
    canceladoPor: papelNoAgendamento(),
    motivoCancelamento: text(),
    /*
     * OPERAÇÃO (0073). Nada é digitado: cada instante é o momento em que alguém agiu, e a ETAPA (chegou, em
     * atendimento) é derivada deles — `status` segue `confirmado` até o desfecho. Antigos ficam nulos.
     */
    chegadaEm: timestamp({ withTimezone: true }),
    chegadaPor: papelNoAgendamento(),
    inicioRealEm: timestamp({ withTimezone: true }),
    inicioRealPor: papelNoAgendamento(),
    conclusaoRealEm: timestamp({ withTimezone: true }),
    naoCompareceuEm: timestamp({ withTimezone: true }),
    // Serviço extra autorizado alonga a reserva: `fim` = início + duração contratada + estes minutos.
    minutosExtras: integer().notNull().default(0),
    // Encaixe: o cliente chegou sem hora marcada.
    encaixe: boolean().notNull().default(false),
    // Quem administra aceitou passar por cima do próximo compromisso ("pode atrasar"); só o INÍCIO precisa estar livre.
    riscoAceitoEm: timestamp({ withTimezone: true }),
    // O cliente aceita qualquer profissional: a empresa pode trocar sem pedir de novo.
    aceitaOutroProfissional: boolean().notNull().default(false),
    // Depois de uma troca: quem foi escolhido primeiro (o histórico guarda cada passo).
    profissionalOriginalId: uuid().references(() => identidades.id, { onDelete: "restrict" }),
    // "Agendar retorno": de qual atendimento concluído este nasceu.
    retornoDeId: uuid().references((): AnyPgColumn => agendamentos.id, { onDelete: "set null" }),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (tabela) => [
    foreignKey({
      name: "agendamentos_servico_do_perfil_fk",
      columns: [tabela.servicoOferecidoId, tabela.perfilId],
      foreignColumns: [servicosOferecidos.id, servicosOferecidos.perfilId],
    }).onDelete("restrict"),
    foreignKey({
      name: "agendamentos_servico_da_agenda_fk",
      columns: [tabela.servicoOferecidoId, tabela.agendaId],
      foreignColumns: [servicosOferecidos.id, servicosOferecidos.agendaId],
    }).onDelete("restrict"),
    foreignKey({
      name: "agendamentos_oferta_do_vinculo_fk",
      columns: [tabela.servicoVinculoId, tabela.vinculoId],
      foreignColumns: [servicosPropostaVinculo.id, servicosPropostaVinculo.vinculoId],
    }).onDelete("restrict"),
    check(
      "agendamentos_origem_do_servico",
      sql`(${tabela.servicoVinculoId} is null) = (${tabela.vinculoId} is null) and (${tabela.servicoOferecidoId} is null) <> (${tabela.servicoVinculoId} is null)`,
    ),
    // Agenda da Equipe: os atendimentos de cada vínculo por horário.
    index("agendamentos_vinculo_inicio_idx").on(tabela.vinculoId, tabela.inicio).where(sql`${tabela.vinculoId} is not null`),
    uniqueIndex("agendamentos_id_cliente_por_identidade_unico").on(tabela.clienteIdentidadeId, tabela.idCliente),
    // Cliente sem conta: a mesma tentativa (`id_cliente`) não duplica, dentro da agenda.
    uniqueIndex("agendamentos_id_cliente_externo_unico").on(tabela.agendaId, tabela.idCliente).where(sql`${tabela.clienteIdentidadeId} is null`),
    check("agendamentos_cliente_unico", sql`(${tabela.clienteIdentidadeId} is null) = (${tabela.clienteExternoNome} is not null) and (${tabela.clienteExternoTelefone} is null or ${tabela.clienteExternoNome} is not null)`),
    check(
      "agendamentos_cliente_externo_valido",
      sql`(${tabela.clienteExternoNome} is null or (char_length(${tabela.clienteExternoNome}) between 1 and 80 and ${tabela.clienteExternoNome} = btrim(${tabela.clienteExternoNome}))) and (${tabela.clienteExternoTelefone} is null or ${tabela.clienteExternoTelefone} ~ '^\\+55[0-9]{10,11}$')`,
    ),
    // Ocupação do perfil (disponibilidade e conflito): só o que ainda prende o horário.
    index("agendamentos_perfil_inicio_ativos_idx").on(tabela.perfilId, tabela.inicio).where(sql`${tabela.status} <> 'cancelado'`),
    // A mesma ocupação, pela agenda (as fases seguintes leem por aqui).
    index("agendamentos_agenda_inicio_ativos_idx").on(tabela.agendaId, tabela.inicio).where(sql`${tabela.status} <> 'cancelado'`),
    index("agendamentos_cliente_inicio_idx").on(tabela.clienteIdentidadeId, tabela.inicio),
    // Rotina de lembretes: os confirmados que começam nas próximas horas.
    index("agendamentos_confirmados_inicio_idx").on(tabela.inicio).where(sql`${tabela.status} = 'confirmado'`),
    check("agendamentos_fim_depois_do_inicio", sql`${tabela.fim} > ${tabela.inicio}`),
    check("agendamentos_duracao_coerente", sql`${tabela.duracaoMinutos} between 5 and 720 and ${tabela.minutosExtras} >= 0 and ${tabela.fim} = ${tabela.inicio} + make_interval(mins => ${tabela.duracaoMinutos} + ${tabela.minutosExtras})`),
    check(
      "agendamentos_operacao_coerente",
      sql`(${tabela.chegadaEm} is null) = (${tabela.chegadaPor} is null) and (${tabela.inicioRealEm} is null) = (${tabela.inicioRealPor} is null)
        and (${tabela.conclusaoRealEm} is null or ${tabela.status}::text = 'concluido')
        and (${tabela.naoCompareceuEm} is null or ${tabela.status}::text = 'nao_compareceu')
        and (${tabela.motivoCancelamento} is null or ${tabela.status}::text = 'cancelado')
        and (${tabela.status}::text <> 'nao_compareceu' or (${tabela.chegadaEm} is null and ${tabela.inicioRealEm} is null))
        and (${tabela.status}::text <> 'cancelado' or ${tabela.inicioRealEm} is null)`,
    ),
    check("agendamentos_motivo_cancelamento_valido", sql`${tabela.motivoCancelamento} is null or (char_length(${tabela.motivoCancelamento}) between 1 and 200 and ${tabela.motivoCancelamento} = btrim(${tabela.motivoCancelamento}))`),
    check("agendamentos_cancelamento_coerente", sql`(${tabela.status}::text = 'cancelado') = (${tabela.canceladoEm} is not null and ${tabela.canceladoPor} is not null)`),
    check("agendamentos_preco_positivo", sql`${tabela.precoCentavos} > 0`),
    check("agendamentos_alteracao_cliente_valida", sql`${tabela.antecedenciaAlteracaoClienteMinutos} between 0 and 10080`),
    check("agendamentos_observacao_valida", sql`${tabela.observacao} is null or (char_length(${tabela.observacao}) between 1 and 500 and ${tabela.observacao} = btrim(${tabela.observacao}))`),
    check("agendamentos_textos_validos", sql`char_length(${tabela.servicoNome}) between 1 and 60 and char_length(${tabela.atividadeNome}) between 1 and 80 and char_length(${tabela.fusoHorario}) between 1 and 64`),
  ],
);

// O que aconteceu com o agendamento. `confirmado` = nasceu (confirmação automática).
// `chegou` em diante (0073): a operação do dia; a etapa do atendimento é DERIVADA destes fatos.
export const eventoAgendamento = pgEnum("evento_agendamento", ["confirmado", "reagendado", "cancelado", "concluido", "nao_compareceu", "chegou", "iniciado", "servico_extra", "profissional_trocado", "risco_aceito", "desconto_aplicado"]);

/**
 * HISTÓRICO do agendamento: um evento por mudança, só ACRESCENTADO (o trigger
 * `historico_agendamento_imutavel` recusa alteração). Quem fez (identidade e papel) e quando; no
 * reagendamento, o horário de antes e o de depois. Nenhuma rota altera ou apaga eventos.
 */
export const historicoAgendamento = pgTable(
  "historico_agendamento",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    agendamentoId: uuid()
      .notNull()
      .references(() => agendamentos.id, { onDelete: "cascade" }),
    evento: eventoAgendamento().notNull(),
    autorIdentidadeId: uuid()
      .notNull()
      .references(() => identidades.id, { onDelete: "restrict" }),
    autorPapel: papelNoAgendamento().notNull(),
    inicioAnterior: timestamp({ withTimezone: true }),
    fimAnterior: timestamp({ withTimezone: true }),
    inicioNovo: timestamp({ withTimezone: true }),
    fimNovo: timestamp({ withTimezone: true }),
    // O que mudou além do horário, com o que já é público no agendamento (de/para, serviço extra, como foi aceito).
    detalhe: text(),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (tabela) => [
    index("historico_agendamento_agendamento_idx").on(tabela.agendamentoId, tabela.id),
    // Horários só (e sempre) no reagendamento.
    check(
      "historico_agendamento_horarios_coerentes",
      sql`(${tabela.evento}::text = 'reagendado') = (${tabela.inicioAnterior} is not null and ${tabela.fimAnterior} is not null and ${tabela.inicioNovo} is not null and ${tabela.fimNovo} is not null)`,
    ),
  ],
);
