import * as z from "zod";
import { DIAS_SEMANA, diaSemanaSchema, type DiaSemana } from "../profissionais/horarios-atendimento.ts";

/*
 * PRODUTO DA EMPRESA: um único contrato para todos os canais (administração Web hoje; loja pública,
 * chat e app no futuro). Canais diferentes apresentam o mesmo domínio; não existem "produtos do chat"
 * ou "produtos da loja". A empresa dona NUNCA vem do corpo: vem da rota autorizada no servidor.
 */

export const NOME_PRODUTO_TAMANHO_MAXIMO = 120;
export const DESCRICAO_PRODUTO_TAMANHO_MAXIMO = 1000;

// Dinheiro em CENTAVOS inteiros (R$ 39,90 = 3990). Preço > 0; teto evita valores absurdos/overflow.
export const PRECO_PRODUTO_MINIMO_CENTAVOS = 1;
export const PRECO_PRODUTO_MAXIMO_CENTAVOS = 99_999_999; // R$ 999.999,99

const semCaracteresDeControle = (valor: string) => !/[\p{Cc}]/u.test(valor.replace(/[\n\r\t]/g, ""));
const tamanho = (valor: string) => [...valor].length;

export const nomeProdutoSchema = z
  .string()
  .transform((valor) => valor.normalize("NFC").replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(1, "Informe o nome do produto.")
      .refine((valor) => tamanho(valor) <= NOME_PRODUTO_TAMANHO_MAXIMO, `O nome deve ter no máximo ${NOME_PRODUTO_TAMANHO_MAXIMO} caracteres.`)
      .refine(semCaracteresDeControle, "O nome contém caracteres inválidos."),
  );

// Opcional. Vazia ou só espaços vira null (o banco não guarda string vazia). Quebras de linha são mantidas.
export const descricaoProdutoSchema = z
  .string()
  .transform((valor) => {
    const limpa = valor.normalize("NFC").trim();
    return limpa === "" ? null : limpa;
  })
  .pipe(
    z
      .string()
      .refine((valor) => tamanho(valor) <= DESCRICAO_PRODUTO_TAMANHO_MAXIMO, `A descrição deve ter no máximo ${DESCRICAO_PRODUTO_TAMANHO_MAXIMO} caracteres.`)
      .refine(semCaracteresDeControle, "A descrição contém caracteres inválidos.")
      .nullable(),
  )
  .nullable();

// Número inteiro JSON (nunca string nem fração): 39.9 ou "3990" são recusados.
export const precoCentavosSchema = z
  .number({ error: "Informe o preço em centavos (número inteiro)." })
  .int("O preço deve ser um número inteiro de centavos.")
  .min(PRECO_PRODUTO_MINIMO_CENTAVOS, "O preço deve ser maior que zero.")
  .max(PRECO_PRODUTO_MAXIMO_CENTAVOS, "O preço está acima do limite permitido.");

export const disponibilidadeProdutoSchema = z.enum(["disponivel", "indisponivel"]);

export type DisponibilidadeProduto = z.infer<typeof disponibilidadeProdutoSchema>;

// null = "Sem categoria" (explícito), ausente = não mexer. A categoria precisa ser DA MESMA empresa,
// e quem confere isso é o servidor (e, em última instância, a FK composta do banco).
export const categoriaIdSchema = z.uuid().nullable();

/*
 * DISPONIBILIDADE SEMANAL: em quais dias (ISO, 1 = segunda … 7 = domingo) o produto é oferecido.
 * null = todos os dias (o padrão de sempre). Normalizada: sem repetição, em ordem; marcar os sete dias
 * também vira null. Ela só RESTRINGE: produto indisponível continua fora em qualquer dia.
 */
export const diasSemanaProdutoSchema = z
  .array(diaSemanaSchema)
  .min(1, "Escolha ao menos um dia da semana.")
  .transform((dias): DiaSemana[] | null => {
    const unicos = DIAS_SEMANA.filter((dia) => dias.includes(dia));
    return unicos.length === DIAS_SEMANA.length ? null : unicos;
  })
  .nullable();

// A regra pura (a API aplica a MESMA condição no banco): oferecido neste dia operacional da empresa?
export function produtoOferecidoNoDia(diasSemana: readonly number[] | null | undefined, dia: DiaSemana): boolean {
  return diasSemana === null || diasSemana === undefined || diasSemana.includes(dia);
}

export const criarProdutoEntradaSchema = z.object({
  nome: nomeProdutoSchema,
  descricao: descricaoProdutoSchema.optional(),
  precoCentavos: precoCentavosSchema,
  disponibilidade: disponibilidadeProdutoSchema.default("disponivel"),
  categoriaId: categoriaIdSchema.optional(),
  // Opcional: ausente = todos os dias (clientes antigos não mudam).
  diasSemana: diasSemanaProdutoSchema.optional(),
});

export type CriarProdutoEntrada = z.input<typeof criarProdutoEntradaSchema>;

// Edição dos dados comerciais. `empresaId`/`id` não fazem parte do contrato: são descartados.
export const atualizarProdutoEntradaSchema = z
  .object({
    nome: nomeProdutoSchema.optional(),
    descricao: descricaoProdutoSchema.optional(),
    precoCentavos: precoCentavosSchema.optional(),
    disponibilidade: disponibilidadeProdutoSchema.optional(),
    categoriaId: categoriaIdSchema.optional(),
    diasSemana: diasSemanaProdutoSchema.optional(),
  })
  .refine((entrada) => Object.values(entrada).some((valor) => valor !== undefined), "Informe ao menos um campo para alterar.");

export type AtualizarProdutoEntrada = z.input<typeof atualizarProdutoEntradaSchema>;

// Operação própria: futuramente um atendente poderá alterar disponibilidade sem poder mudar preço.
export const alterarDisponibilidadeProdutoEntradaSchema = z.object({
  disponibilidade: disponibilidadeProdutoSchema,
});

export type AlterarDisponibilidadeProdutoEntrada = z.input<typeof alterarDisponibilidadeProdutoEntradaSchema>;

// Oferecer (ou não) o produto na COMPRA RÁPIDA: operação própria, só com a capacidade `compra_rapida`.
export const alterarCompraRapidaProdutoEntradaSchema = z.object({ ativa: z.boolean() }).strict();

export type AlterarCompraRapidaProdutoEntrada = z.input<typeof alterarCompraRapidaProdutoEntradaSchema>;

// Visão ADMINISTRATIVA (membros autorizados da empresa). A futura visão pública terá contrato próprio.
export const produtoSchema = z.object({
  id: z.uuid(),
  empresaId: z.uuid(),
  nome: z.string(),
  descricao: z.string().nullable(),
  precoCentavos: z.number().int(),
  disponibilidade: disponibilidadeProdutoSchema,
  categoriaId: z.uuid().nullable(),
  categoriaNome: z.string().nullable(),
  // Endereço público montado pela API a partir da chave gravada; null = produto sem imagem.
  imagemUrl: z.url().nullable(),
  // Oferecido na Compra Rápida (0082). Opcional: campo novo, ignorado por clientes antigos.
  compraRapida: z.boolean().optional(),
  // Disponibilidade semanal (0084); null = todos os dias. Opcional: campo novo, ignorado por clientes antigos.
  diasSemana: z.array(diaSemanaSchema).nullable().optional(),
  criadoEm: z.iso.datetime(),
  atualizadoEm: z.iso.datetime(),
});

export type Produto = z.infer<typeof produtoSchema>;

/*
 * PAGINAÇÃO da administração. Aqui o cursor por id não serve: a empresa quer "página 3" e quer saber
 * quantos produtos tem. O catálogo de uma empresa é pequeno o bastante para offset (o veto do
 * CLAUDE.md a offset é sobre HISTÓRICO de mensagens, que cresce sem limite).
 */
export const PAGINA_PRODUTOS_TAMANHO_PADRAO = 20;
export const PAGINA_PRODUTOS_TAMANHO_MAXIMO = 50;

export const consultaProdutosSchema = z.object({
  pagina: z.coerce.number().int().min(1).default(1),
  limite: z.coerce.number().int().min(1).max(PAGINA_PRODUTOS_TAMANHO_MAXIMO).default(PAGINA_PRODUTOS_TAMANHO_PADRAO),
  // "sem-categoria" filtra justamente os que ficaram de fora da organização.
  categoriaId: z.union([z.uuid(), z.literal("sem-categoria")]).optional(),
  disponibilidade: disponibilidadeProdutoSchema.optional(),
  busca: z.string().trim().min(1).max(120).optional(),
});

export type ConsultaProdutos = z.input<typeof consultaProdutosSchema>;

export const listaProdutosSchema = z.object({
  produtos: z.array(produtoSchema),
  paginacao: z.object({
    pagina: z.number().int(),
    limite: z.number().int(),
    total: z.number().int(),
    totalPaginas: z.number().int(),
  }),
});

export type ListaProdutos = z.infer<typeof listaProdutosSchema>;
