"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { roteiro } from "./roteiro-balcao";

// A posição dos personagens, a passagem da marmita e o painel compartilham
// o relógio nativo do SVG. Pausar não reinicia o percurso em andamento.
export function useVisitaBalcao(abrirCardapio: boolean) {
  const inicial = abrirCardapio ? 1 : 0;
  const [etapa, definirEtapa] = useState(inicial);
  const [pausa, pausar] = useState(abrirCardapio);
  const [reduzido, reduzir] = useState(false);
  const [visivel, mostrar] = useState(false);
  const relogio = useRef<SVGSVGElement>(null);
  const palco = useRef<HTMLElement>(null);
  const fim = etapa === roteiro.length - 1;

  useLayoutEffect(() => {
    const svg = relogio.current;
    if (!svg) return;
    svg.pauseAnimations();
    svg.setCurrentTime(roteiro[inicial].inicio);
    const pref = window.matchMedia("(prefers-reduced-motion: reduce)");
    const atualizar = () => {
      reduzir(pref.matches);
      if (pref.matches) pausar(true);
    };
    atualizar();
    pref.addEventListener("change", atualizar);
    return () => pref.removeEventListener("change", atualizar);
  }, [inicial]);

  useEffect(() => {
    let naTela = false;
    const atualizar = () => mostrar(naTela && !document.hidden);
    const observador = new IntersectionObserver(
      ([e]) => {
        naTela = e.intersectionRatio >= 0.2;
        atualizar();
      },
      { threshold: 0.2 },
    );
    if (palco.current) observador.observe(palco.current);
    document.addEventListener("visibilitychange", atualizar);
    return () => {
      observador.disconnect();
      document.removeEventListener("visibilitychange", atualizar);
    };
  }, []);

  useEffect(() => {
    const svg = relogio.current;
    if (!svg || pausa || !visivel || fim) return;
    const proxima = etapa + 1;
    const espera = reduzido
      ? roteiro[proxima].inicio - roteiro[etapa].inicio
      : Math.max(0, roteiro[proxima].inicio - svg.getCurrentTime());
    if (!reduzido) svg.unpauseAnimations();
    const timer = window.setTimeout(() => {
      svg.setCurrentTime(
        reduzido ? roteiro[proxima].quadro : roteiro[proxima].inicio,
      );
      definirEtapa(proxima);
    }, espera * 1000);
    return () => {
      window.clearTimeout(timer);
      svg.pauseAnimations();
    };
  }, [etapa, pausa, visivel, fim, reduzido]);

  function ir(destino: number, reproduzir = false) {
    const svg = relogio.current;
    if (!svg) return;
    svg.pauseAnimations();
    svg.setCurrentTime(
      reproduzir ? roteiro[destino].inicio : roteiro[destino].quadro,
    );
    pausar(!reproduzir);
    definirEtapa(destino);
  }
  return { etapa, pausa, pausar, ir, fim, palco, relogio };
}
