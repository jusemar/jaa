import type { GrupoOpcoesPublico, ProdutoPublico } from "@jaa/contratos";

// Recorte do catálogo público consultado em 11/12/2026. A programação semanal
// abaixo é demonstrativa, pois o catálogo público só devolve a oferta do dia.
export const imagens = {
  logo: "/restaurantes/sabor-da-casa-logo.webp",
  feijoada: "/restaurantes/sabor-da-casa-feijoada.webp",
  peixe: "/restaurantes/sabor-da-casa-file-de-peixe.webp",
  suco: "/restaurantes/sabor-da-casa-suco-de-laranja.webp",
};

export const pratos: ProdutoPublico[] = [
  {
    id: "14a80e44-da42-40d6-bd6b-ec1770db8122",
    nome: "Feijoada",
    descricao: "Feijoada, arroz branco, couve, farofa e laranja",
    precoCentavos: 1000,
    imagemUrl: imagens.feijoada,
    categoriaId: null,
    disponibilidade: "disponivel",
    personalizavel: false,
  },
  {
    id: "8e31730b-0abc-4d84-803c-060dac910641",
    nome: "Filé de peixe",
    descricao: "Filé de peixe frito, arroz branco, feijão e salada",
    precoCentavos: 1000,
    imagemUrl: imagens.peixe,
    categoriaId: null,
    disponibilidade: "disponivel",
    personalizavel: false,
  },
  {
    id: "22bc4481-4ecc-4f6e-b2ad-b747cb70b7fa",
    nome: "Suco natural de laranja 300 ml",
    descricao: "Feito na hora com laranjas frescas.",
    precoCentavos: 600,
    imagemUrl: imagens.suco,
    categoriaId: null,
    disponibilidade: "disponivel",
    personalizavel: false,
  },
];

export const pratoPersonalizavel: ProdutoPublico = {
  ...pratos[0],
  id: "d0000000-0000-4000-8000-000000000001",
  nome: "Monte seu prato",
  descricao: "Escolha seu tamanho, carne e acompanhamentos.",
  personalizavel: true,
};

export const dias = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

export const diasIniciais = [new Set([0, 2, 4, 5]), new Set([1, 3, 4, 6]), new Set(dias.keys())];

const configuracao = [
  { nome: "Tamanho", minimo: 1, maximo: 1, opcoes: [["Individual", 0], ["Grande", 500]] },
  { nome: "Carne", minimo: 1, maximo: 1, opcoes: [["Frango grelhado", 0], ["Filé de peixe", 300]] },
  { nome: "Acompanhamentos", minimo: 1, maximo: 2, opcoes: [["Arroz", 0], ["Feijão", 0], ["Couve", 0], ["Farofa", 100]] },
] as const;

export const gruposDeMontagem: GrupoOpcoesPublico[] = configuracao.map((grupo, indice) => ({
  id: `d1000000-0000-4000-8000-00000000000${indice}`,
  nome: grupo.nome,
  instrucao: null,
  minimoEscolhas: grupo.minimo,
  maximoEscolhas: grupo.maximo,
  opcoes: grupo.opcoes.map(([nome, precoAdicionalCentavos], opcao) => ({
    id: `d2000000-0000-4000-8000-0000000000${indice}${opcao}`,
    nome,
    precoAdicionalCentavos,
  })),
}));
