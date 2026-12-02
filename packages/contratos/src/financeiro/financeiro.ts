import * as z from "zod";
import { dataLocalSchema } from "../pedidos/periodo-pedidos.ts";
import { formaAcertoSchema, formaPagamentoClienteSchema, ladoFinanceiroSchema, periodicidadeAcertoSchema, regraComissaoSchema, tipoComissaoSchema } from "./regras.ts";

/*
 * A CONTA do vínculo, como cada lado a vê. Os valores saem prontos do servidor; `...Centavos` são inteiros.
 * Nada aqui vai para o CLIENTE do atendimento: ele só vê o próprio valor (em `operacao`).
 */

const MAXIMO_VALOR_LANCAMENTO_CENTAVOS = 999_999_999;

const valorLancamentoSchema = z.number({ error: "Informe o valor em centavos." }).int("Valor inválido.").min(1, "O valor deve ser maior que zero.").max(MAXIMO_VALOR_LANCAMENTO_CENTAVOS, "Valor acima do limite.");

const textoObrigatorio = (campo: string, maximo: number) =>
  z
    .string({ error: `Informe ${campo}.` })
    .transform((valor) => valor.normalize("NFC").trim())
    .pipe(z.string().min(3, `Informe ${campo}.`).max(maximo, `No máximo ${maximo} caracteres.`));

const textoOpcional = (maximo: number) =>
  z
    .string()
    .transform((valor) => valor.normalize("NFC").trim())
    .pipe(z.string().max(maximo, `No máximo ${maximo} caracteres.`))
    .transform((valor) => (valor === "" ? null : valor));

/* ---------- Comandos ---------- */

// Quem paga NÃO vem do cliente: é quem deve no saldo atual. Retry com o mesmo `idCliente` não duplica.
export const registrarAcertoEntradaSchema = z
  .object({ idCliente: z.uuid(), valorCentavos: valorLancamentoSchema, data: dataLocalSchema, forma: formaAcertoSchema, observacao: textoOpcional(200).optional() })
  .strict();
export type RegistrarAcertoEntrada = z.input<typeof registrarAcertoEntradaSchema>;

/*
 * O motivo do AJUSTE é opcional (uma linha, até 100 caracteres, espaços contam); sem ele, o servidor grava um texto
 * padrão (o banco continua exigindo um motivo em todo ajuste, até 200 caracteres).
 */
export const MOTIVO_PADRAO_AJUSTE = "Ajuste entre as partes";
export const MAXIMO_MOTIVO_AJUSTE = 100;
const motivoDoAjuste = z
  .string()
  .optional()
  .transform((valor) => (valor ?? "").normalize("NFC"))
  .pipe(z.string().regex(/^[^\r\n]*$/, "O motivo deve ter uma linha só."))
  .transform((valor) => valor.trim())
  .pipe(z.string().max(MAXIMO_MOTIVO_AJUSTE, `No máximo ${MAXIMO_MOTIVO_AJUSTE} caracteres.`))
  .transform((valor) => (valor === "" ? MOTIVO_PADRAO_AJUSTE : valor))
  .pipe(z.string().min(3, "O motivo precisa de pelo menos 3 letras, ou deixe em branco."));

// AJUSTE SOLTO (APK em uso): muda o saldo a favor de um lado; limitado ao recebido de clientes no vínculo.
export const registrarAjusteEntradaSchema = z.object({ idCliente: z.uuid(), valorCentavos: valorLancamentoSchema, aFavorDe: ladoFinanceiroSchema, motivo: motivoDoAjuste }).strict();
export type RegistrarAjusteEntrada = z.input<typeof registrarAjusteEntradaSchema>;

/*
 * AJUSTE DE REMUNERAÇÃO (`POST /empresas/:id/financeiro/vinculos/:vinculoId/ajuste-remuneracao`): pagamento
 * (aumentar) ou devolução (reduzir) feito por fora entre a EMPRESA e o profissional, sem escolher atendimento. Muda a
 * divisão acumulada do vínculo (comissão ↔ remuneração), não mexe no saldo; só a empresa registra, o profissional é
 * avisado.
 */
export const registrarAjusteDeRemuneracaoEntradaSchema = z.object({ idCliente: z.uuid(), valorCentavos: valorLancamentoSchema, sentido: z.enum(["aumentar", "reduzir"]), motivo: motivoDoAjuste }).strict();
export type RegistrarAjusteDeRemuneracaoEntrada = z.input<typeof registrarAjusteDeRemuneracaoEntradaSchema>;

// Sem valor: estorna tudo o que ainda não foi estornado.
export const registrarEstornoEntradaSchema = z.object({ idCliente: z.uuid(), valorCentavos: valorLancamentoSchema.optional(), motivo: textoObrigatorio("o motivo do estorno", 200) }).strict();
export type RegistrarEstornoEntrada = z.input<typeof registrarEstornoEntradaSchema>;

/*
 * PEDIDO DE CORREÇÃO: a correção que FAVORECE quem pede (reduz a dívida dele) só vale com o aceite do outro lado.
 * Até lá nada muda na conta; aceito, vira um lançamento compensatório novo, nunca a reescrita de um antigo.
 */
export const solicitarCorrecaoEntradaSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("ajuste"), idCliente: z.uuid(), valorCentavos: valorLancamentoSchema, motivo: motivoDoAjuste }).strict(),
  z.object({ tipo: z.literal("estorno"), idCliente: z.uuid(), originalId: z.uuid(), valorCentavos: valorLancamentoSchema.optional(), motivo: textoObrigatorio("o motivo da correção", 200) }).strict(),
]);
export type SolicitarCorrecaoEntrada = z.input<typeof solicitarCorrecaoEntradaSchema>;

export const pedidoCorrecaoSchema = z
  .object({
    id: z.uuid(),
    vinculoId: z.uuid(),
    outraParteNome: z.string(),
    tipo: z.enum(["ajuste", "estorno"]),
    originalId: z.uuid().nullable(),
    valorCentavos: z.number().int(),
    motivo: z.string(),
    situacao: z.enum(["pendente", "aceito", "recusado", "retirado"]),
    // Quem pediu: a correção é sempre a favor dele.
    por: ladoFinanceiroSchema,
    em: z.iso.datetime(),
    podeResponder: z.boolean(),
    podeRetirar: z.boolean(),
  })
  .strict();
export type PedidoCorrecao = z.infer<typeof pedidoCorrecaoSchema>;

export const listaPedidosCorrecaoSchema = z.object({ itens: z.array(pedidoCorrecaoSchema) }).strict();
export type ListaPedidosCorrecao = z.infer<typeof listaPedidosCorrecaoSchema>;

/*
 * O que dá para PAGAR em cada vínculo: só o que vem de atendimentos ainda não pagos (ajuste nunca vira cobrança nem
 * botão "Pagar"), e nunca mais que o saldo. Endpoint próprio: os totais são `.strict()` no APK em uso.
 */
export const pendenciasPagaveisSchema = z.object({ itens: z.array(z.object({ vinculoId: z.uuid(), aPagarCentavos: z.number().int(), aReceberCentavos: z.number().int() }).strict()) }).strict();
export type PendenciasPagaveis = z.infer<typeof pendenciasPagaveisSchema>;

export const JANELA_MAXIMA_DEMONSTRATIVO_DIAS = 366;

export const consultaDemonstrativoSchema = z.object({ de: dataLocalSchema.optional(), ate: dataLocalSchema.optional(), vinculoId: z.uuid().optional() }).strict();
export type ConsultaDemonstrativo = z.input<typeof consultaDemonstrativoSchema>;

export const FILTROS_LANCAMENTO = ["atendimento", "acerto", "ajuste"] as const;
export const filtroLancamentoSchema = z.enum(FILTROS_LANCAMENTO);
export type FiltroLancamento = z.infer<typeof filtroLancamentoSchema>;

export const consultaLancamentosSchema = z
  .object({ de: dataLocalSchema.optional(), ate: dataLocalSchema.optional(), vinculoId: z.uuid().optional(), tipo: filtroLancamentoSchema.optional(), pagina: z.coerce.number().int().min(0).max(1000).optional() })
  .strict();
export type ConsultaLancamentos = z.input<typeof consultaLancamentosSchema>;

/* ---------- Leitura ---------- */

export const TIPOS_LANCAMENTO = ["atendimento", "acerto", "ajuste", "estorno"] as const;
export const tipoLancamentoSchema = z.enum(TIPOS_LANCAMENTO);
export type TipoLancamento = z.infer<typeof tipoLancamentoSchema>;

export const NOME_TIPO_LANCAMENTO: Record<TipoLancamento, string> = { atendimento: "Atendimento", acerto: "Acerto", ajuste: "Ajuste", estorno: "Estorno" };

export const itemSnapshotFinanceiroSchema = z
  .object({
    tipo: z.enum(["principal", "extra"]),
    nome: z.string(),
    precoCentavos: z.number().int(),
    descontoCentavos: z.number().int(),
    cobradoCentavos: z.number().int(),
    regra: regraComissaoSchema,
    // De onde veio a regra: a padrão da proposta ou a exceção do serviço.
    regraOrigem: z.enum(["padrao", "excecao"]),
    comissaoCentavos: z.number().int(),
  })
  .strict();
export type ItemSnapshotFinanceiro = z.infer<typeof itemSnapshotFinanceiroSchema>;

export const snapshotFinanceiroSchema = z
  .object({
    id: z.uuid(),
    agendamentoId: z.uuid(),
    vinculoId: z.uuid(),
    versaoCondicoes: z.number().int(),
    clienteNome: z.string(),
    profissionalNome: z.string(),
    empresaNome: z.string(),
    recebedor: ladoFinanceiroSchema,
    formaPagamento: formaPagamentoClienteSchema.nullable(),
    brutoCentavos: z.number().int(),
    descontoCentavos: z.number().int(),
    cobradoCentavos: z.number().int(),
    comissaoCentavos: z.number().int(),
    profissionalCentavos: z.number().int(),
    desconto: z.object({ por: ladoFinanceiroSchema, aprovadoPor: ladoFinanceiroSchema.nullable(), em: z.iso.datetime(), motivo: z.string().nullable() }).strict().nullable(),
    concluidoEm: z.iso.datetime(),
    concluidoPor: ladoFinanceiroSchema,
    itens: z.array(itemSnapshotFinanceiroSchema),
  })
  .strict();
export type SnapshotFinanceiro = z.infer<typeof snapshotFinanceiroSchema>;

export const lancamentoFinanceiroSchema = z
  .object({
    id: z.uuid(),
    vinculoId: z.uuid(),
    tipo: tipoLancamentoSchema,
    // Valor sempre positivo + para quem ele pesa (null = não muda nada, como atendimento sem repasse).
    valorCentavos: z.number().int(),
    aFavorDe: ladoFinanceiroSchema.nullable(),
    // Do ponto de vista de quem olha: positivo = a favor dele.
    efeitoParaMimCentavos: z.number().int(),
    data: z.string(),
    em: z.iso.datetime(),
    autor: ladoFinanceiroSchema,
    outraParteNome: z.string(),
    motivo: z.string().nullable(),
    observacao: z.string().nullable(),
    forma: formaAcertoSchema.nullable(),
    pagador: ladoFinanceiroSchema.nullable(),
    originalId: z.uuid().nullable(),
    originalTipo: tipoLancamentoSchema.nullable(),
    estornadoCentavos: z.number().int(),
    // Estorno que vale na hora.
    podeEstornar: z.boolean(),
    // Estorno que favorece quem olha: só com o aceite do outro lado.
    podePedirEstorno: z.boolean(),
    // Nasceu de um pedido de correção aceito: quem aceitou e quando.
    aceitoPor: ladoFinanceiroSchema.nullable(),
    aceitoEm: z.iso.datetime().nullable(),
    atendimento: snapshotFinanceiroSchema.nullable(),
  })
  .strict();
export type LancamentoFinanceiro = z.infer<typeof lancamentoFinanceiroSchema>;

export const listaLancamentosSchema = z.object({ itens: z.array(lancamentoFinanceiroSchema), pagina: z.number().int(), temMais: z.boolean() }).strict();
export type ListaLancamentos = z.infer<typeof listaLancamentosSchema>;

const totaisFinanceirosFormato = {
  atendimentos: z.number().int(),
  brutoCentavos: z.number().int(),
  descontosCentavos: z.number().int(),
  cobradoCentavos: z.number().int(),
  // Quanto PERTENCE a cada um.
  comissaoCentavos: z.number().int(),
  liquidoProfissionalCentavos: z.number().int(),
  // Quanto cada um RECEBEU do cliente.
  recebidoEmpresaCentavos: z.number().int(),
  recebidoProfissionalCentavos: z.number().int(),
  acertadoCentavos: z.number().int(),
  // Ajustes e estornos do período, a favor de quem olha (negativo = contra).
  ajustesCentavos: z.number().int(),
  // Só o que nasceu no período. Num vínculo, um dos dois é zero.
  aReceberCentavos: z.number().int(),
  aPagarCentavos: z.number().int(),
  // A conta inteira, sem filtro de período: é o que está pendente hoje.
  saldoTotal: z.object({ aReceberCentavos: z.number().int(), aPagarCentavos: z.number().int() }).strict(),
};

export const totaisFinanceirosSchema = z.object(totaisFinanceirosFormato).strict();
export type TotaisFinanceiros = z.infer<typeof totaisFinanceirosSchema>;

export const contaDoVinculoSchema = z
  .object({
    vinculoId: z.uuid(),
    outraParteNome: z.string(),
    outraParteUsuario: z.string(),
    status: z.string(),
    periodicidade: periodicidadeAcertoSchema.nullable(),
    comissaoPadrao: tipoComissaoSchema.nullable(),
    condicoesCombinadas: z.boolean(),
    totais: totaisFinanceirosSchema,
  })
  .strict();
export type ContaDoVinculo = z.infer<typeof contaDoVinculoSchema>;

export const demonstrativoFinanceiroSchema = z
  .object({
    lado: ladoFinanceiroSchema,
    titular: z.string(),
    de: z.string(),
    ate: z.string(),
    hoje: z.string(),
    fusoHorario: z.string(),
    totais: totaisFinanceirosSchema,
    vinculos: z.array(contaDoVinculoSchema),
  })
  .strict();
export type DemonstrativoFinanceiro = z.infer<typeof demonstrativoFinanceiroSchema>;

export const linkDemonstrativoSchema = z.object({ caminho: z.string(), expiraEm: z.iso.datetime() }).strict();
export type LinkDemonstrativo = z.infer<typeof linkDemonstrativoSchema>;

export const financeiroDoAgendamentoSchema = z.object({ snapshot: snapshotFinanceiroSchema.nullable() }).strict();
export type FinanceiroDoAgendamento = z.infer<typeof financeiroDoAgendamentoSchema>;
