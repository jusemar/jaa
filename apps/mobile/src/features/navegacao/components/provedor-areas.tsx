import { createContext, useContext } from "react";
import type { IdArea } from "../lib/areas";

/*
 * AS ÁREAS DO MOMENTO (da identidade atuante e das capacidades da conta), montadas pelo layout das
 * abas e oferecidas a qualquer tela abaixo dele. `abrirArea` é o ÚNICO jeito de ir de uma área para
 * outra: área na barra → a aba dela; área que não coube → "Mais" com ela aberta. (Aba escondida na
 * barra nativa não pode ser aberta de jeito nenhum — por isso ninguém navega para ela direto.)
 */
export interface ValorAreas {
  areas: readonly IdArea[];
  visiveis: readonly IdArea[];
  excedentes: readonly IdArea[];
  // `parametros`: o que a tela de destino lê do endereço (ex.: `secao` da Agenda).
  abrirArea: (area: IdArea, parametros?: Record<string, string>) => void;
}

const SEM_AREAS: ValorAreas = { areas: [], visiveis: [], excedentes: [], abrirArea: () => undefined };

export const ContextoAreas = createContext<ValorAreas>(SEM_AREAS);

export function useAreas(): ValorAreas {
  return useContext(ContextoAreas);
}
