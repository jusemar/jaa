"use client";

import type { AlteracoesDaProposta } from "../lib/equipe";

/**
 * O QUE MUDA da versão em vigor para a proposta: horários dia a dia (antes → depois), serviços/preços e, se o
 * resto ficou igual, uma frase dizendo isso. Ninguém precisa comparar duas propostas inteiras de cabeça.
 */
export function AlteracoesPropostas({ alteracoes, titulo = "Alterações propostas" }: { alteracoes: AlteracoesDaProposta; titulo?: string }) {
  const { dias, servicos, financeiroMudou, modeloMudou } = alteracoes;
  const nada = dias.length === 0 && servicos.length === 0 && !financeiroMudou && !modeloMudou;
  return (
    <section data-alteracoes-propostas aria-label={titulo} className="flex flex-col gap-3 rounded-jaa border border-ouro/60 bg-ouro/10 p-3">
      <h4 className="text-sm font-bold text-conteudo">{titulo}</h4>
      {nada && <p className="text-sm text-conteudo">Nenhuma mudança em relação às condições em vigor.</p>}
      {dias.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {dias.map((item) => (
            <li key={item.dia} data-alteracao-dia={item.dia} className="flex flex-col rounded-jaa-compacto bg-superficie px-3 py-2 text-sm">
              <span className="font-semibold text-conteudo">{item.dia}</span>
              <span className="text-conteudo-suave">
                Antes: <span className="line-through decoration-conteudo-suave/60">{item.antes}</span>
              </span>
              <span className="font-medium text-conteudo">Depois: {item.depois}</span>
            </li>
          ))}
        </ul>
      )}
      {servicos.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm text-conteudo">
          {servicos.map((linha) => (
            <li key={linha}>{linha}</li>
          ))}
        </ul>
      )}
      {modeloMudou && <p className="text-sm text-conteudo">Muda quem define serviços, preços e horários.</p>}
      {financeiroMudou && <p className="text-sm text-conteudo">As condições financeiras mudam (veja a comissão abaixo).</p>}
      {!nada && (servicos.length === 0 || !financeiroMudou) && (
        <p className="text-xs text-conteudo-suave">
          {servicos.length === 0 && !financeiroMudou && !modeloMudou
            ? "As demais condições permanecem inalteradas."
            : servicos.length === 0
              ? "Serviços e preços permanecem inalterados."
              : "As condições financeiras permanecem inalteradas."}
        </p>
      )}
    </section>
  );
}
