"use client";

import { useState } from "react";
import { IconeBusca, IconeMaleta, IconeTesoura } from "@/components/ui/icones";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { SERVICOS_PARA_PESQUISA, filtrarServicos, iconeDoServico, textoDaDuracao, type ServicoParaContratar } from "../../lib/contratar-servico";
import { Indicador } from "./partes";

/**
 * TODOS os serviços, em lista vertical compacta (nada escondido atrás de "ver mais"), com pesquisa pelo nome
 * quando a lista é longa. Cada card: ícone, nome, duração, preço (ou "A partir de" o menor) e seleção.
 */
export function ListaDeServicos({ servicos, escolhido, aoEscolher }: { servicos: readonly ServicoParaContratar[]; escolhido: string | null; aoEscolher: (servicoId: string) => void }) {
  const [termo, setTermo] = useState("");
  const visiveis = filtrarServicos(servicos, termo);
  return (
    <div className="flex flex-col gap-2">
      {servicos.length >= SERVICOS_PARA_PESQUISA && (
        <label className="relative flex items-center">
          <IconeBusca className="pointer-events-none absolute left-3 h-4 w-4 text-conteudo-suave" />
          <input data-pesquisa-servico type="search" value={termo} onChange={(evento) => setTermo(evento.target.value)} placeholder="Pesquisar serviço" aria-label="Pesquisar serviço" className="h-10 w-full rounded-jaa-compacto border border-borda bg-superficie pl-9 pr-3 text-sm text-conteudo placeholder:text-conteudo-suave/60 focus:border-marca focus:outline-none" />
        </label>
      )}
      <div role="radiogroup" aria-label="Serviços" className="flex flex-col gap-2">
        {visiveis.map((item) => {
          const ativo = item.servicoId === escolhido;
          return (
            <button
              key={item.servicoId}
              type="button"
              role="radio"
              aria-checked={ativo}
              data-servico={item.nome}
              onClick={() => aoEscolher(item.servicoId)}
              className={`flex min-h-14 items-center gap-3 rounded-jaa border px-3 py-2.5 text-left transition-colors ${ativo ? "border-selecionado-borda bg-selecionado-fundo" : "border-borda bg-superficie hover:border-marca/50"}`}
            >
              <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${ativo ? "bg-superficie text-marca-forte" : "bg-superficie-suave text-conteudo-suave"}`}>
                {iconeDoServico(item) === "tesoura" ? <IconeTesoura className="h-4 w-4" /> : <IconeMaleta className="h-4 w-4" />}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-semibold text-conteudo">{item.nome}</span>
                <span className="text-xs text-conteudo-suave">{textoDaDuracao(item.duracaoMinutos)}</span>
              </span>
              <span className="shrink-0 text-right text-sm font-semibold tabular-nums text-conteudo">
                {item.precosDiferentes && <span className="block text-[11px] font-normal text-conteudo-suave">A partir de</span>}
                {formatarPrecoCentavos(item.menorPrecoCentavos)}
              </span>
              <Indicador ativo={ativo} />
            </button>
          );
        })}
        {visiveis.length === 0 && <p className="px-1 text-sm text-conteudo-suave">Nenhum serviço com “{termo.trim()}”.</p>}
      </div>
    </div>
  );
}
