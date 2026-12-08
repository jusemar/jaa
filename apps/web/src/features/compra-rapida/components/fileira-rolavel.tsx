"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode, type PointerEvent as EventoPonteiro, type KeyboardEvent as EventoTeclado, type MouseEvent as EventoMouse } from "react";
import { IconeSetaBaixo } from "@/components/ui/icones";
import { estadoDaRolagem, LIMIAR_DE_ARRASTO_PX, passoDaSeta, type EstadoDaRolagem } from "../lib/rolagem-horizontal";

/*
 * FILEIRA ROLÁVEL (bebidas no celular): a mesma `<ul>` de sempre, com o que faltava para se perceber que
 * há mais produtos ao lado — setas discretas nas bordas (só na direção em que ainda há conteúdo), uma
 * barrinha da posição e arrasto com o mouse. No toque, a rolagem é a nativa do navegador. Quando tudo
 * cabe (do `sm` em diante a fileira vira grade), nenhum controle aparece.
 *
 * Arrastar NUNCA adiciona produto: depois de um arrasto com o mouse, o clique que o navegador dispara ao
 * soltar é engolido. Teclado: com a fileira focada, ← e → rolam; Tab pelos botões rola até eles.
 */
const PARADO: EstadoDaRolagem = { transborda: false, podeVoltar: false, podeAvancar: false, fracaoVisivel: 1, posicao: 0 };

export function FileiraRolavel({ rotulo, className, children, ...dados }: { rotulo: string; className: string; children: ReactNode } & Record<`data-${string}`, string | boolean>) {
  const lista = useRef<HTMLUListElement>(null);
  const arrasto = useRef<{ x: number; inicio: number; arrastou: boolean; id: number } | null>(null);
  const engolirClique = useRef(false);
  const [estado, setEstado] = useState<EstadoDaRolagem>(PARADO);
  const [arrastando, setArrastando] = useState(false);

  const medir = useCallback(() => {
    const elemento = lista.current;
    if (elemento) setEstado(estadoDaRolagem(elemento.scrollLeft, elemento.clientWidth, elemento.scrollWidth));
  }, []);

  useEffect(() => {
    const elemento = lista.current;
    if (!elemento) return;
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(elemento);
    elemento.addEventListener("scroll", medir, { passive: true });
    return () => {
      observador.disconnect();
      elemento.removeEventListener("scroll", medir);
    };
  }, [medir]);

  const rolar = (sentido: 1 | -1) => {
    const elemento = lista.current;
    if (elemento) elemento.scrollBy({ left: sentido * passoDaSeta(elemento.clientWidth), behavior: "smooth" });
  };

  // Só o MOUSE arrasta por aqui; toque e caneta usam a rolagem nativa (com inércia e snap).
  const aoPressionar = (evento: EventoPonteiro<HTMLUListElement>) => {
    if (evento.pointerType !== "mouse" || evento.button !== 0 || !estado.transborda || !lista.current) return;
    arrasto.current = { x: evento.clientX, inicio: lista.current.scrollLeft, arrastou: false, id: evento.pointerId };
  };
  const aoMover = (evento: EventoPonteiro<HTMLUListElement>) => {
    const atual = arrasto.current;
    const elemento = lista.current;
    if (!atual || !elemento) return;
    const deslocamento = evento.clientX - atual.x;
    if (!atual.arrastou) {
      if (Math.abs(deslocamento) < LIMIAR_DE_ARRASTO_PX) return;
      // Virou arrasto: captura o ponteiro só agora (um clique parado continua indo ao botão do produto).
      atual.arrastou = true;
      elemento.setPointerCapture(atual.id);
      setArrastando(true);
    }
    elemento.scrollLeft = atual.inicio - deslocamento;
  };
  const aoSoltar = () => {
    const atual = arrasto.current;
    arrasto.current = null;
    if (!atual?.arrastou) return;
    engolirClique.current = true;
    setArrastando(false);
    if (lista.current?.hasPointerCapture(atual.id)) lista.current.releasePointerCapture(atual.id);
    // O clique do soltar chega logo depois; se não chegar (soltou fora), a trava cai sozinha.
    window.setTimeout(() => {
      engolirClique.current = false;
    }, 0);
  };
  const aoClicar = (evento: EventoMouse<HTMLUListElement>) => {
    if (!engolirClique.current) return;
    engolirClique.current = false;
    evento.preventDefault();
    evento.stopPropagation();
  };
  const aoTeclar = (evento: EventoTeclado<HTMLUListElement>) => {
    if (evento.target !== evento.currentTarget) return;
    if (evento.key === "ArrowRight") {
      evento.preventDefault();
      rolar(1);
    } else if (evento.key === "ArrowLeft") {
      evento.preventDefault();
      rolar(-1);
    }
  };

  return (
    <div data-fileira-rolavel className="relative">
      <ul
        ref={lista}
        {...dados}
        // Focável só quando rola (região com rótulo): ← e → rolam sem precisar de mouse.
        tabIndex={estado.transborda ? 0 : undefined}
        role={estado.transborda ? "region" : undefined}
        aria-label={estado.transborda ? `${rotulo}: role para o lado para ver mais` : undefined}
        onPointerDown={aoPressionar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerCancel={aoSoltar}
        onClickCapture={aoClicar}
        onKeyDown={aoTeclar}
        onDragStart={(evento) => evento.preventDefault()}
        className={`${className} ${arrastando ? "cursor-grabbing select-none [scroll-snap-type:none]" : estado.transborda ? "select-none cr-md:cursor-grab" : ""}`}
      >
        {children}
      </ul>
      {/* Esmaecido na borda onde ainda há produtos: sinal de "tem mais" mesmo antes de ver a seta. */}
      {estado.podeVoltar && <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-[5] w-8 bg-gradient-to-r from-fundo to-transparent" />}
      {estado.podeAvancar && <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-[5] w-8 bg-gradient-to-l from-fundo to-transparent" />}
      {estado.podeVoltar && <SetaDaFileira sentido={-1} rotulo={rotulo} aoTocar={() => rolar(-1)} />}
      {estado.podeAvancar && <SetaDaFileira sentido={1} rotulo={rotulo} aoTocar={() => rolar(1)} />}
      {estado.transborda && (
        // Posição na fileira: discreta, só visual (as setas e o leitor de tela já dizem que há mais).
        <div aria-hidden data-indicador-fileira className="mx-auto mt-1.5 h-1 w-16 overflow-hidden rounded-full bg-borda">
          <div className="h-full rounded-full bg-marca/70" style={{ width: `${estado.fracaoVisivel * 100}%`, marginLeft: `${estado.posicao * (1 - estado.fracaoVisivel) * 100}%` }} />
        </div>
      )}
    </div>
  );
}

// Fora da navegação por Tab (o teclado já rola pela fileira focada): é atalho para o mouse e o toque.
function SetaDaFileira({ sentido, rotulo, aoTocar }: { sentido: 1 | -1; rotulo: string; aoTocar: () => void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      data-seta-fileira={sentido === 1 ? "seguinte" : "anterior"}
      aria-label={sentido === 1 ? `Ver mais em ${rotulo}` : `Voltar em ${rotulo}`}
      onClick={aoTocar}
      className={`absolute top-[38%] z-10 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-borda bg-superficie/90 text-conteudo shadow-cartao backdrop-blur hover:bg-superficie ${
        sentido === 1 ? "right-1" : "left-1"
      }`}
    >
      <IconeSetaBaixo className={`h-4 w-4 ${sentido === 1 ? "-rotate-90" : "rotate-90"}`} />
    </button>
  );
}
