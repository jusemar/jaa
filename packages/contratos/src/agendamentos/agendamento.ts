import * as z from "zod";
import { dataLocalSchema } from "../pedidos/periodo-pedidos.ts";
import { diasDisponiveisServicoSchema } from "../profissionais/disponibilidade.ts";
import { clienteExternoEntradaSchema, clienteExternoSchema } from "./cliente-externo.ts";
import { etapaDoAtendimento, eventoHistoricoOperacionalSchema, operacaoAtendimentoSchema, observacaoInternaSchema, podeConcluir, podeMarcarNaoCompareceu } from "./atendimento.ts";

/*
 * AGENDAMENTO JAA — o cliente reserva um horário de um SERVIÇO OFERECIDO de um profissional.
 *
 * O cliente só diz QUAL serviço, de QUEM e QUANDO (o instante de início que a disponibilidade mostrou),
 * mais uma observação opcional. Preço, duração, perfil, fim e status são do SERVIDOR, que também
 * recalcula a disponibilidade inteira na confirmação: o horário mostrado antes nunca é prova de nada.
 *
 * A entrada não depende de sessão nem de estado guardado: depois de entrar/criar conta, o cliente pode
 * reenviar EXATAMENTE a mesma confirmação (mesmo `idCliente`), e ela nasce uma vez só.
 */

export const STATUS_AGENDAMENTO = ["confirmado", "cancelado", "concluido", "nao_compareceu"] as const;

export const statusAgendamentoSchema = z.enum(STATUS_AGENDAMENTO);

export type StatusAgendamento = z.infer<typeof statusAgendamentoSchema>;

export const ROTULO_STATUS_AGENDAMENTO: Record<StatusAgendamento, string> = {
  confirmado: "Confirmado",
  cancelado: "Cancelado",
  concluido: "Concluído",
  nao_compareceu: "Não compareceu",
};

/**
 * Máquina de estados: nasce `confirmado` (confirmação automática nesta versão) e termina em um dos
 * outros três. Estados finais não voltam. Novos estados (ex.: aguardando confirmação) entram aqui.
 */
export const TRANSICOES_STATUS_AGENDAMENTO: Record<StatusAgendamento, readonly StatusAgendamento[]> = {
  confirmado: ["cancelado", "concluido", "nao_compareceu"],
  cancelado: [],
  concluido: [],
  nao_compareceu: [],
};

export function podeMudarStatusAgendamento(de: StatusAgendamento, para: StatusAgendamento): boolean {
  return TRANSICOES_STATUS_AGENDAMENTO[de].includes(para);
}

/*
 * Quem age (sempre derivado da sessão e da rota, nunca do corpo). `empresa` (0072) = a empresa pela qual
 * o atendimento foi marcado (vínculo profissional ↔ empresa): administra como o prestador.
 */
export const PAPEIS_NO_AGENDAMENTO = ["cliente", "profissional", "empresa"] as const;

export const papelNoAgendamentoSchema = z.enum(PAPEIS_NO_AGENDAMENTO);

export type PapelNoAgendamento = z.infer<typeof papelNoAgendamentoSchema>;

/*
 * AÇÕES de um agendamento `confirmado` (estados finais não têm nenhuma). O servidor manda a lista pronta
 * (`acoes`) e confere de novo em cada pedido: a tela só mostra o que já vem permitido.
 *
 * - CLIENTE: cancela e reagenda até o PRAZO do agendamento — o início menos a antecedência que valia
 *   quando ele marcou (`antecedenciaAlteracaoClienteMinutos`, SNAPSHOT: mudar a configuração depois não
 *   mexe em quem já marcou). O limite conta (prazo de 2 h para as 10:00 → até 08:00 inclusive) e, com
 *   prazo 0, vale até ANTES do início (09:59 sim, 10:00 não).
 * - PROFISSIONAL: cancela e reagenda até ANTES do início; a partir do início, só conclui ou marca
 *   "não compareceu".
 * Sempre pelo INSTANTE real do início (o fuso só muda como a hora é mostrada).
 */
export const ACOES_AGENDAMENTO = ["cancelar", "reagendar", "concluir", "nao_compareceu"] as const;

export const acaoAgendamentoSchema = z.enum(ACOES_AGENDAMENTO);

export type AcaoAgendamento = z.infer<typeof acaoAgendamentoSchema>;

type AgendamentoParaAcoes = { status: StatusAgendamento; inicio: Date; fim?: Date; antecedenciaAlteracaoClienteMinutos: number; chegadaEm?: Date | null; inicioRealEm?: Date | null };

/** Último instante em que o CLIENTE ainda altera (cancelar/reagendar): início − antecedência do snapshot. */
export const limiteAlteracaoCliente = (agendamento: Pick<AgendamentoParaAcoes, "inicio" | "antecedenciaAlteracaoClienteMinutos">): Date =>
  new Date(agendamento.inicio.getTime() - agendamento.antecedenciaAlteracaoClienteMinutos * 60_000);

/** O lado pode ainda cancelar/reagendar AGORA? (Antes do início sempre; o cliente, até o seu prazo.) */
export function podeAlterarAgendamento(agendamento: AgendamentoParaAcoes, papel: PapelNoAgendamento, agora: Date): boolean {
  // Em atendimento não há mais o que cancelar ou mudar de horário.
  if (agendamento.status !== "confirmado" || agendamento.inicioRealEm || agora.getTime() >= agendamento.inicio.getTime()) return false;
  return papel !== "cliente" || agora.getTime() <= limiteAlteracaoCliente(agendamento).getTime();
}

export function acoesPermitidas(agendamento: AgendamentoParaAcoes, papel: PapelNoAgendamento, agora: Date): AcaoAgendamento[] {
  if (agendamento.status !== "confirmado") return [];
  if (podeAlterarAgendamento(agendamento, papel, agora)) return ["cancelar", "reagendar"];
  if (papel === "cliente") return [];
  const fatos = { ...agendamento, fim: agendamento.fim ?? agendamento.inicio };
  const acoes: AcaoAgendamento[] = [];
  // Passou do horário com o cliente presente e sem iniciar: quem administra ainda pode cancelar (imprevisto).
  if (etapaDoAtendimento(fatos) === "chegou") acoes.push("cancelar");
  if (podeConcluir(fatos, agora)) acoes.push("concluir");
  if (podeMarcarNaoCompareceu(fatos, agora)) acoes.push("nao_compareceu");
  return acoes;
}

/** Quem administra pode cancelar agora? (Antes do início, ou com o cliente presente e o atendimento não iniciado.) */
export const provedorPodeCancelar = (agendamento: AgendamentoParaAcoes, agora: Date) =>
  podeAlterarAgendamento(agendamento, "profissional", agora) || (agendamento.status === "confirmado" && !agendamento.inicioRealEm && Boolean(agendamento.chegadaEm));

/** O agendamento ainda prende o horário do profissional? (Cancelado libera.) */
export const statusOcupaHorario = (status: StatusAgendamento) => status !== "cancelado";

// Mantido em sincronia com o CHECK `agendamentos_observacao_valida`.
export const OBSERVACAO_AGENDAMENTO_TAMANHO_MAXIMO = 500;

export const observacaoAgendamentoSchema = z
  .string()
  .transform((valor) => valor.normalize("NFC").trim())
  .pipe(
    z
      .string()
      .refine((valor) => [...valor].length <= OBSERVACAO_AGENDAMENTO_TAMANHO_MAXIMO, `A observação deve ter no máximo ${OBSERVACAO_AGENDAMENTO_TAMANHO_MAXIMO} caracteres.`)
      .refine((valor) => !/[\p{Cc}]/u.test(valor.replace(/[\n\r\t]/g, "")), "A observação contém caracteres inválidos."),
  )
  .transform((valor) => (valor === "" ? null : valor));

export const confirmarAgendamentoEntradaSchema = z
  .object({
    // Tentativa de confirmação: repetir com o mesmo valor devolve o MESMO agendamento.
    idCliente: z.uuid(),
    // Identidade PÚBLICA do profissional (a mesma da busca e da agenda pública).
    profissionalIdentidadeId: z.uuid(),
    servicoId: z.uuid(),
    // O `inicio` de um horário da disponibilidade (ISO). Só vale se ainda estiver livre.
    inicio: z.iso.datetime({ offset: true }),
    observacao: observacaoAgendamentoSchema.optional(),
  })
  .strict();

export type ConfirmarAgendamentoEntrada = z.input<typeof confirmarAgendamentoEntradaSchema>;


/**
 * O PROFISSIONAL agenda um cliente (`POST /profissional/agendamentos`): combinou direto com ele e marca
 * na própria Agenda. Mesmo agendamento confirmado de sempre; o profissional vem da SESSÃO e o cliente é
 * uma identidade pessoal com conta no Jaaa (pela conversa ou pelos Contatos/busca).
 */
export const agendarClienteEntradaSchema = z
  .object({
    idCliente: z.uuid(),
    // Cliente com conta no Jaaa…
    clienteIdentidadeId: z.uuid().optional(),
    // …OU sem conta (campo novo; exatamente um dos dois).
    clienteExterno: clienteExternoEntradaSchema.optional(),
    servicoId: z.uuid(),
    inicio: z.iso.datetime({ offset: true }),
    observacao: observacaoAgendamentoSchema.optional(),
    // "Agendar retorno": o atendimento concluído de onde este nasceu.
    retornoDeId: z.uuid().optional(),
  })
  .strict()
  .refine((dados) => (dados.clienteIdentidadeId === undefined) !== (dados.clienteExterno === undefined), "Escolha o cliente: com conta no Jaaa ou sem conta.");

export type AgendarClienteEntrada = z.input<typeof agendarClienteEntradaSchema>;

export const parteAgendamentoSchema = z.object({ identidadeId: z.uuid(), nomeExibicao: z.string(), nomeUsuario: z.string() }).strict();

const parteSchema = parteAgendamentoSchema;

/**
 * O agendamento como CLIENTE e PROFISSIONAL o veem (cada um só os seus). Seguro: nada de id de perfil,
 * de atividade, grade ou dado interno; das duas partes, só o que já é público (nome e @usuario).
 * `papel` = de que lado quem pergunta está; `acoes` = o que ele pode fazer AGORA.
 */
export const agendamentoSchema = z
  .object({
    id: z.uuid(),
    status: statusAgendamentoSchema,
    inicio: z.iso.datetime(),
    fim: z.iso.datetime(),
    // Dia e hora LOCAIS do profissional, como foram combinados.
    data: z.string(),
    hora: z.string(),
    fusoHorario: z.string(),
    servico: z.object({ nome: z.string(), precoCentavos: z.number().int(), duracaoMinutos: z.number().int() }).strict(),
    atividade: z.object({ nome: z.string() }).strict(),
    profissional: parteSchema,
    /*
     * Com conta: a identidade do cliente. SEM conta (marcado pela recepção ou pelo profissional): o mesmo formato,
     * com o id do agendamento e @usuario vazio — e o nome/telefone de verdade em `clienteExterno`.
     */
    cliente: parteSchema,
    // Campo novo (apps antigos o ignoram). Cliente sem conta no Jaaa: nada de conversa, aviso ou contato com ele.
    clienteExterno: clienteExternoSchema.nullable().optional(),
    // Marcado por uma EMPRESA (vínculo profissional ↔ empresa): qual. null = atendimento direto com o profissional.
    empresa: parteSchema.nullable().optional(),
    observacao: z.string().nullable(),
    criadoEm: z.iso.datetime(),
    papel: papelNoAgendamentoSchema,
    cancelamento: z.object({ por: papelNoAgendamentoSchema, em: z.iso.datetime() }).strict().nullable(),
    acoes: z.array(acaoAgendamentoSchema),
    /*
     * Só para o CLIENTE e só enquanto ele ainda pode cancelar/reagendar: até quando (instante). Com
     * prazo 0 é o próprio início ("até o horário do atendimento"). Depois do prazo: null — a tela não
     * promete o que já não vale.
     */
    alteracaoClienteAte: z.object({ instante: z.iso.datetime(), ateOInicio: z.boolean() }).strict().nullable(),
    // A operação do dia (etapa, tempos reais, extras, ofertas). Campo novo: apps antigos o ignoram.
    operacao: operacaoAtendimentoSchema.optional(),
  })
  .strict();

export type Agendamento = z.infer<typeof agendamentoSchema>;

/* ---------- Histórico ---------- */

export const EVENTOS_AGENDAMENTO = ["confirmado", "reagendado", "cancelado", "concluido", "nao_compareceu"] as const;

export const eventoAgendamentoSchema = z.enum(EVENTOS_AGENDAMENTO);

export type EventoAgendamento = z.infer<typeof eventoAgendamentoSchema>;

const horarioLocalSchema = z.object({ data: z.string(), hora: z.string() }).strict();

// Quem e quando; no reagendamento, de quando para quando (dia e hora LOCAIS do agendamento).
export const eventoHistoricoAgendamentoSchema = z
  .object({
    evento: eventoAgendamentoSchema,
    em: z.iso.datetime(),
    por: papelNoAgendamentoSchema,
    anterior: horarioLocalSchema.nullable(),
    novo: horarioLocalSchema.nullable(),
  })
  .strict();

export type EventoHistoricoAgendamento = z.infer<typeof eventoHistoricoAgendamentoSchema>;

export const detalheAgendamentoSchema = z
  .object({
    agendamento: agendamentoSchema,
    // Só os eventos que o app 0.7.0 conhece (ele não saberia descrever os novos).
    historico: z.array(eventoHistoricoAgendamentoSchema),
    // Todos, com os da operação: é o que os apps atuais mostram.
    historicoOperacional: z.array(eventoHistoricoOperacionalSchema).optional(),
  })
  .strict();

export type DetalheAgendamento = z.infer<typeof detalheAgendamentoSchema>;

/* ---------- Listas ---------- */

// "proximos" = confirmados que ainda não terminaram; "anteriores" = o resto (passados, cancelados, finalizados).
export const SITUACOES_LISTA_AGENDAMENTOS = ["proximos", "anteriores"] as const;

export const TAMANHO_PAGINA_AGENDAMENTOS = 20;

/*
 * PAGINAÇÃO COM TOTAL (opcional e aditiva): quem manda `porPagina` (10, 20 ou 50) recebe também o total
 * e o número de páginas (`listaAgendamentosPaginadaSchema`). Sem `porPagina`, a resposta é a de sempre
 * (`listaAgendamentosSchema`, páginas de TAMANHO_PAGINA_AGENDAMENTOS) — apps já instalados não mudam.
 */
export const OPCOES_POR_PAGINA_AGENDAMENTOS = [10, 20, 50] as const;

export const POR_PAGINA_PADRAO_AGENDAMENTOS = 10;

/*
 * ORDEM (opcional): sem ela, Próximos vêm do mais cedo ao mais tarde e Anteriores do mais recente ao
 * mais antigo (o de sempre). `desc` = do mais tarde/recente ao mais cedo/antigo; `asc`, o contrário.
 * Empate no mesmo início é desfeito pelo id, na mesma direção — a ordem nunca muda entre páginas.
 */
export const ORDENS_LISTA_AGENDAMENTOS = ["asc", "desc"] as const;

export type OrdemListaAgendamentos = (typeof ORDENS_LISTA_AGENDAMENTOS)[number];

export const consultaListaAgendamentosSchema = z
  .object({
    situacao: z.enum(SITUACOES_LISTA_AGENDAMENTOS).default("proximos"),
    pagina: z.coerce.number().int().min(0).max(499).default(0),
    porPagina: z.coerce
      .number()
      .int()
      .refine((valor) => OPCOES_POR_PAGINA_AGENDAMENTOS.some((opcao) => opcao === valor), "Itens por página: 10, 20 ou 50.")
      .optional(),
    ordem: z.enum(ORDENS_LISTA_AGENDAMENTOS).optional(),
  })
  .strict();

export type ConsultaListaAgendamentos = z.input<typeof consultaListaAgendamentosSchema>;

export const listaAgendamentosSchema = z.object({ itens: z.array(agendamentoSchema), pagina: z.number().int(), temMais: z.boolean() }).strict();

export type ListaAgendamentos = z.infer<typeof listaAgendamentosSchema>;

// Com `porPagina`: a mesma lista, mais o total do conjunto (do lado e da situação) e quantas páginas há.
export const listaAgendamentosPaginadaSchema = z
  .object({
    itens: z.array(agendamentoSchema),
    pagina: z.number().int(),
    temMais: z.boolean(),
    porPagina: z.number().int(),
    total: z.number().int().min(0),
    totalPaginas: z.number().int().min(0),
  })
  .strict();

export type ListaAgendamentosPaginada = z.infer<typeof listaAgendamentosPaginadaSchema>;

/* ---------- Reagendamento ---------- */

// O novo início (de um horário que a consulta de horários para reagendar mostrou). Mesma duração contratada.
export const reagendarAgendamentoEntradaSchema = z.object({ inicio: z.iso.datetime({ offset: true }) }).strict();

export type ReagendarAgendamentoEntrada = z.input<typeof reagendarAgendamentoEntradaSchema>;

/*
 * DIAS PARA REAGENDAR (?mes=AAAA-MM): o MESMO calendário do novo agendamento, para UM agendamento — as
 * datas do mês em que a duração CONTRATADA cabe, sem contar o próprio agendamento como ocupação e com as
 * regras de quem pergunta (o profissional não fica preso à antecedência do cliente). Vem com a janela
 * (`primeiraData` = hoje no fuso do profissional; `ultimaData` = hoje + janela) para o calendário saber
 * o que é "fora do período". É uma visão do momento: o reagendamento recalcula tudo no servidor.
 */
export const diasParaReagendarSchema = z
  .object({
    ...diasDisponiveisServicoSchema.shape,
    primeiraData: z.string(),
    ultimaData: z.string(),
  })
  .strict();

export type DiasParaReagendar = z.infer<typeof diasParaReagendarSchema>;

/* ---------- Agenda do profissional (área "Agenda") ---------- */

/**
 * UM DIA da agenda do profissional: os agendamentos daquele dia LOCAL (todos os estados, em ordem de
 * horário) e os bloqueios que o alcançam. `hoje` = a data de hoje no fuso do perfil.
 * Os bloqueios (com o motivo) só aparecem aqui, para o próprio profissional.
 */
export const agendaDoDiaSchema = z
  .object({
    data: z.string(),
    hoje: z.string(),
    fusoHorario: z.string(),
    agendamentos: z.array(agendamentoSchema),
    bloqueios: z.array(
      z.object({ id: z.uuid(), dataInicio: z.string(), dataFim: z.string(), horaInicio: z.string().nullable(), horaFim: z.string().nullable(), motivo: z.string().nullable() }).strict(),
    ),
  })
  .strict();

export type AgendaDoDia = z.infer<typeof agendaDoDiaSchema>;

// Sem `data` = hoje (no fuso do perfil).
export const consultaAgendaDoDiaSchema = z.object({ data: dataLocalSchema.optional() }).strict();

/** O MÊS da agenda, para o calendário: em que dias há atendimento (não cancelado) e quais estão bloqueados. */
export const resumoMesAgendaSchema = z
  .object({
    mes: z.string(),
    hoje: z.string(),
    dias: z.array(z.object({ data: z.string(), agendamentos: z.number().int().min(0), bloqueio: z.enum(["dia", "parcial"]).nullable() }).strict()),
  })
  .strict();

export type ResumoMesAgenda = z.infer<typeof resumoMesAgendaSchema>;

export const consultaResumoMesSchema = z.object({ mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mês no formato AAAA-MM.") }).strict();

/** O atendimento depois de um bloqueio extraordinário: nada é cancelado; quem bloqueou decide o que fazer. */
export const resultadoBloqueioExtraordinarioSchema = z.object({ bloqueioId: z.uuid(), afetados: z.array(agendamentoSchema) }).strict();
export type ResultadoBloqueioExtraordinario = z.infer<typeof resultadoBloqueioExtraordinarioSchema>;

/** HISTÓRICO DO CLIENTE com quem pergunta: só os atendimentos DELE com esta empresa/profissional. */
export const historicoClienteSchema = z
  .object({
    itens: z.array(z.object({ agendamento: agendamentoSchema, observacoes: z.array(observacaoInternaSchema) }).strict()),
    pagina: z.number().int(),
    temMais: z.boolean(),
  })
  .strict();
export type HistoricoCliente = z.infer<typeof historicoClienteSchema>;
