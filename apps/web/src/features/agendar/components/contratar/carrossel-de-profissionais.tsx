"use client";

import { useRef, useState } from "react";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { IconeBusca, IconePessoas } from "@/components/ui/icones";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { PROFISSIONAIS_PARA_PESQUISA, QUALQUER, filtrarCards, textoDoPreco, type CardDoCarrossel, type EscolhaProfissional, type OpcaoAtendimento } from "../../lib/contratar-servico";
import { Indicador } from "./partes";
import { TrilhoHorizontal, navegarComSetas } from "./trilho-horizontal";

/**
 * "Com quem deseja agendar?": cards uniformes numa linha só (nunca cresce na vertical, com 2 ou 100 profissionais),
 * "Qualquer profissional" primeiro, pesquisa pelo nome em equipes grandes, rádio com setas do teclado.
 */
export function CarrosselDeProfissionais({ cards, escolhido, aoEscolher }: { cards: readonly CardDoCarrossel[]; escolhido: EscolhaProfissional | null; aoEscolher: (chave: EscolhaProfissional) => void }) {
  const [termo, setTermo] = useState("");
  const grupo = useRef<HTMLDivElement>(null);
  const comPesquisa = cards.length > PROFISSIONAIS_PARA_PESQUISA;
  const visiveis = filtrarCards(cards, termo);
  const indiceFocavel = Math.max(0, visiveis.findIndex((card) => card.chave === escolhido));

  function mover(de: number, sentido: 1 | -1) {
    const destino = visiveis[(de + sentido + visiveis.length) % visiveis.length];
    if (!destino) return;
    aoEscolher(destino.chave);
    const botao = grupo.current?.querySelector<HTMLButtonElement>(`[data-profissional-card="${CSS.escape(destino.chave)}"]`);
    botao?.focus();
    botao?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  return (
    <div className="flex flex-col gap-2">
      {comPesquisa && (
        <label className="relative flex items-center">
          <IconeBusca className="pointer-events-none absolute left-3 h-4 w-4 text-conteudo-suave" />
          <input data-pesquisa-profissional type="search" value={termo} onChange={(evento) => setTermo(evento.target.value)} placeholder="Procurar profissional pelo nome" aria-label="Procurar profissional pelo nome" className="h-10 w-full rounded-jaa-compacto border border-borda bg-superficie pl-9 pr-3 text-sm text-conteudo placeholder:text-conteudo-suave/60 focus:border-marca focus:outline-none" />
        </label>
      )}
      <div ref={grupo} role="radiogroup" aria-label="Profissionais">
        <TrilhoHorizontal rotulo="profissionais">
          {visiveis.map((card, indice) => {
            const ativo = card.chave === escolhido;
            const qualquer = card.chave === QUALQUER;
            return (
              <button
                key={card.chave}
                type="button"
                role="radio"
                aria-checked={ativo}
                tabIndex={indice === indiceFocavel ? 0 : -1}
                data-profissional-card={card.chave}
                aria-label={`${card.nome}, ${textoDoPreco(card.precoCentavos, card.aPartirDe)}`}
                onClick={() => aoEscolher(card.chave)}
                onKeyDown={(evento) => navegarComSetas(evento, (sentido) => mover(indice, sentido))}
                className={`relative flex w-[8.25rem] shrink-0 flex-col items-center gap-1 rounded-jaa border px-2 pb-3 pt-3 text-center transition-colors ${ativo ? "border-selecionado-borda bg-selecionado-fundo" : "border-borda bg-superficie hover:border-marca/50"}`}
              >
                <span className="absolute right-2 top-2">
                  <Indicador ativo={ativo} />
                </span>
                {qualquer ? (
                  <span aria-hidden className="grid h-11 w-11 place-items-center rounded-full bg-superficie-suave text-conteudo-suave">
                    <IconePessoas className="h-5 w-5" />
                  </span>
                ) : (
                  <AvatarIdentidade identidade={{ identidadeId: (card as OpcaoAtendimento).identidadeId, nomeExibicao: card.nome, tipo: "pessoal" }} fotoUrl={(card as OpcaoAtendimento).fotoUrl} />
                )}
                <span className="line-clamp-2 min-h-8 text-xs font-semibold leading-4 text-conteudo">{card.nome}</span>
                <span className="min-h-3 text-[11px] leading-3 text-conteudo-suave">{card.papel}</span>
                <span className="mt-1 text-xs font-semibold tabular-nums text-conteudo">
                  {card.aPartirDe && <span className="block text-[10px] font-normal text-conteudo-suave">A partir de</span>}
                  {formatarPrecoCentavos(card.precoCentavos)}
                </span>
              </button>
            );
          })}
        </TrilhoHorizontal>
      </div>
      {comPesquisa && visiveis.length <= 1 && termo.trim() && <p className="text-xs text-conteudo-suave">Nenhum profissional com “{termo.trim()}”.</p>}
    </div>
  );
}

