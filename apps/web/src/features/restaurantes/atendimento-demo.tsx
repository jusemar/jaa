"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { Mensagem } from "@jaa/contratos";
import { IconeConversa, IconeLoja, IconePausar, IconeTocar } from "@/components/ui/icones";
import { Cardapio } from "@/features/catalogo/components/catalogo-apresentacao";
import { montarSecoes } from "@/features/catalogo/lib/cardapio";
import { BalaoMensagem } from "@/features/conversas/components/balao-mensagem";
import { imagens, pratoPersonalizavel } from "./dados-da-demonstracao";

function mensagemDemo(conteudo: string, indice: number): Mensagem {
  return {
    id: `mensagem-atendimento-${indice}`,
    conversaId: "demonstracao-atendimento",
    remetenteIdentidadeId: indice === 1 ? "restaurante" : "cliente",
    tipo: "texto",
    conteudo,
    criadoEm: `2026-12-11T10:0${indice}:00-03:00`,
    estado: "lida",
    mensagemRespondida: null,
    editadaEm: null,
    excluidaEm: null,
    pedido: null,
    agendamento: null,
    anexo: null,
  };
}

const falas = [
  mensagemDemo("Bom dia! Qual é o cardápio de hoje?", 0),
  mensagemDemo("Bom dia! Você pode abrir o cardápio e montar sua marmita aqui mesmo.", 1),
  mensagemDemo("Pronto! Já fiz meu pedido.", 2),
];

const empresa = {
  identidadeId: "demo-sabordacasa",
  nome: "Restaurante Sabor da Casa",
  nomeUsuario: "sabordacasa",
  slug: "sabordacasa",
};
const secoes = montarSecoes([], [pratoPersonalizavel]);

export function AtendimentoDemo({
  pedidoSimulado,
  aoAbrirMontagem,
}: {
  pedidoSimulado: boolean;
  aoAbrirMontagem: () => void;
}) {
  const conversaRef = useRef<HTMLDivElement>(null);
  const [visivel, setVisivel] = useState(false);
  const [resposta, setResposta] = useState(false);
  const [pausado, setPausado] = useState(false);
  const [cardapioAberto, setCardapioAberto] = useState(false);
  const [mostrarConfirmacao, setMostrarConfirmacao] = useState(true);

  useEffect(() => {
    const conversa = conversaRef.current;
    if (!conversa || !("IntersectionObserver" in window)) return;

    const observador = new IntersectionObserver(([entrada]) => setVisivel(entrada.isIntersecting), { threshold: 0.25 });
    observador.observe(conversa);
    return () => observador.disconnect();
  }, []);

  useEffect(() => {
    if (!visivel || pausado || resposta || cardapioAberto) return;
    const movimento = window.matchMedia("(prefers-reduced-motion: reduce)");
    let temporizador: number | undefined;

    function planejarResposta() {
      window.clearTimeout(temporizador);
      if (!movimento.matches && !document.hidden) temporizador = window.setTimeout(() => setResposta(true), 2400);
    }

    planejarResposta();
    movimento.addEventListener("change", planejarResposta);
    document.addEventListener("visibilitychange", planejarResposta);
    return () => {
      window.clearTimeout(temporizador);
      movimento.removeEventListener("change", planejarResposta);
      document.removeEventListener("visibilitychange", planejarResposta);
    };
  }, [cardapioAberto, pausado, resposta, visivel]);

  function reiniciar() {
    setResposta(false);
    setPausado(false);
    setMostrarConfirmacao(false);
    setCardapioAberto(false);
  }

  function seguirParaMontagem() {
    setResposta(true);
    setCardapioAberto(false);
    setMostrarConfirmacao(true);
    aoAbrirMontagem();
  }

  const frasesVisiveis = resposta ? falas.slice(0, 2) : falas.slice(0, 1);
  const mensagens = pedidoSimulado && mostrarConfirmacao && resposta ? [...frasesVisiveis, falas[2]] : frasesVisiveis;

  return (
    <section id="atendimento" aria-labelledby="titulo-atendimento" className="grid scroll-mt-6 items-center gap-8 border-t border-borda py-16 sm:py-24 lg:grid-cols-[1.13fr_0.87fr] lg:gap-14">
      <div className="lg:col-start-2 lg:row-start-1">
        <h2 id="titulo-atendimento" tabIndex={-1} className="fonte-display text-3xl font-extrabold tracking-tight sm:text-5xl">Se você sabe usar o WhatsApp, já está familiarizado com o atendimento do Jaaa.</h2>
        <p className="mt-4 max-w-lg leading-relaxed text-conteudo-suave">Atendimento, cardápio e pedidos conectados em uma única experiência.</p>
        <p className="mt-3 max-w-lg text-sm leading-relaxed text-conteudo-suave">Pelo cabeçalho da conversa, o cliente vai ao cardápio e volta para acompanhar o pedido.</p>
      </div>

      <div ref={conversaRef} className="min-w-0 overflow-hidden rounded-[1.75rem] border border-borda bg-superficie shadow-cartao lg:col-start-1 lg:row-start-1">
        <header className="flex min-h-16 items-center gap-3 border-b border-borda px-4 py-3 sm:px-5">
          <Image src={imagens.logo} alt="" width={42} height={42} className="rounded-full" />
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold sm:text-base">Sabor da Casa</h3>
            <p className="text-xs text-conteudo-suave">Conversa demonstrativa</p>
          </div>
          <button
            type="button"
            aria-expanded={cardapioAberto}
            aria-controls="painel-atendimento"
            onClick={() => setCardapioAberto((aberto) => !aberto)}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-borda px-2.5 text-xs font-bold text-marca transition-colors hover:bg-realce focus-visible:outline-2 focus-visible:outline-marca sm:px-3 sm:text-sm"
          >
            {cardapioAberto ? <IconeConversa className="size-4" /> : <IconeLoja className="size-4" />}
            {cardapioAberto ? "Voltar à conversa" : "Ver cardápio"}
          </button>
        </header>
        <div id="painel-atendimento" className="min-h-52 bg-conversa-fundo p-4 sm:min-h-56 sm:p-5">
          {cardapioAberto ? (
            <div className="motion-safe:animate-demo-abrir">
              <p className="mb-3 text-sm font-bold">Cardápio de exemplo</p>
              <Cardapio empresa={empresa} secoes={secoes} secaoEscolhidaId={null} aoEscolherSecao={() => {}} aoVer={seguirParaMontagem} />
            </div>
          ) : (
            <div role="log" aria-label="Mensagens de exemplo" className="grid gap-2">
              {mensagens.map((mensagem) => (
                <div key={mensagem.id} className="motion-safe:animate-demo-abrir">
                  <BalaoMensagem mensagem={mensagem} identidadeAtualId="cliente" nomeRemetente={mensagem.remetenteIdentidadeId === "cliente" ? "Cliente" : "Sabor da Casa"} />
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 border-t border-borda px-3 py-2 sm:px-4" aria-label="Controles da conversa de exemplo">
          {!resposta && !cardapioAberto && (
            <>
              <button type="button" onClick={() => setResposta(true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-sm font-bold text-marca hover:bg-realce focus-visible:outline-2 focus-visible:outline-marca">
                <IconeTocar className="size-4" /> Mostrar resposta
              </button>
              <button type="button" onClick={() => setPausado((atual) => !atual)} className="inline-flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-sm font-bold hover:bg-realce focus-visible:outline-2 focus-visible:outline-marca motion-reduce:hidden">
                {pausado ? <IconeTocar className="size-4" /> : <IconePausar className="size-4" />}
                {pausado ? "Continuar" : "Pausar"}
              </button>
            </>
          )}
          <button type="button" onClick={reiniciar} className="inline-flex min-h-11 items-center rounded-xl px-2.5 text-sm font-bold text-conteudo-suave hover:bg-realce focus-visible:outline-2 focus-visible:outline-marca">Reiniciar conversa</button>
        </div>
      </div>
    </section>
  );
}
