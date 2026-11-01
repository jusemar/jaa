"use client";

import { IconeBusca } from "@/components/ui/icones";

/**
 * PESQUISAR NO JAA — o campo, na coluna lateral. Os resultados aparecem na área CENTRAL (`AreaBusca`), nunca
 * espremidos aqui: é uma busca só para pessoas, empresas, profissionais, serviços e produtos.
 *
 * Focado, o campo fica IGUAL: sem anel nem contorno verde. É campo de TEXTO, então o cursor piscando já mostra
 * o foco (mesma exceção do compositor: `campo-sem-contorno`, em globals.css).
 */
export function PesquisaJaa({ termo, aoMudar, aoFocar }: { termo: string; aoMudar: (termo: string) => void; aoFocar?: (() => void) | undefined }) {
  return (
    <search className="flex flex-col gap-2">
      <label className="flex min-h-11 items-center gap-2 rounded-jaa-compacto border border-borda bg-superficie px-3 text-conteudo-suave sm:min-h-10">
        <span className="sr-only">Pesquisar no Jaaa</span>
        <IconeBusca className="h-4 w-4 shrink-0" />
        <input
          type="search"
          name="pesquisaJaa"
          value={termo}
          onChange={(evento) => aoMudar(evento.target.value)}
          onFocus={aoFocar}
          placeholder="Pesquisar no Jaaa"
          aria-label="Pesquisar no Jaaa"
          autoComplete="off"
          className="campo-sem-contorno min-w-0 flex-1 bg-transparent text-sm text-conteudo outline-none placeholder:text-conteudo-suave"
        />
      </label>
    </search>
  );
}
