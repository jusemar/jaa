import * as z from "zod";
import { precoCentavosSchema } from "../produtos/produto.ts";

/*
 * SERVIÇOS OFERECIDOS pelo profissional dentro de uma ATIVIDADE do perfil ("Corte — R$ 40,00 —
 * 60 min" em Barbeiro). Nome livre do profissional; não é atividade nem especialidade do catálogo e
 * não altera o catálogo do Jaa. Dinheiro em centavos inteiros (mesmo contrato de preço do Produto).
 *
 * Ainda não há reserva: `duracaoMinutos` e `ativo` preparam a Agenda futura, que reaproveitará este
 * cadastro (e os horários de atendimento da atividade) — não existe uma segunda lista de serviços.
 */

export const LIMITES_SERVICOS_OFERECIDOS = {
  maximoPorAtividade: 20,
  nomeMaximo: 60,
  descricaoMaxima: 300,
  // Mantidos em sincronia com o CHECK `servicos_oferecidos_duracao_valida`.
  duracaoMinimaMinutos: 5,
  duracaoMaximaMinutos: 720,
} as const;

const semCaracteresDeControle = (valor: string) => !/[\p{Cc}]/u.test(valor.replace(/[\n\r\t]/g, ""));
const tamanho = (valor: string) => [...valor].length;

export const nomeServicoOferecidoSchema = z
  .string()
  .transform((valor) => valor.normalize("NFC").replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(1, "Informe o nome do serviço.")
      .refine((valor) => tamanho(valor) <= LIMITES_SERVICOS_OFERECIDOS.nomeMaximo, `O nome deve ter no máximo ${LIMITES_SERVICOS_OFERECIDOS.nomeMaximo} caracteres.`)
      .refine(semCaracteresDeControle, "O nome contém caracteres inválidos."),
  );

// Opcional: vazia vira null (o banco não guarda string vazia). Quebras de linha são mantidas.
export const descricaoServicoOferecidoSchema = z
  .string()
  .transform((valor) => {
    const limpa = valor.normalize("NFC").trim();
    return limpa === "" ? null : limpa;
  })
  .pipe(
    z
      .string()
      .refine(
        (valor) => tamanho(valor) <= LIMITES_SERVICOS_OFERECIDOS.descricaoMaxima,
        `A descrição deve ter no máximo ${LIMITES_SERVICOS_OFERECIDOS.descricaoMaxima} caracteres.`,
      )
      .refine(semCaracteresDeControle, "A descrição contém caracteres inválidos.")
      .nullable(),
  )
  .nullable();

export const duracaoServicoMinutosSchema = z
  .number({ error: "Informe a duração em minutos." })
  .int("A duração deve ser em minutos inteiros.")
  .min(LIMITES_SERVICOS_OFERECIDOS.duracaoMinimaMinutos, `A duração mínima é de ${LIMITES_SERVICOS_OFERECIDOS.duracaoMinimaMinutos} minutos.`)
  .max(LIMITES_SERVICOS_OFERECIDOS.duracaoMaximaMinutos, "A duração máxima é de 12 horas.");

export const criarServicoOferecidoEntradaSchema = z.object({
  nome: nomeServicoOferecidoSchema,
  descricao: descricaoServicoOferecidoSchema.default(null),
  precoCentavos: precoCentavosSchema,
  duracaoMinutos: duracaoServicoMinutosSchema,
});

export type CriarServicoOferecidoEntrada = z.input<typeof criarServicoOferecidoEntradaSchema>;

// Ausente = mantém. `ativo: false` tira o serviço de vista sem apagá-lo (o caminho seguro quando houver reservas).
export const editarServicoOferecidoEntradaSchema = z
  .object({
    nome: nomeServicoOferecidoSchema.optional(),
    descricao: descricaoServicoOferecidoSchema.optional(),
    precoCentavos: precoCentavosSchema.optional(),
    duracaoMinutos: duracaoServicoMinutosSchema.optional(),
    ativo: z.boolean().optional(),
  })
  .refine((dados) => Object.values(dados).some((valor) => valor !== undefined), "Nada para alterar.");

export type EditarServicoOferecidoEntrada = z.input<typeof editarServicoOferecidoEntradaSchema>;

// A ordem INTEIRA da atividade: exatamente os ids dos serviços dela, do primeiro ao último.
export const ordenarServicosOferecidosEntradaSchema = z.object({
  ids: z
    .array(z.uuid())
    .max(LIMITES_SERVICOS_OFERECIDOS.maximoPorAtividade)
    .refine((ids) => new Set(ids).size === ids.length, "Há itens repetidos."),
});

export type OrdenarServicosOferecidosEntrada = z.input<typeof ordenarServicosOferecidosEntradaSchema>;

// Visão do DONO; a lista já vem na ordem de exibição.
export const servicoOferecidoSchema = z.object({
  id: z.uuid(),
  nome: z.string(),
  descricao: z.string().nullable(),
  precoCentavos: z.number().int(),
  duracaoMinutos: z.number().int(),
  ativo: z.boolean(),
});

export type ServicoOferecido = z.infer<typeof servicoOferecidoSchema>;

/** "30 min", "1 h", "1 h 30 min" — a mesma escrita na Web e no Mobile. */
export function formatarDuracaoMinutos(minutos: number): string {
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  if (horas === 0) return `${resto} min`;
  return resto === 0 ? `${horas} h` : `${horas} h ${resto} min`;
}

/*
 * DURAÇÃO NA TELA: a pessoa informa quantidade + unidade ("6 horas"), o domínio guarda e o motor usa
 * SEMPRE minutos inteiros (`duracaoMinutos`). Hora aqui é exatamente 60 min de relógio — não "jornada"
 * nem "dia": o atendimento continua precisando caber num único período de atendimento.
 *
 * Só quantidades INTEIRAS (nada de "1,5 h", que se leria como 1 h 05 ou 1 h 30): o que não fecha em hora
 * cheia é informado em minutos ("1 h 30" = 90 minutos).
 */
export const UNIDADES_DURACAO = ["minutos", "horas"] as const;
export type UnidadeDuracao = (typeof UNIDADES_DURACAO)[number];

export const MINUTOS_POR_UNIDADE_DURACAO: Record<UnidadeDuracao, number> = { minutos: 1, horas: 60 };

/** Quantidade inteira na unidade → minutos do domínio: 6 horas → 360. */
export function minutosDaDuracao(quantidade: number, unidade: UnidadeDuracao): number {
  return quantidade * MINUTOS_POR_UNIDADE_DURACAO[unidade];
}

/**
 * Duração guardada → como mostrar no campo (regra DETERMINÍSTICA): hora cheia vira horas (60 → 1 hora,
 * 360 → 6 horas); o resto fica em minutos (40, 90). Converter de volta dá sempre os mesmos minutos.
 */
export function duracaoParaCampo(minutos: number): { quantidade: number; unidade: UnidadeDuracao } {
  return minutos >= 60 && minutos % 60 === 0 ? { quantidade: minutos / 60, unidade: "horas" } : { quantidade: minutos, unidade: "minutos" };
}

/** Limites do contrato expressos em cada unidade (minutos 5 a 720; horas 1 a 12). */
export function limitesDaDuracao(unidade: UnidadeDuracao): { minimo: number; maximo: number } {
  const fator = MINUTOS_POR_UNIDADE_DURACAO[unidade];
  return { minimo: Math.ceil(LIMITES_SERVICOS_OFERECIDOS.duracaoMinimaMinutos / fator), maximo: Math.floor(LIMITES_SERVICOS_OFERECIDOS.duracaoMaximaMinutos / fator) };
}
