"use client";

import { useState } from "react";
import { Folha } from "@/components/ui/folha";
import { IconeAjuda } from "@/components/ui/icones";
import { Botao } from "@/components/ui/primitivos";
import { falarComSuporte } from "../lib/suporte";

/**
 * AJUDA — ao lado dos avisos: uma folha curta com o caminho para o Suporte oficial do Jaaa (a conversa
 * de sempre, com a equipe do Jaaa respondendo como "Suporte").
 */
export function BotaoAjuda({ compacto = false }: { compacto?: boolean }) {
  const [aberta, setAberta] = useState(false);
  return (
    <>
      <button
        type="button"
        data-botao-ajuda
        onClick={() => setAberta(true)}
        aria-label="Ajuda"
        title="Ajuda"
        className={`grid shrink-0 place-items-center rounded-full text-conteudo-suave hover:bg-realce hover:text-conteudo ${compacto ? "h-10 w-10" : "h-11 w-11"}`}
      >
        <IconeAjuda className="h-5 w-5" />
      </button>
      {aberta && (
        <Folha rotulo="Ajuda" titulo="Ajuda" aoFechar={() => setAberta(false)}>
          <div data-ajuda className="flex flex-col gap-4 pb-2">
            <p className="text-sm text-conteudo">Dúvida, problema ou sugestão? Converse com a equipe do Jaaa pelo próprio Jaaa.</p>
            <Botao
              data-falar-com-suporte
              larguraTotal
              onClick={() => {
                setAberta(false);
                falarComSuporte();
              }}
            >
              Falar com o Suporte
            </Botao>
          </div>
        </Folha>
      )}
    </>
  );
}
