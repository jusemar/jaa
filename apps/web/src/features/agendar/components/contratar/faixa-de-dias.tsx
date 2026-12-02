"use client";

import type { DataLocal } from "@jaa/contratos";
import { Fragment, useRef, useState } from "react";
import { IconeSeta } from "@/components/ui/icones";
import { abreviacaoDoMes, diaDaSemana, iniciosDosMeses, mesDeReferencia, numeroDoDia } from "../../lib/contratar-servico";
import { TrilhoHorizontal, navegarComSetas } from "./trilho-horizontal";

/**
 * "Escolha o dia": a janela inteira numa faixa horizontal (arrasta com o mouse, desliza com o dedo). Em destaque, o
 * mês e o ano da data ESCOLHIDA (sem escolha, o do primeiro dia à vista); na faixa, cada mês novo começa com a marca
 * dele ("Dez"), separando o mês anterior do seguinte. As setas pulam para o início do mês. Dias sem horário ficam
 * desabilitados — menos HOJE quando só cabe a fila (`diaSoParaFila`): tocável, tracejado, para dizer "quero hoje".
 */
export function FaixaDeDias({ dias, comHorario, selecionado, diaSoParaFila = null, aoEscolher }: { dias: readonly DataLocal[]; comHorario: ReadonlySet<DataLocal> | "erro" | null; selecionado: DataLocal | null; diaSoParaFila?: DataLocal | null; aoEscolher: (dia: DataLocal) => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  const [primeiroAVista, setPrimeiroAVista] = useState<DataLocal | null>(null);
  const disponivel = (dia: DataLocal) => comHorario === "erro" || (comHorario !== null && comHorario.has(dia));
  const tocavel = (dia: DataLocal) => disponivel(dia) || dia === diaSoParaFila;
  const tocaveis = dias.filter(tocavel);
  const inicios = iniciosDosMeses(dias);
  const primeiro = primeiroAVista ?? dias[0] ?? "";
  const indiceMes = Math.max(0, inicios.filter((inicio) => inicio <= primeiro).length - 1);

  const aoRolar = (trilho: HTMLDivElement) => {
    const a = [...trilho.querySelectorAll<HTMLElement>("[data-dia]")].find((el) => el.offsetLeft + el.offsetWidth > trilho.scrollLeft + 4)?.dataset.dia;
    if (a && a !== primeiroAVista) setPrimeiroAVista(a);
  };

  function irAoMes(indice: number) {
    const alvo = inicios[indice];
    const el = alvo ? caixa.current?.querySelector<HTMLElement>(`[data-dia="${alvo}"]`) : null;
    const trilho = el?.parentElement;
    if (el && trilho) trilho.scrollTo({ left: el.offsetLeft - trilho.offsetLeft, behavior: "smooth" });
  }

  function mover(de: DataLocal, sentido: 1 | -1) {
    const destino = tocaveis[(tocaveis.indexOf(de) + sentido + tocaveis.length) % tocaveis.length];
    if (!destino) return;
    aoEscolher(destino);
    caixa.current?.querySelector<HTMLButtonElement>(`[data-dia="${destino}"]`)?.focus();
  }

  const seta = "grid h-8 w-8 place-items-center rounded-full text-conteudo-suave hover:bg-realce hover:text-conteudo disabled:opacity-30 disabled:hover:bg-transparent";
  return (
    <div ref={caixa} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <button type="button" data-mes-anterior aria-label="Mês anterior" disabled={indiceMes === 0} onClick={() => irAoMes(indiceMes - 1)} className={seta}>
          <IconeSeta className="h-4 w-4 rotate-180" />
        </button>
        <p data-mes-da-faixa aria-live="polite" className="text-center text-sm font-semibold text-conteudo">
          {primeiro ? mesDeReferencia(selecionado, primeiro) : ""}
        </p>
        <button type="button" data-mes-seguinte aria-label="Próximo mês" disabled={indiceMes >= inicios.length - 1} onClick={() => irAoMes(indiceMes + 1)} className={seta}>
          <IconeSeta className="h-4 w-4" />
        </button>
      </div>
      {comHorario === null && <p className="text-xs text-conteudo-suave">Verificando os dias com horário…</p>}
      <div role="radiogroup" aria-label="Dias">
        <TrilhoHorizontal rotulo="dias" aoRolar={aoRolar}>
          {dias.map((dia, indice) => {
            const ativo = dia === selecionado;
            const livre = disponivel(dia);
            const soFila = !livre && dia === diaSoParaFila;
            const viraMes = indice > 0 && inicios.includes(dia);
            return (
              <Fragment key={dia}>
                {viraMes && (
                  <span aria-hidden data-virada-mes={dia.slice(0, 7)} className="flex h-16 w-6 shrink-0 items-center justify-center rounded-jaa-compacto bg-superficie-suave text-[10px] font-semibold uppercase tracking-wide text-conteudo-suave [writing-mode:vertical-rl] rotate-180">
                    {abreviacaoDoMes(dia)}
                  </span>
                )}
                <button
                  type="button"
                  role="radio"
                  aria-checked={ativo}
                  disabled={!livre && !soFila}
                  tabIndex={ativo || (!selecionado && dia === tocaveis[0]) ? 0 : -1}
                  data-dia={dia}
                  data-so-fila={soFila || undefined}
                  aria-label={`${diaDaSemana(dia)}, ${numeroDoDia(dia)} de ${mesDeReferencia(dia, dia)}${soFila ? ", hoje, sem horário: fila de espera" : livre ? "" : ", sem horário"}`}
                  onClick={() => aoEscolher(dia)}
                  onKeyDown={(evento) => navegarComSetas(evento, (sentido) => mover(dia, sentido))}
                  className={`flex h-16 w-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-jaa-compacto border text-center transition-colors ${ativo ? "border-marca-forte bg-marca-forte text-marca-conteudo" : livre ? "border-borda bg-superficie text-conteudo hover:border-marca" : soFila ? "border-dashed border-conteudo-suave/50 bg-superficie text-conteudo-suave hover:border-marca" : "cursor-not-allowed border-transparent bg-superficie-suave text-conteudo-suave/50"}`}
                >
                  <span className="text-[11px] font-medium">{diaDaSemana(dia)}</span>
                  <span className="text-base font-bold tabular-nums">{numeroDoDia(dia)}</span>
                </button>
              </Fragment>
            );
          })}
        </TrilhoHorizontal>
      </div>
    </div>
  );
}
