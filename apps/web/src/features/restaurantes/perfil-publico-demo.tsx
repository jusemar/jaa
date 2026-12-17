"use client";

import Image from "next/image";
import { useState } from "react";
import { IconeConversa, IconeCopiar, IconeLoja, IconeRelogio, IconeSeta } from "@/components/ui/icones";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { imagens } from "./dados-da-demonstracao";

const endereco = "https://jaaa.com.br/@sabordacasa";
const identidade = {
  identidadeId: "demo-sabordacasa",
  nomeExibicao: "Restaurante Sabor da Casa",
  nomeUsuario: "sabordacasa",
  tipo: "empresarial",
  fotoUrl: imagens.logo,
} as const;

export function PerfilPublicoDemo() {
  const [retorno, setRetorno] = useState("");

  async function copiarLink() {
    try {
      await navigator.clipboard.writeText(endereco);
      setRetorno("Link de exemplo copiado.");
    } catch {
      setRetorno("Selecione o endereço acima para copiá-lo.");
    }
  }

  return (
    <section id="demonstracao" aria-labelledby="titulo-perfil-publico" className="grid scroll-mt-6 items-center gap-8 py-16 sm:py-24 lg:grid-cols-[0.85fr_1.15fr] lg:gap-14">
      <div>
        <h2 id="titulo-perfil-publico" className="fonte-display max-w-xl text-3xl font-extrabold tracking-tight sm:text-5xl">Seu restaurante aberto para o mundo.</h2>
        <p className="mt-4 max-w-md leading-relaxed text-conteudo-suave">Seus clientes acessam seu cardápio, conversam com você e, com os pedidos habilitados, podem fazer o pedido pelo endereço digital do seu estabelecimento.</p>
        <div className="mt-6 border-l-2 border-marca pl-4">
          <p className="font-bold">Seu próprio link para divulgar.</p>
          <p className="mt-1 max-w-sm text-sm leading-relaxed text-conteudo-suave">Copie o link no perfil da empresa e compartilhe pelo WhatsApp, nas redes sociais ou no balcão.</p>
        </div>
      </div>

      <div className="min-w-0 overflow-hidden rounded-[1.75rem] border border-borda bg-superficie shadow-cartao">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-4 py-2.5 sm:px-6">
          <span className="min-w-0 break-all text-sm font-semibold text-conteudo-suave">jaaa.com.br/@sabordacasa</span>
          <button type="button" onClick={() => void copiarLink()} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2.5 text-sm font-bold text-marca transition-colors hover:bg-realce focus-visible:outline-2 focus-visible:outline-marca">
            <IconeCopiar className="size-4" /> Copiar link de exemplo
          </button>
          <p role="status" className={retorno ? "basis-full pb-1 text-xs text-conteudo-suave" : "sr-only"}>{retorno}</p>
        </div>
        <Image src={imagens.peixe} alt="Filé de peixe do cardápio público do Sabor da Casa" width={1024} height={768} sizes="(min-width: 1024px) 52vw, 95vw" className="h-44 w-full object-cover object-[50%_48%] sm:h-56" />
        <div className="p-5 sm:p-6">
          <p className="mb-3 text-xs font-semibold text-conteudo-suave">Prévia demonstrativa do perfil público</p>
          <div className="flex min-w-0 items-center gap-4">
            <AvatarIdentidade identidade={identidade} tamanho="grande" />
            <div className="min-w-0">
              <p className="font-display text-lg font-bold wrap-break-word">{identidade.nomeExibicao}</p>
              <p className="text-sm text-conteudo-suave">@{identidade.nomeUsuario}</p>
            </div>
          </div>
          <details className="group mt-4 rounded-jaa-compacto bg-superficie-suave px-3 text-sm">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg font-semibold [&::-webkit-details-marker]:hidden">
              <IconeRelogio className="size-4 shrink-0 text-marca" />
              Horário no perfil de exemplo
              <IconeSeta className="ml-auto size-4 text-conteudo-suave transition-transform group-open:rotate-90 motion-reduce:transition-none" />
            </summary>
            <p className="pb-3 pl-6 text-conteudo-suave">Segunda a domingo, das 4h às 23h.</p>
          </details>
          <div className="mt-4 flex flex-wrap gap-2">
            <a href="#atendimento" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-marca px-4 text-sm font-bold text-marca-conteudo hover:bg-marca/90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-marca"><IconeConversa className="size-4" /> Ver como funciona o chat</a>
            <a href="#cardapio" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-borda px-4 text-sm font-bold hover:bg-realce focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-marca"><IconeLoja className="size-4" /> Ver cardápio</a>
          </div>
        </div>
      </div>
    </section>
  );
}
