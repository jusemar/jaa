import * as z from "zod";
import { identidadeVisivelSchema } from "../conversas/conversa.ts";
import { resultadoBuscaSchema, TERMO_BUSCA_TAMANHO_MINIMO } from "../contatos/contato.ts";
import { coordenadasSchema } from "../enderecos/endereco.ts";
import {
  RAIOS_BUSCA_PROFISSIONAIS_KM,
  RAIO_BUSCA_PROFISSIONAIS_PADRAO_KM,
  TERMO_LIVRE_TAMANHO_MAXIMO,
  intencaoProfissionalSchema,
  type IntencaoProfissional,
} from "../profissionais/busca-profissionais.ts";
import { profissionalEncontradoSchema } from "../profissionais/perfil-profissional.ts";

/*
 * BUSCA UNIFICADA: para quem usa é UMA busca; por baixo, um PROVEDOR por domínio, cada um com a sua
 * consulta indexada e as suas regras (`apps/api/src/features/busca`). Este contrato é a fronteira:
 *
 *   texto digitado → interpretação → provedores → BLOCOS → apresentação
 *
 * Cada bloco tem ranking próprio e nunca se mistura com os outros; o `total` é o total REAL encontrado
 * (nunca a quantidade exibida). Preço é informação, nunca critério de ordem. Aberto/disponível agora
 * não esconde nem reordena nada por padrão: só com o filtro explícito.
 */

export const TIPOS_BLOCO_BUSCA = ["pessoas", "empresas", "profissionais", "servicos", "produtos"] as const;
export type TipoBlocoBusca = (typeof TIPOS_BLOCO_BUSCA)[number];

export const FILTROS_TIPO_BUSCA = ["todos", ...TIPOS_BLOCO_BUSCA] as const;
export type FiltroTipoBusca = (typeof FILTROS_TIPO_BUSCA)[number];

export const ROTULO_FILTRO_TIPO_BUSCA: Record<FiltroTipoBusca, string> = {
  todos: "Todos",
  pessoas: "Pessoas",
  empresas: "Empresas",
  profissionais: "Profissionais",
  servicos: "Serviços",
  produtos: "Produtos",
};

// Regras da busca num lugar só: nada de número mágico espalhado pelos provedores ou pelas telas.
export const ITENS_POR_BLOCO_EM_TODOS = 3;
export const TAMANHO_PAGINA_BUSCA = 20;
// Teto de páginas: a busca nunca vira listagem ilimitada (o mesmo teto da busca de profissionais).
export const MAXIMO_PAGINAS_BUSCA = 10;
export const ESPERA_DIGITACAO_BUSCA_MS = 300;

/*
 * RAIO AUTOMÁTICO: começa no padrão e amplia, dentro dos raios que já existem, só enquanto houver poucos
 * resultados. Raio escolhido à mão em Filtros nunca é ampliado.
 */
export const RAIO_BUSCA_PADRAO_KM = RAIO_BUSCA_PROFISSIONAIS_PADRAO_KM;
export const ESCADA_RAIOS_BUSCA_KM = RAIOS_BUSCA_PROFISSIONAIS_KM.filter((km) => km >= RAIO_BUSCA_PADRAO_KM);
export const MINIMO_RESULTADOS_SEM_AMPLIAR = 3;
export const TEXTO_BUSCA_AMPLIADA = "Ampliamos a busca para encontrar mais opções.";

const inteiroDaUrl = z.coerce.number().int();
const ligadoDaUrl = z.literal("true").transform(() => true);

// Quais filtros cada tipo aceita: "progressive disclosure" começa no contrato.
export const FILTROS_POR_TIPO_BUSCA = {
  todos: [],
  pessoas: [],
  empresas: ["raioKm", "tipoEmpresaId", "abertoAgora", "entrega", "retirada"],
  profissionais: ["raioKm", "servicoId", "especialidadeId", "opcaoId", "disponivelAgora"],
  servicos: ["raioKm", "precoMaxCentavos", "duracaoMaxMinutos", "agendavel"],
  produtos: ["raioKm", "precoMaxCentavos", "entrega", "retirada"],
} as const satisfies Record<FiltroTipoBusca, readonly string[]>;

const CAMPOS_DE_FILTRO = ["tipoEmpresaId", "abertoAgora", "entrega", "retirada", "servicoId", "especialidadeId", "opcaoId", "disponivelAgora", "precoMaxCentavos", "duracaoMaxMinutos", "agendavel"] as const;

export const buscaUnificadaEntradaSchema = z
  .object({
    termo: z.string().trim().min(TERMO_BUSCA_TAMANHO_MINIMO, "Digite ao menos 2 letras.").max(TERMO_LIVRE_TAMANHO_MAXIMO),
    tipo: z.enum(FILTROS_TIPO_BUSCA).default("todos"),
    latitude: z.coerce.number().pipe(coordenadasSchema.shape.latitude).optional(),
    longitude: z.coerce.number().pipe(coordenadasSchema.shape.longitude).optional(),
    // Ausente = raio automático.
    raioKm: inteiroDaUrl.refine((km) => (RAIOS_BUSCA_PROFISSIONAIS_KM as readonly number[]).includes(km), "Raio inválido.").optional(),
    pagina: inteiroDaUrl.min(0).max(MAXIMO_PAGINAS_BUSCA - 1).default(0),
    tipoEmpresaId: z.uuid().optional(),
    abertoAgora: ligadoDaUrl.optional(),
    entrega: ligadoDaUrl.optional(),
    retirada: ligadoDaUrl.optional(),
    servicoId: z.uuid().optional(),
    especialidadeId: z.uuid().optional(),
    opcaoId: z.uuid().optional(),
    disponivelAgora: ligadoDaUrl.optional(),
    precoMaxCentavos: inteiroDaUrl.min(1).max(99_999_999).optional(),
    duracaoMaxMinutos: inteiroDaUrl.min(5).max(720).optional(),
    agendavel: ligadoDaUrl.optional(),
  })
  .strict()
  .refine((dados) => (dados.latitude === undefined) === (dados.longitude === undefined), "Informe latitude e longitude juntas.")
  .refine((dados) => dados.tipo !== "todos" || dados.pagina === 0, "Paginação só dentro de um tipo.")
  .refine((dados) => {
    const aceitos: readonly string[] = FILTROS_POR_TIPO_BUSCA[dados.tipo];
    return CAMPOS_DE_FILTRO.every((campo) => dados[campo] === undefined || aceitos.includes(campo));
  }, "Filtro não se aplica a este tipo.")
  .refine((dados) => dados.servicoId !== undefined || (dados.especialidadeId === undefined && dados.opcaoId === undefined), "Especialidade e opção só com atividade.");

export type BuscaUnificadaEntrada = z.output<typeof buscaUnificadaEntradaSchema>;

/* ---------- O que é comum aos resultados comerciais ---------- */

// Entrega depende da ZONA do ponto, não da proximidade: empresa perto pode não entregar, e continua na lista.
export const SITUACOES_ENTREGA_BUSCA = ["disponivel", "indisponivel", "desconhecida", "nao_oferece"] as const;
export const situacaoEntregaBuscaSchema = z.enum(SITUACOES_ENTREGA_BUSCA);
export type SituacaoEntregaBusca = z.infer<typeof situacaoEntregaBuscaSchema>;

const funcionamentoResumidoSchema = z.object({ abertoAgora: z.boolean(), controlado: z.boolean(), resumo: z.string().nullable() }).strict();

const empresaDoResultadoSchema = z
  .object({
    funcionamento: funcionamentoResumidoSchema,
    entrega: situacaoEntregaBuscaSchema,
    retirada: z.boolean(),
    // Distância PÚBLICA (arredondada) até a base confirmada; null = base sem ponto ou sem local na busca.
    distanciaAproximadaMetros: z.number().int().positive().nullable(),
  })
  .strict();

/* ---------- Itens de cada bloco ---------- */

export const itemEmpresaBuscaSchema = empresaDoResultadoSchema
  .extend({
    identidade: identidadeVisivelSchema,
    ehContato: z.boolean(),
    apelido: z.string().nullable(),
    // "Pizzaria", ou a descrição da empresa quando o tipo é "Outro".
    tipo: z.string().nullable(),
    temCatalogo: z.boolean(),
    regiao: z.object({ cidade: z.string(), uf: z.string() }).strict().nullable(),
  })
  .strict();
export type ItemEmpresaBusca = z.infer<typeof itemEmpresaBuscaSchema>;

export const itemProfissionalBuscaSchema = profissionalEncontradoSchema.extend({ fotoUrl: z.string().nullable() }).strict();
export type ItemProfissionalBusca = z.infer<typeof itemProfissionalBuscaSchema>;

export const ORIGENS_OFERTA_BUSCA = ["profissional", "empresa", "equipe"] as const;

// Cada OFERTA é um resultado: o mesmo "Corte masculino" de dois prestadores são dois resultados.
export const itemServicoBuscaSchema = z
  .object({
    // Único entre as origens: `${origem}:${id}`, com o id do serviço oferecido (profissional e empresa, o mesmo
    // da agenda pública) ou da oferta do vínculo (equipe, o mesmo da equipe pública). Ver `agendarPelaBusca`.
    chave: z.string(),
    origem: z.enum(ORIGENS_OFERTA_BUSCA),
    nome: z.string(),
    descricao: z.string().nullable(),
    precoCentavos: z.number().int().positive(),
    duracaoMinutos: z.number().int().positive(),
    agendavel: z.boolean(),
    // Pessoa (profissional) ou empresa: quem presta.
    prestador: identidadeVisivelSchema,
    // Na oferta de equipe: quem atende pela empresa.
    profissional: z.object({ nomeExibicao: z.string(), nomeUsuario: z.string() }).strict().nullable(),
    distanciaAproximadaMetros: z.number().int().positive().nullable(),
    // Só nos serviços de profissional (grade da atividade); null = não informado.
    disponivelAgora: z.boolean().nullable(),
  })
  .strict();
export type ItemServicoBusca = z.infer<typeof itemServicoBuscaSchema>;

export const itemProdutoBuscaSchema = empresaDoResultadoSchema
  .extend({
    produtoId: z.uuid(),
    nome: z.string(),
    descricao: z.string().nullable(),
    categoria: z.string().nullable(),
    precoCentavos: z.number().int().positive(),
    imagemUrl: z.string().nullable(),
    empresa: identidadeVisivelSchema,
  })
  .strict();
export type ItemProdutoBusca = z.infer<typeof itemProdutoBuscaSchema>;

/* ---------- Blocos ---------- */

const camposDoBloco = {
  // Total REAL encontrado — é o número entre parênteses, nunca a quantidade de cards na tela.
  total: z.number().int().min(0),
  pagina: z.number().int().min(0),
  temMais: z.boolean(),
  // Raio usado neste bloco; null = sem geografia (Pessoas, ou nenhum local escolhido).
  raioKm: z.number().int().positive().nullable(),
  // O raio automático precisou crescer para achar mais opções.
  ampliado: z.boolean(),
  // Sem local, este bloco não pode responder inteiro (cobertura de profissional exige um ponto).
  precisaDeLocal: z.boolean(),
  // Este domínio falhou ou demorou demais agora: os outros blocos seguem, e a tela não diz "nada encontrado".
  indisponivel: z.boolean(),
};

export const blocoBuscaSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("pessoas"), ...camposDoBloco, itens: z.array(resultadoBuscaSchema) }),
  z.object({ tipo: z.literal("empresas"), ...camposDoBloco, itens: z.array(itemEmpresaBuscaSchema) }),
  // `intencoes`: o texto é ambíguo ("moto")? Quem escolhe a atividade é a pessoa, como sempre.
  z.object({ tipo: z.literal("profissionais"), ...camposDoBloco, itens: z.array(itemProfissionalBuscaSchema), intencoes: z.array(intencaoProfissionalSchema) }),
  z.object({ tipo: z.literal("servicos"), ...camposDoBloco, itens: z.array(itemServicoBuscaSchema) }),
  z.object({ tipo: z.literal("produtos"), ...camposDoBloco, itens: z.array(itemProdutoBuscaSchema) }),
]);
export type BlocoBusca = z.infer<typeof blocoBuscaSchema>;

export const respostaBuscaUnificadaSchema = z.object({
  termo: z.string(),
  // O Suporte oficial nunca entra entre as Empresas: aparece à parte, só em "Todos".
  oficiais: z.array(identidadeVisivelSchema),
  blocos: z.array(blocoBuscaSchema),
});
export type RespostaBuscaUnificada = z.infer<typeof respostaBuscaUnificadaSchema>;

/* ---------- Local da busca ---------- */

// Região para "Buscando em: Contagem/MG". Vem da malha oficial local: não chama serviço externo.
export const localBuscaSchema = z
  .object({ descricao: z.string(), latitude: coordenadasSchema.shape.latitude, longitude: coordenadasSchema.shape.longitude })
  .strict();
export type LocalBusca = z.infer<typeof localBuscaSchema>;

/*
 * ESCOLHA DE LOCAL guardada no APARELHO (Web: localStorage; Mobile: expo-secure-store), por identidade. Formato
 * único para os dois apps: o local (com o `enderecoId` quando é endereço salvo, para usar o ponto ATUAL dele e
 * deixar de usá-lo se for excluído) ou `{ "semLocal": true }` — "Buscar sem local" também é escolha e continua
 * valendo depois de reabrir. Nada disso vai ao servidor como cadastro.
 */
export type LocalGuardado = LocalBusca & { enderecoId: string | null };
// null = nada guardado (vale a sugestão); `{ local: null }` = buscar sem local.
export type EscolhaDeLocal = { local: LocalGuardado | null } | null;

export const chaveEscolhaDeLocal = (identidadeId: string) => `jaa.busca.local.${identidadeId}`;

export function lerEscolhaDeLocal(salvo: string | null): EscolhaDeLocal {
  if (!salvo) return null;
  try {
    const bruto: unknown = JSON.parse(salvo);
    if (typeof bruto !== "object" || bruto === null) return null;
    const { enderecoId, semLocal, ...local } = bruto as Record<string, unknown>;
    if (semLocal === true) return { local: null };
    const lido = localBuscaSchema.safeParse(local);
    if (!lido.success) return null;
    return { local: { ...lido.data, enderecoId: typeof enderecoId === "string" && enderecoId !== "" ? enderecoId : null } };
  } catch {
    return null;
  }
}

export function gravarEscolhaDeLocal(local: LocalGuardado | null): string {
  return JSON.stringify(local ? { descricao: local.descricao, latitude: local.latitude, longitude: local.longitude, enderecoId: local.enderecoId } : { semLocal: true });
}

export const listaLocaisBuscaSchema = z.object({ locais: z.array(localBuscaSchema) });
export type ListaLocaisBusca = z.infer<typeof listaLocaisBuscaSchema>;

export const regiaoDoPontoSchema = z.object({ descricao: z.string().nullable() });
export type RegiaoDoPonto = z.infer<typeof regiaoDoPontoSchema>;

/* ---------- Apresentação compartilhada por Web e Mobile (pura) ---------- */

export type ConsultaBuscaCliente = {
  termo: string;
  tipo: FiltroTipoBusca;
  local?: Pick<LocalBusca, "latitude" | "longitude"> | null | undefined;
  pagina?: number | undefined;
  filtros?: FiltrosBusca | undefined;
};

export type FiltrosBusca = Partial<{
  raioKm: number;
  tipoEmpresaId: string;
  abertoAgora: boolean;
  entrega: boolean;
  retirada: boolean;
  servicoId: string;
  especialidadeId: string;
  opcaoId: string;
  disponivelAgora: boolean;
  precoMaxCentavos: number;
  duracaoMaxMinutos: number;
  agendavel: boolean;
}>;

/** Monta a query string: só os filtros que este tipo aceita e que estão de fato ligados. */
export function parametrosDaBusca({ termo, tipo, local, pagina = 0, filtros = {} }: ConsultaBuscaCliente): string {
  const parametros = new URLSearchParams({ termo: termo.trim(), tipo });
  if (local) {
    parametros.set("latitude", String(local.latitude));
    parametros.set("longitude", String(local.longitude));
  }
  if (pagina > 0) parametros.set("pagina", String(pagina));
  const aceitos: readonly string[] = FILTROS_POR_TIPO_BUSCA[tipo];
  for (const [campo, valor] of Object.entries(filtros)) {
    if (!aceitos.includes(campo) || valor === undefined || valor === false) continue;
    parametros.set(campo, String(valor));
  }
  return parametros.toString();
}

export function rotuloDoBloco(tipo: TipoBlocoBusca, total: number): string {
  return `${ROTULO_FILTRO_TIPO_BUSCA[tipo]} (${total})`;
}

/**
 * Tocar num SERVIÇO agendável da busca abre o fluxo de agendar de sempre JÁ NESSE serviço (direto em dia e
 * horário; voltar deixa trocar). `servicoId` é o id do serviço da agenda (`agenda`) ou da oferta da equipe
 * (`equipe`), lido da `chave`; null se não der para ler, e aí o fluxo começa escolhendo, como pelo perfil.
 */
export interface AgendarPelaBusca {
  modo: "agenda" | "equipe";
  prestador: ItemServicoBusca["prestador"];
  servicoId: string | null;
}

export function agendarPelaBusca(item: Pick<ItemServicoBusca, "chave" | "origem" | "agendavel" | "prestador">): AgendarPelaBusca | null {
  if (!item.agendavel) return null;
  const prefixo = `${item.origem}:`;
  const id = item.chave.startsWith(prefixo) ? item.chave.slice(prefixo.length) : "";
  return { modo: item.origem === "equipe" ? "equipe" : "agenda", prestador: item.prestador, servicoId: z.uuid().safeParse(id).success ? id : null };
}

export type TotaisDosFiltros = Partial<Record<FiltroTipoBusca, number>>;

/**
 * Números das ABAS: sempre os `total` reais da API, nunca os cards na tela. A resposta de "Todos" dá o de cada
 * tipo (e "Todos" é a soma deles); a aba aberta usa o próprio bloco, que já leva os filtros dela. Bloco que
 * falhou fica sem número, em vez de um zero falso — e também o que PRECISA DE LOCAL e veio vazio por isso
 * ("Profissionais (0)" sem local diria que não há ninguém, quando só falta dizer onde).
 */
export function totaisDosFiltros(resumo: Pick<RespostaBuscaUnificada, "blocos"> | null, blocoDaAba?: BlocoBusca): TotaisDosFiltros {
  const totais: TotaisDosFiltros = {};
  if (resumo && resumo.blocos.length > 0) {
    let soma = 0;
    let completo = true;
    for (const bloco of resumo.blocos) {
      if (bloco.indisponivel) completo = false;
      else {
        if (!faltaLocalNoBloco(bloco)) totais[bloco.tipo] = bloco.total;
        soma += bloco.total;
      }
    }
    if (completo) totais.todos = soma;
  }
  if (blocoDaAba && !blocoDaAba.indisponivel && !faltaLocalNoBloco(blocoDaAba)) totais[blocoDaAba.tipo] = blocoDaAba.total;
  return totais;
}

const faltaLocalNoBloco = (bloco: Pick<BlocoBusca, "precisaDeLocal" | "total">) => bloco.precisaDeLocal && bloco.total === 0;

/**
 * Aba aberta vazia porque falta o LOCAL (profissionais e os serviços deles exigem a cobertura do ponto): o
 * texto pede o local, em vez de "Nada encontrado". null = o vazio é de verdade.
 */
export function textoBuscaSemLocal(bloco: Pick<BlocoBusca, "tipo" | "precisaDeLocal" | "total"> | undefined): string | null {
  if (!bloco || !faltaLocalNoBloco(bloco)) return null;
  return bloco.tipo === "profissionais" ? "Para ver profissionais, escolha onde buscar." : "Para ver os serviços de profissionais, escolha onde buscar.";
}

/**
 * FILTROS DA PRÓXIMA PÁGINA ("Mostrar mais"). O raio automático é decidido na primeira página; as seguintes
 * vão no MESMO raio, para o total não mudar no meio da lista. Exceção: Empresas que vieram do ÚLTIMO degrau
 * ampliado podem ser as encontradas "pelo nome, em qualquer distância" — o que um raio fixo não expressa (com
 * ele, a página 2 perdia esses resultados). Sem raio fixo, a API refaz a mesma decisão da página 1.
 */
export function filtrosDaProximaPagina(bloco: Pick<BlocoBusca, "tipo" | "raioKm" | "ampliado">, filtros: FiltrosBusca): FiltrosBusca {
  if (bloco.raioKm === null || filtros.raioKm !== undefined) return filtros;
  if (bloco.tipo === "empresas" && bloco.ampliado && bloco.raioKm === ESCADA_RAIOS_BUSCA_KM.at(-1)) return filtros;
  return { ...filtros, raioKm: bloco.raioKm };
}

export function rotuloDoFiltro(opcao: FiltroTipoBusca, total: number | undefined): string {
  return total === undefined ? ROTULO_FILTRO_TIPO_BUSCA[opcao] : `${ROTULO_FILTRO_TIPO_BUSCA[opcao]} (${total})`;
}

/** Em "Todos" só aparece seção com resultado REAL: nada de "Profissionais (0)". */
export function blocosComResultado(blocos: readonly BlocoBusca[]): BlocoBusca[] {
  return blocos.filter((bloco) => bloco.total > 0);
}

/**
 * Atividades SUGERIDAS para procurar profissionais ("cabeleireiro" → Cabeleireiro, Barbeiro…). São um atalho,
 * não resultados: aparecem em seção própria e não contam como "encontrado".
 */
export function sugestoesDeAtividade(blocos: readonly BlocoBusca[]): IntencaoProfissional[] {
  for (const bloco of blocos) if (bloco.tipo === "profissionais") return bloco.intencoes;
  return [];
}

export const TITULO_SUGESTOES_ATIVIDADE = "Atividades sugeridas";
export const TEXTO_SUGESTOES_ATIVIDADE = "Toque em uma atividade para procurar profissionais dela.";

export function rotuloDistanciaBusca(metros: number | null): string | null {
  if (metros === null) return null;
  if (metros < 1000) return `${metros} m`;
  return `${(metros / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;
}

export function rotuloEntregaBusca(entrega: SituacaoEntregaBusca, retirada: boolean): string | null {
  const partes: Record<SituacaoEntregaBusca, string | null> = {
    disponivel: retirada ? "Entrega na sua região · Retirada" : "Entrega disponível na sua região",
    indisponivel: retirada ? "Só retirada na sua região" : "Entrega indisponível para sua região",
    desconhecida: retirada ? "Entrega e retirada" : "Faz entrega",
    nao_oferece: retirada ? "Somente retirada" : null,
  };
  return partes[entrega];
}

export function rotuloFuncionamentoBusca(funcionamento: { abertoAgora: boolean; controlado: boolean }): string | null {
  // Sem horário configurado a empresa recebe a qualquer hora: não há o que informar.
  if (!funcionamento.controlado) return null;
  return funcionamento.abertoAgora ? "Aberto" : "Fechado";
}

export function textoBuscaSemResultados(termo: string, tipo: FiltroTipoBusca): string {
  const onde = tipo === "todos" ? "" : ` em ${ROTULO_FILTRO_TIPO_BUSCA[tipo]}`;
  return `Nada encontrado${onde} para “${termo}”.`;
}

/** "Mostrar mais": acrescenta a página nova sem repetir item, mantendo o que a primeira página já disse. */
export function juntarPaginaDoBloco(atual: BlocoBusca, nova: BlocoBusca): BlocoBusca {
  if (atual.tipo !== nova.tipo) return nova;
  const chave = (item: unknown): string => {
    const dado = item as { chave?: string; produtoId?: string; identidadeId?: string; identidade?: { identidadeId: string } };
    return dado.chave ?? dado.produtoId ?? dado.identidadeId ?? dado.identidade?.identidadeId ?? "";
  };
  const vistos = new Set((atual.itens as unknown[]).map(chave));
  const itens = [...(atual.itens as unknown[]), ...(nova.itens as unknown[]).filter((item) => !vistos.has(chave(item)))];
  return { ...nova, itens, total: nova.total, ampliado: atual.ampliado, ...(atual.tipo === "profissionais" ? { intencoes: atual.intencoes } : {}) } as BlocoBusca;
}

/**
 * ENQUANTO DIGITA: espera a digitação parar, não repete a mesma consulta e nunca deixa uma resposta antiga
 * vencer uma nova. Sem React de propósito, para ser igual na Web e no Mobile e testável com relógio falso.
 */
export function criarAgendadorDeBusca<T>({
  esperaMs = ESPERA_DIGITACAO_BUSCA_MS,
  consultar,
  aoIniciar,
  aoResponder,
}: {
  esperaMs?: number;
  consultar: (chave: string, sinal: AbortSignal) => Promise<T>;
  aoIniciar: () => void;
  // Devolver `false` (falhou) deixa a mesma consulta poder ser refeita.
  aoResponder: (resposta: T, chave: string) => boolean | void;
}) {
  let marca = 0;
  let temporizador: ReturnType<typeof setTimeout> | null = null;
  let controlador: AbortController | null = null;
  let ultimaChave: string | null = null;

  function cancelar() {
    marca += 1;
    if (temporizador) clearTimeout(temporizador);
    temporizador = null;
    controlador?.abort();
    controlador = null;
    ultimaChave = null;
  }

  return {
    /** `imediato`: trocar filtro ou local não é digitação, não precisa esperar. */
    pedir(chave: string, { imediato = false }: { imediato?: boolean } = {}) {
      if (chave === ultimaChave) return;
      cancelar();
      ultimaChave = chave;
      const minhaMarca = marca;
      const executar = () => {
        temporizador = null;
        controlador = new AbortController();
        aoIniciar();
        void consultar(chave, controlador.signal).then((resposta) => {
          if (minhaMarca === marca && aoResponder(resposta, chave) === false) ultimaChave = null;
        });
      };
      if (imediato) executar();
      else temporizador = setTimeout(executar, esperaMs);
    },
    cancelar,
  };
}
