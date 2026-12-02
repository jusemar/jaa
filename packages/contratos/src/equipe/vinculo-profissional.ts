import * as z from "zod";
import { condicoesFinanceirasSchema, regraComissaoSchema } from "../financeiro/regras.ts";
import { nomeUsuarioSchema } from "../identidades/identidade-pessoal.ts";
import { precoCentavosSchema } from "../produtos/produto.ts";
import { MAXIMO_PERIODOS_POR_SERVICO, periodoAtendimentoSchema, periodosSeSobrepoem, type PeriodoAtendimento } from "../profissionais/horarios-atendimento.ts";
import { duracaoServicoMinutosSchema } from "../profissionais/servicos-oferecidos.ts";

/*
 * VÍNCULO PROFISSIONAL ↔ EMPRESA — a relação de trabalho/atendimento entre UMA identidade PESSOAL (o
 * profissional) e UMA empresa. Não é conta nova nem perfil novo: a mesma pessoa pode atender sozinha, numa
 * empresa ou em várias ao mesmo tempo, sempre com a MESMA identidade e a MESMA agenda física.
 *
 * NEGOCIADO, nunca imposto: a empresa convida (@usuario) com uma PROPOSTA de condições; o outro lado aceita,
 * recusa ou CONTRAPROPÕE (uma nova versão), quantas vezes for preciso. O vínculo só fica ATIVO quando um
 * lado ACEITA a proposta do outro. Convite sozinho nunca ativa nada.
 *
 * CONDIÇÕES VERSIONADAS: cada proposta é uma versão imutável (quem propôs, quando, o quê). A versão ACEITA
 * mais recente é a VIGENTE; uma proposta nova pendente não muda nada até ser aceita. Histórico nunca é
 * reescrito. Encerrar não apaga: o vínculo fica `encerrado`, com tudo consultável.
 *
 * MODELO da relação (propriedade do VÍNCULO/proposta, nunca do tipo de empresa):
 * - `empresa`: a empresa define serviços, preços e horários (só ela propõe neste modelo; serviços dela);
 * - `profissional`: o profissional define (só ele propõe neste modelo; serviços dele);
 * - `negociado`: qualquer lado propõe, com serviços de qualquer um dos dois.
 * O outro lado sempre pode aceitar, recusar ou contrapropor (inclusive em outro modelo que ele possa propor).
 *
 * CONDIÇÕES FINANCEIRAS (0074) são filhas da PROPOSTA: comissão padrão + exceção por serviço, quem recebe do
 * cliente, quem concede desconto e a referência de acerto. Mesma negociação, mesmo aceite: valem para frente.
 */

export const LADOS_VINCULO = ["empresa", "profissional"] as const;
export const ladoVinculoSchema = z.enum(LADOS_VINCULO);
export type LadoVinculo = z.infer<typeof ladoVinculoSchema>;

export const MODELOS_VINCULO = ["empresa", "profissional", "negociado"] as const;
export const modeloVinculoSchema = z.enum(MODELOS_VINCULO);
export type ModeloVinculo = z.infer<typeof modeloVinculoSchema>;

export const NOME_MODELO_VINCULO: Record<ModeloVinculo, string> = {
  empresa: "Definido pela empresa",
  profissional: "Definido pelo profissional",
  negociado: "Negociado entre os dois",
};

export const DESCRICAO_MODELO_VINCULO: Record<ModeloVinculo, string> = {
  empresa: "A empresa define serviços, preços e horários.",
  profissional: "O profissional define serviços, preços e horários.",
  negociado: "Os dois combinam serviços, preços e horários.",
};

export const STATUS_VINCULO = ["em_negociacao", "ativo", "recusado", "cancelado", "encerrado"] as const;
export const statusVinculoSchema = z.enum(STATUS_VINCULO);
export type StatusVinculo = z.infer<typeof statusVinculoSchema>;

export const ROTULO_STATUS_VINCULO: Record<StatusVinculo, string> = {
  em_negociacao: "Em negociação",
  ativo: "Ativo",
  recusado: "Recusado",
  cancelado: "Cancelado",
  encerrado: "Encerrado",
};

/** Ainda pode mudar (negociar, aceitar, encerrar)? Os outros três são finais. */
export const vinculoEmAberto = (status: StatusVinculo) => status === "em_negociacao" || status === "ativo";

export const STATUS_PROPOSTA_VINCULO = ["pendente", "aceita", "recusada", "substituida", "retirada"] as const;
export const statusPropostaVinculoSchema = z.enum(STATUS_PROPOSTA_VINCULO);
export type StatusPropostaVinculo = z.infer<typeof statusPropostaVinculoSchema>;

export const ROTULO_STATUS_PROPOSTA: Record<StatusPropostaVinculo, string> = {
  pendente: "Aguardando resposta",
  aceita: "Aceita",
  recusada: "Recusada",
  substituida: "Substituída",
  retirada: "Retirada",
};

/** O lado pode AUTORAR uma proposta neste modelo? (Negociado: os dois; os outros: só o dono do modelo.) */
export const podeProporModelo = (lado: LadoVinculo, modelo: ModeloVinculo) => modelo === "negociado" || modelo === lado;

/** Modelos que o lado pode propor (para a tela oferecer só o que o servidor aceita). */
export const modelosQueOLadoPropoe = (lado: LadoVinculo): ModeloVinculo[] => MODELOS_VINCULO.filter((modelo) => podeProporModelo(lado, modelo));

/** De quem podem ser os serviços da proposta: no modelo de um lado, só os dele; negociado, de qualquer um. */
export const origemPermitidaNoModelo = (modelo: ModeloVinculo, origem: LadoVinculo) => modelo === "negociado" || modelo === origem;

export const LIMITES_VINCULO = { maximoServicos: 30, mensagemMaxima: 500, motivoMaximo: 200 } as const;

const tamanho = (valor: string) => [...valor].length;

const textoLivre = (maximo: number, campo: string) =>
  z
    .string()
    .transform((valor) => valor.normalize("NFC").trim())
    .pipe(
      z
        .string()
        .refine((valor) => tamanho(valor) <= maximo, `${campo} deve ter no máximo ${maximo} caracteres.`)
        .refine((valor) => !/[\p{Cc}]/u.test(valor.replace(/[\n\r\t]/g, "")), `${campo} contém caracteres inválidos.`),
    )
    .transform((valor) => (valor === "" ? null : valor));

export const mensagemPropostaSchema = textoLivre(LIMITES_VINCULO.mensagemMaxima, "A mensagem");

/** Um serviço oferecido NO vínculo: um serviço que já existe (da empresa ou do profissional) com preço e duração efetivos. */
export const ofertaPropostaEntradaSchema = z
  .object({
    servicoId: z.uuid(),
    precoCentavos: precoCentavosSchema,
    duracaoMinutos: duracaoServicoMinutosSchema,
    // EXCEÇÃO deste serviço: prevalece sobre a regra padrão da proposta.
    comissao: regraComissaoSchema.optional(),
  })
  .strict();

export type OfertaPropostaEntrada = z.infer<typeof ofertaPropostaEntradaSchema>;

const periodosDoVinculoSchema = z
  .array(periodoAtendimentoSchema)
  .max(MAXIMO_PERIODOS_POR_SERVICO)
  .refine((periodos) => !periodosSeSobrepoem(periodos), "Horários sobrepostos.");

/** As CONDIÇÕES de uma proposta: modelo, serviços (com preço/duração efetivos) e a grade do vínculo. */
const condicoesFormato = {
  modelo: modeloVinculoSchema,
  servicos: z
    .array(ofertaPropostaEntradaSchema)
    .min(1, "Inclua pelo menos um serviço.")
    .max(LIMITES_VINCULO.maximoServicos)
    .refine((servicos) => new Set(servicos.map((servico) => servico.servicoId)).size === servicos.length, "Serviço repetido."),
  // Horas LOCAIS da agenda da empresa. Grade vazia = combinado sem horário (ninguém agenda).
  periodos: periodosDoVinculoSchema,
  mensagem: mensagemPropostaSchema.optional(),
  // Ausente: a proposta herda as condições financeiras vigentes (ou segue sem elas, se nunca houve).
  financeiro: condicoesFinanceirasSchema.optional(),
};

/** A empresa convida pelo @usuario PÚBLICO de uma pessoa, já com a primeira proposta. */
export const convidarProfissionalEntradaSchema = z.object({ nomeUsuario: nomeUsuarioSchema, ...condicoesFormato }).strict();
export type ConvidarProfissionalEntrada = z.input<typeof convidarProfissionalEntradaSchema>;

/**
 * Nova proposta num vínculo em aberto: CONTRAPROPOSTA (havia proposta do outro lado), SUBSTITUIÇÃO da
 * própria proposta pendente, ou nova condição num vínculo ativo. `emRespostaA` = a proposta pendente que a
 * tela via (null = não havia nenhuma): se mudou, o servidor recusa em vez de atropelar.
 */
export const proporCondicoesEntradaSchema = z.object({ emRespostaA: z.uuid().nullable(), ...condicoesFormato }).strict();
export type ProporCondicoesEntrada = z.input<typeof proporCondicoesEntradaSchema>;

/** Aceitar, recusar ou retirar: SEMPRE a proposta que a tela mostrava (concorrência). */
export const responderPropostaEntradaSchema = z.object({ propostaId: z.uuid() }).strict();
export type ResponderPropostaEntrada = z.input<typeof responderPropostaEntradaSchema>;

export const encerrarVinculoEntradaSchema = z.object({ motivo: textoLivre(LIMITES_VINCULO.motivoMaximo, "O motivo").optional() }).strict();
export type EncerrarVinculoEntrada = z.input<typeof encerrarVinculoEntradaSchema>;

/* ---------- Respostas ---------- */

const parteVinculoSchema = z
  .object({
    identidadeId: z.uuid(),
    nomeExibicao: z.string(),
    nomeUsuario: z.string(),
    // Campo novo: a foto da OUTRA parte que quem vê pode ver (privacidade da foto decidida no servidor). null = iniciais.
    fotoUrl: z.string().nullable().optional(),
  })
  .strict();

export const servicoDaPropostaSchema = z
  .object({
    // Id da OFERTA nesta versão (é o que o cliente agenda).
    id: z.uuid(),
    servicoId: z.uuid(),
    nome: z.string(),
    descricao: z.string().nullable(),
    // De quem é o serviço de base.
    origem: ladoVinculoSchema,
    precoCentavos: z.number().int(),
    duracaoMinutos: z.number().int(),
    // Exceção de comissão deste serviço (null = vale a regra padrão da proposta).
    comissao: regraComissaoSchema.nullable(),
  })
  .strict();

export type ServicoDaProposta = z.infer<typeof servicoDaPropostaSchema>;

export const propostaVinculoSchema = z
  .object({
    id: z.uuid(),
    versao: z.number().int().min(1),
    autor: ladoVinculoSchema,
    modelo: modeloVinculoSchema,
    status: statusPropostaVinculoSchema,
    mensagem: z.string().nullable(),
    criadoEm: z.iso.datetime(),
    respondidaEm: z.iso.datetime().nullable(),
    vigenteDesde: z.iso.datetime().nullable(),
    servicos: z.array(servicoDaPropostaSchema),
    periodos: z.array(periodoAtendimentoSchema),
    // Null = esta versão não trata de dinheiro: atendimentos concluídos nela não geram lançamento.
    financeiro: condicoesFinanceirasSchema.nullable(),
  })
  .strict();

export type PropostaVinculo = z.infer<typeof propostaVinculoSchema>;

export const ACOES_VINCULO = ["propor", "aceitar", "recusar", "retirar", "encerrar"] as const;
export const acaoVinculoSchema = z.enum(ACOES_VINCULO);
export type AcaoVinculo = z.infer<typeof acaoVinculoSchema>;

export const vinculoProfissionalSchema = z
  .object({
    id: z.uuid(),
    status: statusVinculoSchema,
    // De que lado quem pergunta está.
    lado: ladoVinculoSchema,
    empresa: parteVinculoSchema,
    profissional: parteVinculoSchema,
    // Fuso em que a grade do vínculo é lida (o da agenda da empresa).
    fusoHorario: z.string(),
    criadoEm: z.iso.datetime(),
    ativadoEm: z.iso.datetime().nullable(),
    finalizadoEm: z.iso.datetime().nullable(),
    finalizadoPor: ladoVinculoSchema.nullable(),
    motivo: z.string().nullable(),
    vigente: propostaVinculoSchema.nullable(),
    pendente: propostaVinculoSchema.nullable(),
    acoes: z.array(acaoVinculoSchema),
    modelosPermitidos: z.array(modeloVinculoSchema),
  })
  .strict();

export type VinculoProfissional = z.infer<typeof vinculoProfissionalSchema>;

export const detalheVinculoSchema = z.object({ vinculo: vinculoProfissionalSchema, propostas: z.array(propostaVinculoSchema) }).strict();
export type DetalheVinculo = z.infer<typeof detalheVinculoSchema>;

export const listaVinculosSchema = z.object({ itens: z.array(vinculoProfissionalSchema) }).strict();
export type ListaVinculos = z.infer<typeof listaVinculosSchema>;

/** Serviços que podem entrar numa proposta (de quem é cada um), para montar a proposta na tela. */
export const servicoParaPropostaSchema = z
  .object({ id: z.uuid(), nome: z.string(), descricao: z.string().nullable(), atividade: z.string(), origem: ladoVinculoSchema, precoCentavos: z.number().int(), duracaoMinutos: z.number().int() })
  .strict();
export type ServicoParaProposta = z.infer<typeof servicoParaPropostaSchema>;

export const servicosParaPropostaSchema = z.object({ servicos: z.array(servicoParaPropostaSchema) }).strict();
export type ServicosParaProposta = z.infer<typeof servicosParaPropostaSchema>;

/**
 * Ações do LADO num vínculo (o servidor manda pronto e confere de novo em cada pedido):
 * - propor: vínculo em aberto (contrapropor, substituir a própria ou propor nova condição);
 * - aceitar / recusar: há proposta pendente DO OUTRO lado;
 * - retirar: há proposta pendente DESTE lado;
 * - encerrar: vínculo em aberto.
 */
export function acoesDoVinculo(status: StatusVinculo, pendente: { autor: LadoVinculo } | null, lado: LadoVinculo): AcaoVinculo[] {
  if (!vinculoEmAberto(status)) return [];
  const acoes: AcaoVinculo[] = ["propor"];
  if (pendente && pendente.autor !== lado) acoes.push("aceitar", "recusar");
  if (pendente && pendente.autor === lado) acoes.push("retirar");
  acoes.push("encerrar");
  return acoes;
}

/** Resumo legível das condições (o mesmo na Web e no app). */
export function resumoDaGrade(periodos: readonly PeriodoAtendimento[]): string {
  if (periodos.length === 0) return "Sem horários combinados";
  const dias = new Set(periodos.map((periodo) => periodo.diaSemana));
  return `${dias.size} ${dias.size === 1 ? "dia" : "dias"} por semana`;
}
