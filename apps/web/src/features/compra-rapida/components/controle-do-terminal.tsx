"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ATALHO_TELA_CHEIA, SEGURAR_PARA_ABRIR_MS, ehAtalhoTelaCheia, progressoDoToque } from "../lib/terminal";

/*
 * CONTROLE DO TERMINAL — substitui o antigo botão "Tela cheia" do cabeçalho do autoatendimento.
 *
 * - Um ícone pequeno e apagado no canto; só abre se MANTIDO pressionado por 1,5 s (dedo, mouse ou
 *   Enter/Espaço segurados). Um toque comum não faz nada: o cliente não abre por acidente.
 * - O painel só tem a tela cheia e a orientação do modo quiosque. Nenhum dado da empresa, conta,
 *   endereço administrativo ou "sair do autoatendimento".
 * - Atalho Ctrl + Alt + F alterna a tela cheia direto (teclado do operador).
 * - Não promete trancar: o navegador sempre deixa sair da tela cheia (Esc, gestos do sistema).
 */
function alternarTelaCheia() {
  const pedido = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
  void pedido?.catch(() => undefined);
}

export function ControleDoTerminal() {
  const [aberto, setAberto] = useState(false);
  const [progresso, setProgresso] = useState(0);
  const inicio = useRef<number | null>(null);
  const quadro = useRef<number | null>(null);

  // Atalho de teclado (o próprio keydown é o gesto que o navegador exige para a tela cheia).
  useEffect(() => {
    const aoTeclar = (evento: KeyboardEvent) => {
      if (!ehAtalhoTelaCheia(evento)) return;
      evento.preventDefault();
      alternarTelaCheia();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, []);

  useEffect(
    () => () => {
      if (quadro.current !== null) cancelAnimationFrame(quadro.current);
    },
    [],
  );

  function comecar() {
    if (inicio.current !== null) return;
    inicio.current = performance.now();
    const passo = () => {
      if (inicio.current === null) return;
      const fracao = progressoDoToque(performance.now() - inicio.current);
      setProgresso(fracao);
      if (fracao >= 1) {
        parar();
        setAberto(true);
        return;
      }
      quadro.current = requestAnimationFrame(passo);
    };
    quadro.current = requestAnimationFrame(passo);
  }

  function parar() {
    inicio.current = null;
    if (quadro.current !== null) cancelAnimationFrame(quadro.current);
    quadro.current = null;
    setProgresso(0);
  }

  const raio = 15;
  const volta = 2 * Math.PI * raio;
  return (
    <>
      <button
        type="button"
        data-controle-terminal
        aria-label={`Controle do terminal (mantenha pressionado por ${(SEGURAR_PARA_ABRIR_MS / 1000).toLocaleString("pt-BR")} segundos)`}
        onPointerDown={comecar}
        onPointerUp={parar}
        onPointerLeave={parar}
        onPointerCancel={parar}
        onContextMenu={(evento) => evento.preventDefault()}
        onKeyDown={(evento) => {
          if (evento.key === "Enter" || evento.key === " ") {
            evento.preventDefault();
            comecar();
          }
        }}
        onKeyUp={parar}
        onBlur={parar}
        className="relative grid h-11 w-11 shrink-0 touch-none select-none place-items-center rounded-full text-conteudo-suave/45 transition-colors hover:text-conteudo-suave"
      >
        <svg aria-hidden viewBox="0 0 36 36" className="absolute inset-0 h-11 w-11 -rotate-90">
          <circle cx="18" cy="18" r={raio} fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={volta} strokeDashoffset={volta * (1 - progresso)} className={progresso > 0 ? "text-marca" : "text-transparent"} />
        </svg>
        <svg aria-hidden viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
        </svg>
      </button>
      {aberto && createPortal(<PainelDoTerminal aoFechar={() => setAberto(false)} />, document.body)}
    </>
  );
}

function PainelDoTerminal({ aoFechar }: { aoFechar: () => void }) {
  const [suportada, setSuportada] = useState(false);
  const [ativa, setAtiva] = useState(false);
  const fechar = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    void Promise.resolve().then(() => {
      setSuportada(Boolean(document.fullscreenEnabled));
      setAtiva(Boolean(document.fullscreenElement));
    });
    fechar.current?.focus();
    const aoMudar = () => setAtiva(Boolean(document.fullscreenElement));
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") aoFechar();
    };
    document.addEventListener("fullscreenchange", aoMudar);
    window.addEventListener("keydown", aoTeclar);
    return () => {
      document.removeEventListener("fullscreenchange", aoMudar);
      window.removeEventListener("keydown", aoTeclar);
    };
  }, [aoFechar]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={aoFechar}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-controle-terminal"
        data-painel-terminal
        onClick={(evento) => evento.stopPropagation()}
        className="tema-balcao flex w-full max-w-md flex-col gap-4 rounded-jaa bg-superficie p-5 text-conteudo shadow-cartao"
      >
        <h2 id="titulo-controle-terminal" className="text-lg font-bold">
          Controle do terminal
        </h2>
        {suportada ? (
          <button
            type="button"
            data-alternar-tela-cheia={ativa ? "ativa" : "inativa"}
            onClick={alternarTelaCheia}
            className="min-h-12 rounded-jaa bg-marca-forte px-4 text-base font-semibold text-marca-conteudo shadow-cartao"
          >
            {ativa ? "Sair da tela cheia" : "Entrar em tela cheia"}
          </button>
        ) : (
          <p className="rounded-jaa-compacto bg-superficie-suave p-3 text-sm text-conteudo-suave">Este navegador não permite tela cheia por aqui. Use o modo quiosque do aparelho (abaixo).</p>
        )}
        <div className="flex flex-col gap-2 text-sm leading-snug text-conteudo-suave">
          <p>
            Atalho de teclado: <kbd className="rounded border border-borda bg-superficie-suave px-1.5 py-0.5 font-mono text-xs text-conteudo">{ATALHO_TELA_CHEIA.rotulo}</kbd> entra e sai da tela cheia.
          </p>
          <p className="font-medium text-conteudo">Para o cliente não sair desta tela, use o modo quiosque do aparelho:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Android: Fixar app (Configurações → Segurança → Fixação de apps).</li>
            <li>iPad: Acesso Guiado (Ajustes → Acessibilidade → Acesso Guiado).</li>
            <li>
              Computador: abrir o Chrome ou o Edge em modo quiosque (opção <code className="font-mono text-xs text-conteudo">--kiosk</code>).
            </li>
          </ul>
          <p className="text-xs">A tela cheia do navegador sempre pode ser encerrada pelo próprio aparelho (Esc ou gestos do sistema).</p>
        </div>
        <button ref={fechar} type="button" data-fechar-terminal onClick={aoFechar} className="min-h-11 rounded-jaa border border-borda px-4 text-sm font-medium">
          Fechar
        </button>
      </div>
    </div>
  );
}
