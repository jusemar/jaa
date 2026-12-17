type CategoriaDeSolucao =
  | "vendas-e-autoatendimento"
  | "alimentacao-e-entregas"
  | "agendamento-e-servicos";

type SolucaoPublica = {
  href: `/${string}`;
  titulo: string;
  descricao: string;
  categoria: CategoriaDeSolucao;
};

export const origemPublica = "https://jaaa.com.br";
export const compraRapidaPublica = {
  href: "/compra-rapida",
  titulo: "Compra Rápida",
  descricao: "Do QR Code ao pedido pago para retirada no balcão.",
  categoria: "vendas-e-autoatendimento",
} satisfies SolucaoPublica;

export const restaurantesPublica = {
  href: "/restaurantes",
  titulo: "Restaurantes",
  descricao: "Cardápio digital, atendimento, pedidos e entregas em um só lugar.",
  categoria: "alimentacao-e-entregas",
} satisfies SolucaoPublica;

// Entram aqui somente soluções com página pública pronta. A Home e o sitemap
// partem das mesmas rotas. Um catálogo futuro pode agrupá-las por categoria.
export const solucoesPublicas: readonly SolucaoPublica[] = [
  compraRapidaPublica,
  restaurantesPublica,
];
