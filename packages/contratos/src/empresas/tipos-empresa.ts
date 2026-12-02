import * as z from "zod";

/*
 * TIPO DE EMPRESA × CAPACIDADES.
 *
 * O TIPO (Pizzaria, Salão…) só SUGERE capacidades padrão na criação; o que a empresa pode usar é a
 * lista EFETIVA dela (`capacidades_empresa`), que ela pode ampliar (empresa híbrida: pet shop que também
 * agenda banho e tosa) sem mudar de tipo. Nenhum código decide recurso por `tipo === "pizzaria"`: quem
 * pergunta é sempre "esta empresa TEM a capacidade X?", no servidor (`autorizarEmpresa`) e, só para
 * navegação, nos clientes.
 */

// Mantido em sincronia com o enum `capacidade_empresa` (migrations 0070, 0071 e 0082).
export const CAPACIDADES_EMPRESA = ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega", "retirada", "compra_rapida", "agenda", "equipe"] as const;

export const capacidadeEmpresaSchema = z.enum(CAPACIDADES_EMPRESA);

export type CapacidadeEmpresa = z.infer<typeof capacidadeEmpresaSchema>;

/*
 * DEPENDÊNCIAS: a capacidade só existe com as que ela exige. Mantido em sincronia com a função
 * `capacidades_empresa_verificar_dependencias` (migrations 0071 e 0082), que confere o mesmo no COMMIT.
 *
 * CANAIS DO PEDIDO (`entrega`, `retirada`, `compra_rapida`) são independentes entre si: cada um exige
 * `pedidos`, e `pedidos` exige AO MENOS UM deles (pedido sem canal não teria como chegar ao cliente).
 * Quando só se pede `pedidos`, o canal padrão é a entrega — o comportamento de sempre.
 *
 * COMPRA RÁPIDA (0082) é canal próprio, INDEPENDENTE da retirada tradicional: a empresa pode vender só
 * por ela ou combiná-la com entrega e retirada. O pedido dela é sempre de modalidade `retirada` (o
 * cliente busca no balcão), mas isso é atributo do pedido, não a capacidade `retirada`.
 */
export const DEPENDENCIAS_CAPACIDADE: Readonly<Record<CapacidadeEmpresa, readonly CapacidadeEmpresa[]>> = {
  catalogo: [],
  pedidos: ["catalogo"],
  opcoes_produto: ["catalogo"],
  programacao_semanal: ["opcoes_produto"],
  entrega: ["pedidos"],
  retirada: ["pedidos"],
  compra_rapida: ["pedidos"],
  agenda: [],
  equipe: ["agenda"],
};

// Como o pedido da CONVERSA chega ao cliente (o que o cliente escolhe no carrinho).
export const MODALIDADES_PEDIDO = ["entrega", "retirada"] as const satisfies readonly CapacidadeEmpresa[];

// Por onde a empresa recebe pedidos: as modalidades da conversa + a Compra Rápida. `pedidos` exige ao menos um.
export const CANAIS_PEDIDO = [...MODALIDADES_PEDIDO, "compra_rapida"] as const satisfies readonly CapacidadeEmpresa[];

const ehCanal = (capacidade: CapacidadeEmpresa): boolean => (CANAIS_PEDIDO as readonly CapacidadeEmpresa[]).includes(capacidade);

export type ModalidadePedido = (typeof MODALIDADES_PEDIDO)[number];

const ehModalidade = (capacidade: CapacidadeEmpresa): capacidade is ModalidadePedido => (MODALIDADES_PEDIDO as readonly CapacidadeEmpresa[]).includes(capacidade);

/** As modalidades de pedido que a empresa oferece, pelas capacidades dela. */
export function modalidadesDaEmpresa(capacidades: readonly CapacidadeEmpresa[]): ModalidadePedido[] {
  if (!capacidades.includes("pedidos")) return [];
  return MODALIDADES_PEDIDO.filter((modalidade) => capacidades.includes(modalidade));
}

const ORDEM_CAPACIDADE = new Map(CAPACIDADES_EMPRESA.map((capacidade, posicao) => [capacidade, posicao]));

export function ordenarCapacidades(capacidades: Iterable<CapacidadeEmpresa>): CapacidadeEmpresa[] {
  return [...new Set(capacidades)].sort((a, b) => (ORDEM_CAPACIDADE.get(a) ?? 0) - (ORDEM_CAPACIDADE.get(b) ?? 0));
}

/** As capacidades pedidas + tudo de que elas dependem (transitivamente); `pedidos` sem canal ganha a entrega. */
export function comDependencias(capacidades: Iterable<CapacidadeEmpresa>): CapacidadeEmpresa[] {
  const resultado = new Set<CapacidadeEmpresa>();
  const pendentes = [...capacidades];
  while (pendentes.length > 0) {
    const capacidade = pendentes.pop() as CapacidadeEmpresa;
    if (resultado.has(capacidade)) continue;
    resultado.add(capacidade);
    pendentes.push(...DEPENDENCIAS_CAPACIDADE[capacidade]);
  }
  if (resultado.has("pedidos") && !CANAIS_PEDIDO.some((canal) => resultado.has(canal))) resultado.add("entrega");
  return ordenarCapacidades(resultado);
}

/** Dependências que faltam no conjunto (vazio = coerente). `pedidos` sem canal acusa a falta da entrega. */
export function dependenciasFaltando(capacidades: readonly CapacidadeEmpresa[]): CapacidadeEmpresa[] {
  const tem = new Set(capacidades);
  const faltando = capacidades.flatMap((capacidade) => DEPENDENCIAS_CAPACIDADE[capacidade].filter((dependencia) => !tem.has(dependencia)));
  if (tem.has("pedidos") && !CANAIS_PEDIDO.some((canal) => tem.has(canal))) faltando.push("entrega");
  return ordenarCapacidades(faltando);
}

/**
 * DESATIVAR: sai a capacidade e o que perde o sentido com ela — `pedidos` leva os canais; o ÚLTIMO
 * canal leva `pedidos` (pedido sem canal não existe). O que sobrar não pode depender
 * do que saiu. Devolve as capacidades que ficariam órfãs (vazio = pode desativar) e o que sai.
 */
export function planejarDesativacao(atuais: readonly CapacidadeEmpresa[], capacidade: CapacidadeEmpresa): { saem: CapacidadeEmpresa[]; bloqueadaPor: CapacidadeEmpresa[] } {
  const saem = new Set<CapacidadeEmpresa>(atuais.includes(capacidade) ? [capacidade] : []);
  if (capacidade === "pedidos") for (const canal of CANAIS_PEDIDO) if (atuais.includes(canal)) saem.add(canal);
  if (ehCanal(capacidade) && atuais.includes("pedidos") && !CANAIS_PEDIDO.some((outro) => outro !== capacidade && atuais.includes(outro))) saem.add("pedidos");
  const ficam = atuais.filter((item) => !saem.has(item));
  const bloqueadaPor = ordenarCapacidades(ficam.filter((item) => DEPENDENCIAS_CAPACIDADE[item].some((dependencia) => saem.has(dependencia))));
  return { saem: ordenarCapacidades(saem), bloqueadaPor };
}

/*
 * Empresa criada SEM tipo (cliente antigo, ex.: o APK 0.7.0) e empresas anteriores à 0070: tudo o que
 * já existia para toda empresa continua existindo. `equipe` não entra: é capacidade nova, sem tela.
 */
export const CAPACIDADES_SEM_TIPO: readonly CapacidadeEmpresa[] = ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega", "agenda"];

// Capacidades que já têm tela própria. `equipe` fica só no modelo até a fase do vínculo profissional ↔ empresa.
export const CAPACIDADES_COM_TELA: readonly CapacidadeEmpresa[] = ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega", "retirada", "compra_rapida", "agenda", "equipe"];

// Linguagem de quem usa (criação e "Recursos da empresa"); nunca o nome técnico.
export const ROTULO_CAPACIDADE: Readonly<Record<CapacidadeEmpresa, string>> = {
  catalogo: "Produtos / cardápio",
  pedidos: "Pedidos",
  opcoes_produto: "Adicionais e opções",
  programacao_semanal: "Opções por dia da semana",
  entrega: "Entrega",
  retirada: "Retirada no local",
  compra_rapida: "Compra rápida",
  agenda: "Serviços e agenda",
  equipe: "Equipe de profissionais",
};

export const DESCRICAO_CAPACIDADE: Readonly<Record<CapacidadeEmpresa, string>> = {
  catalogo: "Seus produtos com preço e foto.",
  pedidos: "O cliente faz o pedido pela conversa.",
  opcoes_produto: "Tamanhos, sabores, adicionais e “monte o seu”.",
  programacao_semanal: "Opções diferentes a cada dia, como o prato do dia.",
  entrega: "No endereço do cliente: entregadores, saídas e zonas.",
  retirada: "O cliente busca o pedido no seu estabelecimento.",
  compra_rapida: "Pelo link ou QR Code: o cliente escolhe, paga com Pix e retira no balcão.",
  agenda: "Serviços com preço e duração, horários de atendimento e agendamentos dos clientes.",
  equipe: "Profissionais que atendem pela empresa, cada um com a própria agenda: convites, agenda da equipe e comissões.",
};

/*
 * RECURSOS POR SEGMENTO: o que cada tipo de negócio costuma usar, para a tela de Recursos (e a criação)
 * mostrar PRIMEIRO o que importa e guardar o resto em "Outros recursos". Só apresentação: nada é ligado ou
 * desligado por isso, e recurso já ligado aparece sempre entre os principais (o super-app continua
 * permitindo uma barbearia vender produtos ou um restaurante ter agenda).
 */
export const CAPACIDADES_DO_SEGMENTO: Readonly<Record<SegmentoEmpresa, readonly CapacidadeEmpresa[]>> = {
  alimentacao: ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega", "retirada", "compra_rapida"],
  comercio: ["catalogo", "pedidos", "opcoes_produto", "entrega", "retirada", "compra_rapida"],
  servicos: ["agenda", "equipe"],
};

/*
 * COMPRA RÁPIDA em Serviços: recurso OPCIONAL, oferecido só a quem já vende produtos (tem o catálogo) —
 * empresa só de agenda não tem o que pôr no balcão. Só apresentação, como o resto desta organização.
 */
function oferecerNoSegmento(capacidade: CapacidadeEmpresa, ativas: readonly CapacidadeEmpresa[], segmento: SegmentoEmpresa): boolean {
  if (capacidade === "compra_rapida" && segmento === "servicos") return ativas.includes("catalogo") || ativas.includes("compra_rapida");
  return true;
}

export function organizarRecursos(ativas: readonly CapacidadeEmpresa[], segmento: SegmentoEmpresa | null): { principais: CapacidadeEmpresa[]; outros: CapacidadeEmpresa[] } {
  if (!segmento) return { principais: [...CAPACIDADES_COM_TELA], outros: [] };
  const doSegmento = CAPACIDADES_DO_SEGMENTO[segmento];
  const oferecidas = CAPACIDADES_COM_TELA.filter((capacidade) => oferecerNoSegmento(capacidade, ativas, segmento));
  const principais = oferecidas.filter((capacidade) => doSegmento.includes(capacidade) || ativas.includes(capacidade));
  return { principais, outros: oferecidas.filter((capacidade) => !principais.includes(capacidade)) };
}

// Fora da alimentação, nada de "cardápio", "sabores" ou "prato do dia": o mesmo recurso, nas palavras de quem usa.
const ROTULO_FORA_DA_ALIMENTACAO: Partial<Record<CapacidadeEmpresa, string>> = { catalogo: "Produtos à venda" };
const DESCRICAO_FORA_DA_ALIMENTACAO: Partial<Record<CapacidadeEmpresa, string>> = {
  catalogo: "Produtos que você vende, com preço e foto.",
  opcoes_produto: "Variações e adicionais dos produtos, como tamanho, cor ou acabamento.",
  programacao_semanal: "Produtos ou opções que mudam conforme o dia da semana.",
  pedidos: "O cliente compra os produtos pela conversa.",
  entrega: "Entrega dos produtos no endereço do cliente: entregadores, saídas e zonas.",
  retirada: "O cliente busca o produto no seu estabelecimento.",
};

export function rotuloCapacidade(capacidade: CapacidadeEmpresa, segmento: SegmentoEmpresa | null): string {
  return (segmento && segmento !== "alimentacao" && ROTULO_FORA_DA_ALIMENTACAO[capacidade]) || ROTULO_CAPACIDADE[capacidade];
}

export function descricaoCapacidade(capacidade: CapacidadeEmpresa, segmento: SegmentoEmpresa | null): string {
  return (segmento && segmento !== "alimentacao" && DESCRICAO_FORA_DA_ALIMENTACAO[capacidade]) || DESCRICAO_CAPACIDADE[capacidade];
}

/* ---------- Segmentos e tipos ---------- */

// Mantido em sincronia com o enum `segmento_empresa` (migration 0070).
export const SEGMENTOS_EMPRESA = ["alimentacao", "comercio", "servicos"] as const;

export const segmentoEmpresaSchema = z.enum(SEGMENTOS_EMPRESA);

export type SegmentoEmpresa = z.infer<typeof segmentoEmpresaSchema>;

export const NOME_SEGMENTO: Readonly<Record<SegmentoEmpresa, string>> = {
  alimentacao: "Alimentação",
  comercio: "Comércio",
  servicos: "Serviços",
};

/*
 * EMPRESA HÍBRIDA, na criação: uma pergunta só, conforme o segmento. Quem vende pode também agendar;
 * quem atende pode também vender. Marcar soma as capacidades (com dependências) às padrão do tipo.
 */
export const PERGUNTA_HIBRIDA: Readonly<Record<SegmentoEmpresa, { pergunta: string; capacidades: readonly CapacidadeEmpresa[] }>> = {
  alimentacao: { pergunta: "Seu negócio também oferece serviços com horário marcado?", capacidades: ["agenda"] },
  comercio: { pergunta: "Seu negócio também oferece serviços com horário marcado (ex.: banho e tosa)?", capacidades: ["agenda"] },
  servicos: { pergunta: "Seu negócio também vende produtos?", capacidades: ["catalogo", "pedidos", "entrega"] },
};

// Vocabulário da área de produtos: o backend é o mesmo `catalogo`; muda só a palavra na tela.
export function rotuloDoCatalogo(segmento: SegmentoEmpresa | null | undefined): string {
  return segmento === "alimentacao" ? "Cardápio" : "Produtos";
}

// "Outro": descrição curta da atividade, guardada na empresa (nunca vira tipo novo sozinha).
export const TIPO_DESCRICAO_TAMANHO_MINIMO = 3;
export const TIPO_DESCRICAO_TAMANHO_MAXIMO = 60;

export const tipoDescricaoSchema = z
  .string()
  .transform((valor) => valor.trim().replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .min(TIPO_DESCRICAO_TAMANHO_MINIMO, "Descreva a atividade em poucas palavras (mínimo 3 letras).")
      .max(TIPO_DESCRICAO_TAMANHO_MAXIMO, "Use no máximo 60 caracteres.")
      .refine((valor) => !/\p{Cc}/u.test(valor), "A descrição contém caracteres inválidos."),
  );

export const tipoEmpresaSchema = z.object({
  id: z.uuid(),
  segmento: segmentoEmpresaSchema,
  codigo: z.string(),
  nome: z.string(),
  descricao: z.string().nullable(),
  // "Outro" do segmento: exige `tipoDescricao`.
  exigeDescricao: z.boolean(),
  capacidadesPadrao: z.array(capacidadeEmpresaSchema),
});

export type TipoEmpresa = z.infer<typeof tipoEmpresaSchema>;

export const catalogoTiposEmpresaSchema = z.object({
  segmentos: z.array(z.object({ segmento: segmentoEmpresaSchema, nome: z.string(), tipos: z.array(tipoEmpresaSchema) })),
});

export type CatalogoTiposEmpresa = z.infer<typeof catalogoTiposEmpresaSchema>;

// O tipo como a empresa o mostra (sem as capacidades padrão: as EFETIVAS vêm na empresa).
export const tipoDaEmpresaSchema = z.object({ id: z.uuid(), segmento: segmentoEmpresaSchema, codigo: z.string(), nome: z.string(), exigeDescricao: z.boolean() });

export type TipoDaEmpresa = z.infer<typeof tipoDaEmpresaSchema>;

/*
 * Capacidades a gravar na CRIAÇÃO: as padrão do tipo + as extras que a pessoa marcou (pergunta
 * híbrida), fechadas pelas dependências. Sem tipo = `CAPACIDADES_SEM_TIPO`. É a mesma conta no
 * servidor (que grava) e na tela (que mostra "O que você vai usar").
 *
 * `modalidades` (só quando a empresa terá pedidos): "Como o cliente recebe?" — substitui a entrega
 * padrão pelo que a pessoa marcou (entrega, retirada ou as duas). Os tipos NÃO trazem retirada por
 * padrão: ela é sempre escolha explícita de quem cria, para nenhuma empresa receber cliente no balcão
 * sem saber.
 */
export function capacidadesNaCriacao(
  padrao: readonly CapacidadeEmpresa[] | null,
  extras: readonly CapacidadeEmpresa[] = [],
  modalidades?: readonly ModalidadePedido[],
): CapacidadeEmpresa[] {
  if (padrao === null) return comDependencias(CAPACIDADES_SEM_TIPO);
  const base = comDependencias([...padrao, ...extras]);
  if (!modalidades || modalidades.length === 0 || !base.includes("pedidos")) return base;
  return comDependencias([...base.filter((capacidade) => !ehModalidade(capacidade)), ...modalidades]);
}

export const modalidadePedidoSchema = z.enum(MODALIDADES_PEDIDO);

// Entrada da troca de tipo: só ACRESCENTA as padrão do novo tipo; nunca remove capacidade.
export const definirTipoEmpresaEntradaSchema = z.object({
  tipoEmpresaId: z.uuid(),
  tipoDescricao: tipoDescricaoSchema.optional(),
});

export type DefinirTipoEmpresaEntrada = z.input<typeof definirTipoEmpresaEntradaSchema>;

export const alterarCapacidadeEntradaSchema = z.object({ ativa: z.boolean() });

export const parametrosCapacidadeEmpresaSchema = z.object({ empresaId: z.uuid(), capacidade: capacidadeEmpresaSchema });

/* ---------- Seed (mantido em sincronia com a migration 0070) ---------- */

/*
 * IDs ESTÁVEIS dos tipos semeados: a migration grava estes mesmos ids, e testes/fixtures podem se
 * referir a eles. Novo tipo = nova linha com id novo (nunca reaproveitar).
 */
export const ID_TIPO_EMPRESA = {
  restaurante: "019a7e00-0000-7000-8000-000000000101",
  marmitaria: "019a7e00-0000-7000-8000-000000000102",
  pizzaria: "019a7e00-0000-7000-8000-000000000103",
  hamburgueria: "019a7e00-0000-7000-8000-000000000104",
  lanchonete: "019a7e00-0000-7000-8000-000000000105",
  salgados: "019a7e00-0000-7000-8000-000000000106",
  "doces-e-bolos": "019a7e00-0000-7000-8000-000000000107",
  padaria: "019a7e00-0000-7000-8000-000000000108",
  "distribuidora-de-bebidas": "019a7e00-0000-7000-8000-000000000109",
  "outro-alimentacao": "019a7e00-0000-7000-8000-000000000199",
  roupas: "019a7e00-0000-7000-8000-000000000201",
  agropecuaria: "019a7e00-0000-7000-8000-000000000202",
  "pet-shop": "019a7e00-0000-7000-8000-000000000203",
  eletronicos: "019a7e00-0000-7000-8000-000000000204",
  "material-de-construcao": "019a7e00-0000-7000-8000-000000000205",
  mercado: "019a7e00-0000-7000-8000-000000000206",
  "outro-comercio": "019a7e00-0000-7000-8000-000000000299",
  "salao-de-beleza": "019a7e00-0000-7000-8000-000000000301",
  barbearia: "019a7e00-0000-7000-8000-000000000302",
  "clinica-estetica": "019a7e00-0000-7000-8000-000000000303",
  manicure: "019a7e00-0000-7000-8000-000000000304",
  oficina: "019a7e00-0000-7000-8000-000000000305",
  "assistencia-tecnica": "019a7e00-0000-7000-8000-000000000306",
  "outro-servicos": "019a7e00-0000-7000-8000-000000000399",
} as const;
