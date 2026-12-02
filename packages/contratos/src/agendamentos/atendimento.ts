import * as z from "zod";
import { formaPagamentoClienteSchema, percentualBpSchema } from "../financeiro/regras.ts";
import { precoCentavosSchema } from "../produtos/produto.ts";
import { dataLocalSchema } from "../pedidos/periodo-pedidos.ts";
import { clienteExternoEntradaSchema } from "./cliente-externo.ts";

/*
 * ATENDIMENTO — a operação do agendamento no dia (Fase D). O `status` continua o de sempre (`confirmado` até
 * o desfecho: `concluido`, `cancelado`, `nao_compareceu`) e a ETAPA é DERIVADA dos fatos registrados
 * (`chegada_em`, `inicio_real_em`): não existe um segundo estado para divergir, e o APK 0.7.0, que só conhece
 * o status, continua funcionando. Quem registra e quando vêm sempre do servidor; nenhum tempo é digitado.
 *
 * Regras simples, sem configuração (o Jaaa orienta; quem administra decide):
 * - CHEGUEI pelo cliente: da hora anterior ao atendimento até o fim previsto. Profissional e empresa
 *   registram a qualquer momento antes do início real;
 * - INICIAR: profissional e empresa. Até 15 min antes do previsto só registra; mais cedo que isso, a reserva
 *   ANDA para agora (senão o tempo real ficaria fora da agenda), e o conflito do banco confere;
 * - CONCLUIR: em atendimento, ou depois do horário previsto (o fluxo antigo, direto);
 * - NÃO COMPARECEU: profissional e empresa, sem chegada registrada, a partir de 15 min depois do início;
 * - ATRASO: em atendimento além do fim previsto. Nunca remaneja nada sozinho.
 */

export const ETAPAS_ATENDIMENTO = ["agendado", "chegou", "em_atendimento", "concluido", "cancelado", "nao_compareceu"] as const;
export const etapaAtendimentoSchema = z.enum(ETAPAS_ATENDIMENTO);
export type EtapaAtendimento = z.infer<typeof etapaAtendimentoSchema>;

export const ROTULO_ETAPA_ATENDIMENTO: Record<EtapaAtendimento, string> = {
  agendado: "Agendado",
  chegou: "Chegou",
  em_atendimento: "Em atendimento",
  concluido: "Concluído",
  cancelado: "Cancelado",
  nao_compareceu: "Não compareceu",
};

export const ROTULO_ETAPA_CLIENTE: Record<EtapaAtendimento, string> = { ...ROTULO_ETAPA_ATENDIMENTO, chegou: "Você chegou" };

export const JANELA_CHEGADA_CLIENTE_MINUTOS = 60;
export const TOLERANCIA_INICIO_ANTECIPADO_MINUTOS = 15;
export const TOLERANCIA_NAO_COMPARECEU_MINUTOS = 15;

type StatusBase = "confirmado" | "cancelado" | "concluido" | "nao_compareceu";
type Fatos = { status: StatusBase; chegadaEm?: Date | null; inicioRealEm?: Date | null };

export function etapaDoAtendimento({ status, chegadaEm, inicioRealEm }: Fatos): EtapaAtendimento {
  if (status !== "confirmado") return status;
  if (inicioRealEm) return "em_atendimento";
  return chegadaEm ? "chegou" : "agendado";
}

export const ACOES_OPERACIONAIS = ["cheguei", "registrar_chegada", "iniciar", "concluir", "nao_compareceu", "servico_extra", "antecipar", "trocar_profissional", "agendar_retorno"] as const;
export const acaoOperacionalSchema = z.enum(ACOES_OPERACIONAIS);
export type AcaoOperacional = z.infer<typeof acaoOperacionalSchema>;

type ParaAcoes = Fatos & { inicio: Date; fim: Date; vinculoId?: string | null };
const MINUTO = 60_000;

/** O cliente ainda/já pode dizer "Cheguei"? */
export const clientePodeChegar = (a: ParaAcoes, agora: Date) =>
  etapaDoAtendimento(a) === "agendado" && agora.getTime() >= a.inicio.getTime() - JANELA_CHEGADA_CLIENTE_MINUTOS * MINUTO && agora.getTime() <= a.fim.getTime();

export const podeMarcarNaoCompareceu = (a: ParaAcoes, agora: Date) => etapaDoAtendimento(a) === "agendado" && agora.getTime() >= a.inicio.getTime() + TOLERANCIA_NAO_COMPARECEU_MINUTOS * MINUTO;

export const podeConcluir = (a: ParaAcoes, agora: Date) => {
  const etapa = etapaDoAtendimento(a);
  return etapa === "em_atendimento" || ((etapa === "agendado" || etapa === "chegou") && a.inicio.getTime() <= agora.getTime());
};

/** O que cada lado pode fazer AGORA na operação (o servidor manda pronto e confere de novo em cada pedido). */
export function acoesOperacionais(a: ParaAcoes, papel: "cliente" | "profissional" | "empresa", agora: Date): AcaoOperacional[] {
  const etapa = etapaDoAtendimento(a);
  if (papel === "cliente") return clientePodeChegar(a, agora) ? ["cheguei"] : [];
  if (etapa === "concluido") return ["agendar_retorno"];
  const acoes: AcaoOperacional[] = [];
  if (etapa === "agendado") acoes.push("registrar_chegada");
  if (etapa === "agendado" || etapa === "chegou") acoes.push("iniciar");
  if (podeConcluir(a, agora)) acoes.push("concluir");
  if (podeMarcarNaoCompareceu(a, agora)) acoes.push("nao_compareceu");
  if (etapa === "em_atendimento" || etapa === "chegou") acoes.push("servico_extra");
  if ((etapa === "agendado" || etapa === "chegou") && a.inicio.getTime() > agora.getTime()) acoes.push("antecipar");
  if (papel === "empresa" && (etapa === "agendado" || etapa === "chegou") && a.vinculoId) acoes.push("trocar_profissional");
  return acoes;
}

/** Em atendimento além do fim previsto: quantos minutos (null = sem atraso). */
export function minutosDeAtraso(a: ParaAcoes, agora: Date): number | null {
  if (etapaDoAtendimento(a) !== "em_atendimento" || agora.getTime() <= a.fim.getTime()) return null;
  return Math.floor((agora.getTime() - a.fim.getTime()) / MINUTO);
}

/* ---------- Leitura ---------- */

const papelAutor = z.enum(["cliente", "profissional", "empresa"]);

export const SITUACOES_EXTRA = ["pendente", "autorizado", "recusado"] as const;
export const situacaoExtraSchema = z.enum(SITUACOES_EXTRA);
export type SituacaoExtra = z.infer<typeof situacaoExtraSchema>;

export const servicoExtraSchema = z
  .object({ id: z.uuid(), nome: z.string(), precoCentavos: z.number().int(), duracaoMinutos: z.number().int(), situacao: situacaoExtraSchema, autorizacao: z.enum(["jaaa", "presencial"]).nullable() })
  .strict();
export type ServicoExtra = z.infer<typeof servicoExtraSchema>;

export const TIPOS_OFERTA_ATENDIMENTO = ["antecipar", "trocar_profissional"] as const;
export const ofertaAtendimentoSchema = z
  .object({
    id: z.uuid(),
    tipo: z.enum(TIPOS_OFERTA_ATENDIMENTO),
    // Antecipar: o novo horário (LOCAL do atendimento). Trocar: quem passaria a atender.
    novaData: z.string().nullable(),
    novaHora: z.string().nullable(),
    profissionalNome: z.string().nullable(),
  })
  .strict();
export type OfertaAtendimento = z.infer<typeof ofertaAtendimentoSchema>;

/** Desconto em aberto ou aplicado, e o que quem olha pode fazer com ele. */
export const descontoDoAtendimentoSchema = z
  .object({
    id: z.uuid(),
    situacao: z.enum(["pendente", "aplicado"]),
    valorCentavos: z.number().int(),
    por: z.enum(["empresa", "profissional"]),
    aprovadoPor: z.enum(["empresa", "profissional"]).nullable(),
    em: z.iso.datetime(),
    motivo: z.string().nullable(),
    podeResponder: z.boolean(),
    podeRetirar: z.boolean(),
  })
  .strict();
export type DescontoDoAtendimento = z.infer<typeof descontoDoAtendimentoSchema>;

export const operacaoFinanceiraSchema = z
  .object({
    podeConcederDesconto: z.boolean(),
    limiteDescontoBp: z.number().int(),
    desconto: descontoDoAtendimentoSchema.nullable(),
  })
  .strict();
export type OperacaoFinanceira = z.infer<typeof operacaoFinanceiraSchema>;

/** A operação do atendimento, do lado de quem vê. Campo novo: apps antigos o ignoram. */
export const operacaoAtendimentoSchema = z
  .object({
    etapa: etapaAtendimentoSchema,
    acoes: z.array(acaoOperacionalSchema),
    chegadaEm: z.iso.datetime().nullable(),
    chegadaPor: papelAutor.nullable(),
    inicioRealEm: z.iso.datetime().nullable(),
    inicioRealPor: papelAutor.nullable(),
    conclusaoRealEm: z.iso.datetime().nullable(),
    atrasoMinutos: z.number().int().nullable(),
    encaixe: z.boolean(),
    riscoAceito: z.boolean(),
    aceitaOutroProfissional: z.boolean(),
    profissionalOriginal: z.string().nullable(),
    motivoCancelamento: z.string().nullable(),
    extras: z.array(servicoExtraSchema),
    // Contratado + extras autorizados.
    totalCentavos: z.number().int(),
    ofertaPendente: ofertaAtendimentoSchema.nullable(),
    retornoDeId: z.uuid().nullable(),
    // Quem administra: o que pré-preencher em "Agendar retorno" (a oferta vigente ou o serviço).
    retorno: z.object({ ofertaId: z.uuid().nullable(), servicoId: z.uuid().nullable(), empresaId: z.uuid().nullable() }).strict().nullable(),
    /*
     * O QUE O CLIENTE PAGA (0074): desconto aplicado, valor cobrado e, depois de concluir, a forma registrada.
     * Sem o desconto: `cobradoCentavos` = `totalCentavos`.
     */
    descontoCentavos: z.number().int().optional(),
    cobradoCentavos: z.number().int().optional(),
    formaPagamento: formaPagamentoClienteSchema.nullable().optional(),
    // O valor de `cobradoCentavos` já foi registrado na conclusão: é o que foi pago, não uma previsão.
    pagamentoRegistrado: z.boolean().optional(),
    // Só para quem administra um atendimento de vínculo com condições combinadas. Nunca chega ao cliente.
    financeiro: operacaoFinanceiraSchema.nullable().optional(),
  })
  .strict();
export type OperacaoAtendimento = z.infer<typeof operacaoAtendimentoSchema>;

export const EVENTOS_OPERACIONAIS = ["confirmado", "reagendado", "cancelado", "concluido", "nao_compareceu", "chegou", "iniciado", "servico_extra", "profissional_trocado", "risco_aceito", "desconto_aplicado"] as const;
export const eventoOperacionalSchema = z.enum(EVENTOS_OPERACIONAIS);
export type EventoOperacional = z.infer<typeof eventoOperacionalSchema>;

const horarioLocal = z.object({ data: z.string(), hora: z.string() }).strict();

export const eventoHistoricoOperacionalSchema = z
  .object({ evento: eventoOperacionalSchema, em: z.iso.datetime(), por: papelAutor, anterior: horarioLocal.nullable(), novo: horarioLocal.nullable(), detalhe: z.string().nullable() })
  .strict();
export type EventoHistoricoOperacional = z.infer<typeof eventoHistoricoOperacionalSchema>;

/* ---------- Comandos ---------- */

const textoCurto = (maximo: number) => z.string().transform((valor) => valor.normalize("NFC").trim()).pipe(z.string().max(maximo, `No máximo ${maximo} caracteres.`));

export const cancelarAtendimentoEntradaSchema = z.object({ motivo: textoCurto(200).optional() }).strict();
export const anteciparAtendimentoEntradaSchema = z.object({ inicio: z.iso.datetime({ offset: true }), presencial: z.boolean().optional() }).strict();
export const trocarProfissionalEntradaSchema = z.object({ vinculoId: z.uuid(), presencial: z.boolean().optional() }).strict();
export const adicionarExtraEntradaSchema = z
  .object({
    // Direto: um serviço da própria agenda. Pela empresa: uma oferta vigente do MESMO vínculo.
    servicoId: z.uuid(),
    precoCentavos: precoCentavosSchema.optional(),
    // "presencial": o cliente autorizou ali, na frente de quem registra; "pedir": ele responde pelo Jaaa.
    autorizacao: z.enum(["presencial", "pedir"]),
    aceitarRisco: z.boolean().optional(),
  })
  .strict();
/** Concluir: a forma como o cliente pagou é só um REGISTRO; nada é processado nem dado de cartão é guardado. */
export const concluirAtendimentoEntradaSchema = z.object({ formaPagamento: formaPagamentoClienteSchema.optional() }).strict();
export type ConcluirAtendimentoEntrada = z.input<typeof concluirAtendimentoEntradaSchema>;
/** Desconto no atendimento inteiro, em valor OU percentual (o servidor converte para centavos). */
export const concederDescontoEntradaSchema = z
  .object({
    idCliente: z.uuid(),
    valorCentavos: precoCentavosSchema.optional(),
    percentualBp: percentualBpSchema.optional(),
    motivo: textoCurto(200).optional(),
  })
  .strict()
  .refine((dados) => (dados.valorCentavos === undefined) !== (dados.percentualBp === undefined), "Informe o desconto em valor ou em percentual.");
export type ConcederDescontoEntrada = z.input<typeof concederDescontoEntradaSchema>;
export const observacaoInternaEntradaSchema = z.object({ texto: textoCurto(500).pipe(z.string().min(1, "Escreva a observação.")) }).strict();
export const observacaoInternaSchema = z.object({ id: z.uuid(), texto: z.string(), por: papelAutor, em: z.iso.datetime() }).strict();
export const listaObservacoesSchema = z.object({ itens: z.array(observacaoInternaSchema) }).strict();
export type ObservacaoInterna = z.infer<typeof observacaoInternaSchema>;

const HORA = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;
export const bloqueioExtraordinarioEntradaSchema = z
  .object({
    data: dataLocalSchema,
    // Sem horas = o dia inteiro.
    horaInicio: z.string().regex(HORA).optional(),
    horaFim: z.string().regex(HORA).optional(),
    motivo: textoCurto(80).optional(),
    // Empresa: de qual profissional (vínculo). Sem ele, a empresa inteira (ex.: equipamento, imprevisto geral).
    vinculoId: z.uuid().optional(),
  })
  .strict()
  .refine((dados) => (dados.horaInicio === undefined) === (dados.horaFim === undefined), "Informe início e fim, ou nenhum dos dois.")
  .refine((dados) => !dados.horaInicio || !dados.horaFim || dados.horaInicio < dados.horaFim, "O início precisa ser antes do fim.");

/* ---------- Encaixe ---------- */

export const SITUACOES_ENCAIXE = ["seguro", "risco", "conflito"] as const;
export const situacaoEncaixeSchema = z.enum(SITUACOES_ENCAIXE);
export type SituacaoEncaixe = z.infer<typeof situacaoEncaixeSchema>;

export const AVISO_ENCAIXE_COM_RISCO = "Este encaixe pode atrasar o próximo atendimento.";

export const consultaEncaixeSchema = z.object({ servicoId: z.uuid(), inicio: z.iso.datetime({ offset: true }).optional() }).strict();
export const analiseEncaixeSchema = z
  .object({
    situacao: situacaoEncaixeSchema,
    inicio: z.iso.datetime(),
    hora: z.string(),
    duracaoMinutos: z.number().int(),
    // Só QUANDO é o próximo compromisso: nunca de quem é.
    proximoCompromisso: z.string().nullable(),
    minutosLivres: z.number().int().nullable(),
  })
  .strict();
export type AnaliseEncaixe = z.infer<typeof analiseEncaixeSchema>;

export const registrarEncaixeEntradaSchema = z
  .object({
    idCliente: z.uuid(),
    // Cliente com conta no Jaaa OU sem conta (campo novo; exatamente um dos dois).
    clienteIdentidadeId: z.uuid().optional(),
    clienteExterno: clienteExternoEntradaSchema.optional(),
    servicoId: z.uuid(),
    inicio: z.iso.datetime({ offset: true }).optional(),
    aceitarRisco: z.boolean().optional(),
    observacao: z.string().max(500).optional(),
  })
  .strict()
  .refine((dados) => (dados.clienteIdentidadeId === undefined) !== (dados.clienteExterno === undefined), "Escolha o cliente: com conta no Jaaa ou sem conta.");
export type RegistrarEncaixeEntrada = z.input<typeof registrarEncaixeEntradaSchema>;

/* ---------- Fila de espera ---------- */

export const SITUACOES_FILA_ESPERA = ["aguardando", "chamado", "atendido", "pulado", "saiu"] as const;
export const situacaoFilaEsperaSchema = z.enum(SITUACOES_FILA_ESPERA);
export type SituacaoFilaEspera = z.infer<typeof situacaoFilaEsperaSchema>;
export const ROTULO_SITUACAO_FILA_ESPERA: Record<SituacaoFilaEspera, string> = { aguardando: "Aguardando", chamado: "Chamado", atendido: "Atendido", pulado: "Pulado", saiu: "Saiu da fila" };

export const entrarNaFilaEntradaSchema = z
  .object({
    // A identidade PÚBLICA de quem atende: a empresa ou o profissional.
    prestadorIdentidadeId: z.uuid(),
    // O serviço de base (`servicoId` da equipe pública, ou o id do serviço da agenda pública).
    servicoId: z.uuid(),
    // null = FILA FLEXÍVEL (qualquer profissional que faça o serviço).
    vinculoId: z.uuid().nullable(),
  })
  .strict();
export type EntrarNaFilaEntrada = z.input<typeof entrarNaFilaEntradaSchema>;

export const adicionarNaFilaEntradaSchema = z.object({ clienteIdentidadeId: z.uuid(), servicoId: z.uuid(), vinculoId: z.uuid().nullable() }).strict();
export type AdicionarNaFilaEntrada = z.input<typeof adicionarNaFilaEntradaSchema>;
export const trocarNaFilaEntradaSchema = z.object({ vinculoId: z.uuid().nullable() }).strict();
export const chamarProximoEntradaSchema = z.object({ vinculoId: z.uuid().optional() }).strict();
export const atenderDaFilaEntradaSchema = z.object({ idCliente: z.uuid(), vinculoId: z.uuid().optional(), aceitarRisco: z.boolean().optional() }).strict();

const parte = z.object({ identidadeId: z.uuid(), nomeExibicao: z.string(), nomeUsuario: z.string() }).strict();

export const entradaFilaSchema = z
  .object({
    id: z.uuid(),
    situacao: situacaoFilaEsperaSchema,
    posicao: z.number().int().nullable(),
    servico: z.object({ id: z.uuid(), nome: z.string() }).strict(),
    cliente: parte,
    profissionalDesejado: z.object({ vinculoId: z.uuid(), nomeExibicao: z.string() }).strict().nullable(),
    entrouEm: z.iso.datetime(),
    chamadoEm: z.iso.datetime().nullable(),
  })
  .strict();
export type EntradaFila = z.infer<typeof entradaFilaSchema>;
export const painelFilaSchema = z.object({ itens: z.array(entradaFilaSchema) }).strict();
export type PainelFila = z.infer<typeof painelFilaSchema>;

// O que o CLIENTE vê: a própria posição, nunca quem está na frente.
export const minhaEntradaFilaSchema = z
  .object({
    id: z.uuid(),
    situacao: situacaoFilaEsperaSchema,
    posicao: z.number().int().nullable(),
    prestador: z.object({ identidadeId: z.uuid(), nomeExibicao: z.string() }).strict(),
    servico: z.object({ id: z.uuid(), nome: z.string() }).strict(),
    profissionalDesejado: z.object({ vinculoId: z.uuid(), nomeExibicao: z.string() }).strict().nullable(),
    chamadoEm: z.iso.datetime().nullable(),
  })
  .strict();
export type MinhaEntradaFila = z.infer<typeof minhaEntradaFilaSchema>;
export const minhasFilasSchema = z.object({ itens: z.array(minhaEntradaFilaSchema) }).strict();
export type MinhasFilas = z.infer<typeof minhasFilasSchema>;

/* ---------- Histórico do cliente ---------- */

export const consultaHistoricoClienteSchema = z.object({ pagina: z.coerce.number().int().min(0).max(1000).optional() }).strict();
