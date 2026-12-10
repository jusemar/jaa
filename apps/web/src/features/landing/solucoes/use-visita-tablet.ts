"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { roteiroTablet } from "./roteiro-tablet";

export function useVisitaTablet() {
  const [etapa, atualizarEtapa] = useState(0);
  const [pausa, pausar] = useState(false);
  const [visivel, atualizarVisibilidade] = useState(false);
  const [reduzido, reduzir] = useState(false);
  const cena = useRef<SVGSVGElement>(null);
  const fim = etapa === roteiroTablet.length - 1;

  useLayoutEffect(() => {
    const svg = cena.current;
    if (!svg) return;
    svg.pauseAnimations();
    svg.setCurrentTime(0);
    // As trilhas SVG referenciam este instante. Antes de hidratar, o cenário é estático.
    svg.querySelector<SVGSetElement>("#relogio-tablet")?.beginElement();
    const preferencia = window.matchMedia("(prefers-reduced-motion: reduce)");
    const aplicar = () => {
      reduzir(preferencia.matches);
      if (preferencia.matches) {
        pausar(true);
        svg.pauseAnimations();
      }
    };
    aplicar();
    preferencia.addEventListener("change", aplicar);
    return () => preferencia.removeEventListener("change", aplicar);
  }, []);

  useEffect(() => {
    const svg = cena.current;
    if (!svg) return;
    let dentro = false;
    const atualizar = () => {
      const ativa = dentro && !document.hidden;
      if (!ativa) svg.pauseAnimations();
      atualizarVisibilidade(ativa);
    };
    const observador = new IntersectionObserver(
      ([entrada]) => {
        dentro = entrada.intersectionRatio >= 0.25;
        atualizar();
      },
      { threshold: 0.25 },
    );
    observador.observe(svg);
    document.addEventListener("visibilitychange", atualizar);
    return () => {
      observador.disconnect();
      document.removeEventListener("visibilitychange", atualizar);
    };
  }, []);

  function ir(destino: number, reproduzir = false) {
    const svg = cena.current;
    if (!svg) return;
    svg.pauseAnimations();
    svg.setCurrentTime(
      reproduzir && !reduzido
        ? roteiroTablet[destino].inicio
        : roteiroTablet[destino].quadro,
    );
    atualizarEtapa(destino);
    pausar(!reproduzir);
  }

  useEffect(() => {
    const svg = cena.current;
    if (!svg || pausa || !visivel || fim) return;
    const proxima = roteiroTablet[etapa + 1];
    const espera = reduzido
      ? proxima.inicio - roteiroTablet[etapa].inicio
      : Math.max(0, proxima.inicio - svg.getCurrentTime());
    if (!reduzido) svg.unpauseAnimations();
    const timer = window.setTimeout(() => {
      svg.setCurrentTime(reduzido ? proxima.quadro : proxima.inicio);
      atualizarEtapa(etapa + 1);
    }, espera * 1000);
    return () => {
      svg.pauseAnimations();
      window.clearTimeout(timer);
    };
  }, [etapa, fim, pausa, reduzido, visivel]);

  return { cena, etapa, fim, pausa, ir, pausar };
}
