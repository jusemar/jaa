import type { IdArea } from "./areas";

// O endereço de cada aba (o "/" é Conversas).
const ENDERECO_DA_AREA = {
  conversas: "/",
  contatos: "/contatos",
  entregas: "/entrega",
  profissional: "/profissional",
  agenda: "/agenda",
  vinculos: "/vinculos",
  perfil: "/perfil",
  pedidos: "/pedidos",
  produtos: "/produtos",
  logistica: "/logistica",
  equipe: "/equipe",
} as const satisfies Record<IdArea, string>;

export type DestinoDaArea = { pathname: (typeof ENDERECO_DA_AREA)[IdArea]; params: Record<string, string> } | { pathname: "/mais/[area]"; params: Record<string, string> & { area: IdArea } };

/**
 * Para onde ir ao abrir uma área: a aba dela, se está na barra; senão "Mais" com ela aberta. `null` =
 * a área não existe agora para quem está agindo (ninguém navega para uma aba escondida).
 */
export function destinoDaArea(area: IdArea, barra: { visiveis: readonly IdArea[]; excedentes: readonly IdArea[] }, parametros: Record<string, string> = {}): DestinoDaArea | null {
  if (barra.visiveis.includes(area)) return { pathname: ENDERECO_DA_AREA[area], params: parametros };
  if (barra.excedentes.includes(area)) return { pathname: "/mais/[area]", params: { ...parametros, area } };
  return null;
}
