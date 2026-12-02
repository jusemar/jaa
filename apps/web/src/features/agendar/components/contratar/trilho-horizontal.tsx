"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { IconeSeta } from "@/components/ui/icones";

/**
 * TRILHO HORIZONTAL arrastável: no computador, clicar e arrastar os próprios itens (cursor grab/grabbing); no
 * toque, o deslizar nativo. Um arraste de mais de 6 px NUNCA vira clique (o clique que vem depois é engolido).
 * Setas discretas só de apoio, quando há o que rolar. Uma linha só: não cresce na vertical.
 */
export function TrilhoHorizontal({ children, rotulo, aoRolar }: { children: ReactNode; rotulo: string; aoRolar?: (trilho: HTMLDivElement) => void }) {
  const trilho = useRef<HTMLDivElement>(null);
  const arraste = useRef<{ x: number; scroll: number; moveu: boolean; id: number } | null>(null);
  const engolirClique = useRef(false);
  const [arrastando, setArrastando] = useState(false);
  const [pontas, setPontas] = useState({ inicio: true, fim: true });

  const medir = () => {
    const el = trilho.current;
    if (!el) return;
    setPontas({ inicio: el.scrollLeft <= 2, fim: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 });
    aoRolar?.(el);
  };
  useEffect(() => {
    medir();
    const el = trilho.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observador = new ResizeObserver(() => medir());
    observador.observe(el);
    return () => observador.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [children]);

  const rolar = (sentido: 1 | -1) => trilho.current?.scrollBy({ left: sentido * Math.max(160, (trilho.current.clientWidth ?? 0) * 0.7), behavior: "smooth" });

  return (
    <div className="group relative" data-trilho={rotulo}>
      <div
        ref={trilho}
        onScroll={medir}
        onPointerDown={(evento) => {
          if (evento.pointerType !== "mouse" || evento.button !== 0 || !trilho.current) return;
          arraste.current = { x: evento.clientX, scroll: trilho.current.scrollLeft, moveu: false, id: evento.pointerId };
        }}
        onPointerMove={(evento) => {
          const atual = arraste.current;
          const el = trilho.current;
          if (!atual || !el) return;
          const deslocamento = evento.clientX - atual.x;
          if (!atual.moveu && Math.abs(deslocamento) > 6) {
            atual.moveu = true;
            el.setPointerCapture(atual.id);
            setArrastando(true);
          }
          if (atual.moveu) el.scrollLeft = atual.scroll - deslocamento;
        }}
        onPointerUp={() => {
          if (arraste.current?.moveu) engolirClique.current = true;
          arraste.current = null;
          setArrastando(false);
        }}
        onPointerCancel={() => {
          arraste.current = null;
          setArrastando(false);
        }}
        onClickCapture={(evento) => {
          if (!engolirClique.current) return;
          engolirClique.current = false;
          evento.preventDefault();
          evento.stopPropagation();
        }}
        onDragStart={(evento) => evento.preventDefault()}
        className={`flex gap-2 overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${arrastando ? "cursor-grabbing select-none" : "cursor-grab"}`}
      >
        {children}
      </div>
      {!pontas.inicio && (
        <button type="button" tabIndex={-1} aria-hidden data-seta-trilho="anterior" onClick={() => rolar(-1)} className="absolute left-0 top-1/2 hidden h-8 w-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-borda bg-superficie text-conteudo-suave opacity-0 shadow-suave transition-opacity hover:text-conteudo group-hover:opacity-100 sm:grid">
          <IconeSeta className="h-4 w-4 rotate-180" />
        </button>
      )}
      {!pontas.fim && (
        <button type="button" tabIndex={-1} aria-hidden data-seta-trilho="proximo" onClick={() => rolar(1)} className="absolute right-0 top-1/2 hidden h-8 w-8 -translate-y-1/2 translate-x-1/2 place-items-center rounded-full border border-borda bg-superficie text-conteudo-suave opacity-0 shadow-suave transition-opacity hover:text-conteudo group-hover:opacity-100 sm:grid">
          <IconeSeta className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

/** Setas do teclado num grupo de rádios horizontal: move o foco e escolhe (o padrão de rádio). */
export function navegarComSetas(evento: KeyboardEvent<HTMLElement>, aoMover: (sentido: 1 | -1) => void) {
  if (evento.key !== "ArrowRight" && evento.key !== "ArrowLeft") return;
  evento.preventDefault();
  aoMover(evento.key === "ArrowRight" ? 1 : -1);
}

