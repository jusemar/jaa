import * as z from "zod";
import { coordenadasSchema, criarEnderecoEntradaSchema } from "../enderecos/endereco.ts";
import { profissionalEncontradoSchema } from "./perfil-profissional.ts";

/*
 * BUSCA DE PROFISSIONAIS ("Pesquisar no Jaa" sem @).
 *
 * 1. INTENÇÃO: o texto é resolvido no dicionário de termos em intenções ESTRUTURADAS — atividade +
 *    (especialidade | opção). Ambíguo ("moto") = várias intenções, e quem escolhe é a pessoa: o Jaa não
 *    decide em silêncio. Quando o texto também aparece em SERVIÇOS OFERECIDOS ou PALAVRAS-CHAVE de
 *    perfis ativos, vem ainda uma intenção de TEXTO LIVRE (`termoLivre`), que procura nas quatro fontes
 *    juntas (atividade, especialidade, serviço oferecido ativo e palavra-chave).
 * 2. LOCAL DA PESQUISA: um ponto confirmado no mapa (local já cadastrado, endereço digitado ou GPS).
 *    É PARÂMETRO da consulta, não é cadastro nem "base" — nada é gravado.
 * 3. MATCHING: a base do profissional dentro do RAIO da pesquisa E uma área de atuação dele que
 *    cubra o ponto. Resultado paginado, só com dados públicos (`profissionalEncontradoSchema`).
 */

export const TERMO_LIVRE_TAMANHO_MAXIMO = 80;

export const intencaoProfissionalSchema = z.object({
  // null só na intenção de TEXTO LIVRE.
  servicoId: z.uuid().nullable(),
  especialidadeId: z.uuid().nullable(),
  opcaoId: z.uuid().nullable(),
  // Texto procurado em todas as fontes (atividade, especialidade, serviço oferecido, palavra-chave); null = intenção do catálogo.
  termoLivre: z.string().nullable(),
  // "Entregador · Moto", "Cabeleireiro · Corte masculino", "Mototáxi", "“corte” em atividades, serviços e palavras-chave".
  rotulo: z.string(),
  // true = o texto corresponde exatamente a um termo desta intenção (grafia normalizada).
  exata: z.boolean(),
});

export type IntencaoProfissional = z.infer<typeof intencaoProfissionalSchema>;

export const respostaIntencoesProfissionaisSchema = z.object({ intencoes: z.array(intencaoProfissionalSchema) });

export type RespostaIntencoesProfissionais = z.infer<typeof respostaIntencoesProfissionaisSchema>;

// Raios oferecidos na busca (km). "Até X km" é distância geográfica, não de rota.
export const RAIOS_BUSCA_PROFISSIONAIS_KM = [5, 10, 20, 30, 50] as const;
export const RAIO_BUSCA_PROFISSIONAIS_PADRAO_KM = 10;
export const TAMANHO_PAGINA_BUSCA_PROFISSIONAIS = 20;
// Teto de páginas: a busca nunca vira listagem ilimitada (distribuição ampla é das Oportunidades).
export const MAXIMO_PAGINAS_BUSCA_PROFISSIONAIS = 10;

const inteiroDaUrl = z.coerce.number().int();

// Chega como query string: números convertidos e validados aqui.
// Ou uma intenção do CATÁLOGO (`servicoId` + especialidade/opção), ou um TEXTO LIVRE (`termo`) — nunca os dois.
export const buscarProfissionaisEntradaSchema = z
  .object({
    servicoId: z.uuid().optional(),
    especialidadeId: z.uuid().optional(),
    opcaoId: z.uuid().optional(),
    termo: z.string().trim().min(2, "Digite ao menos 2 letras.").max(TERMO_LIVRE_TAMANHO_MAXIMO).optional(),
    latitude: z.coerce.number().pipe(coordenadasSchema.shape.latitude),
    longitude: z.coerce.number().pipe(coordenadasSchema.shape.longitude),
    raioKm: inteiroDaUrl.refine((km) => (RAIOS_BUSCA_PROFISSIONAIS_KM as readonly number[]).includes(km), "Raio inválido: use 5, 10, 20, 30 ou 50 km."),
    pagina: inteiroDaUrl.min(0).max(MAXIMO_PAGINAS_BUSCA_PROFISSIONAIS - 1).default(0),
  })
  .strict()
  .refine((dados) => (dados.servicoId === undefined) !== (dados.termo === undefined), "Informe uma atividade ou um texto.")
  .refine((dados) => dados.servicoId !== undefined || (dados.especialidadeId === undefined && dados.opcaoId === undefined), "Especialidade e opção só com atividade.");

export type BuscarProfissionaisEntrada = z.input<typeof buscarProfissionaisEntradaSchema>;

export const paginaProfissionaisEncontradosSchema = z.object({
  itens: z.array(profissionalEncontradoSchema),
  pagina: z.number().int().min(0),
  temMais: z.boolean(),
});

export type PaginaProfissionaisEncontrados = z.infer<typeof paginaProfissionaisEncontradosSchema>;

// Endereço digitado só para LOCALIZAR o ponto da pesquisa (palpite para abrir o mapa). Não é salvo.
export const localizarEnderecoPesquisaEntradaSchema = criarEnderecoEntradaSchema.pick({
  cep: true,
  logradouro: true,
  numero: true,
  bairro: true,
  cidade: true,
  uf: true,
});

export type LocalizarEnderecoPesquisaEntrada = z.input<typeof localizarEnderecoPesquisaEntradaSchema>;
