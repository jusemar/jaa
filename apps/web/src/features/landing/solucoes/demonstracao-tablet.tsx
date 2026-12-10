"use client";

import Image from "next/image";
import { useState } from "react";
import { IconeCheck, IconeLoja, IconeQrCode } from "@/components/ui/icones";
import { rotulo, tituloSecao } from "./aparencia";
import { CenarioTablet } from "./cenario-tablet";
import { roteiroTablet } from "./roteiro-tablet";
import { useVisitaTablet } from "./use-visita-tablet";

const preco = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const botao =
  "min-h-10 cursor-pointer rounded-full border border-current/25 px-3 text-sm font-bold enabled:hover:bg-white/20 disabled:cursor-default disabled:opacity-40";
const acao =
  "min-h-10 cursor-pointer rounded-full bg-[#247254] px-4 py-2 text-sm font-bold text-white hover:bg-[#19563e] disabled:opacity-40";

export function DemonstracaoTablet() {
  const { cena, etapa, fim, pausa, ir, pausar } = useVisitaTablet();
  const [quantidade, atualizarQuantidade] = useState(1);
  const momento = roteiroTablet[etapa];
  const total = preco.format(quantidade * 10);
  const semPedido = etapa === 2 && quantidade === 0;

  function alterar(delta: number) {
    pausar(true);
    atualizarQuantidade((valor) => Math.min(9, Math.max(0, valor + delta)));
  }

  function voltarAoInicio() {
    atualizarQuantidade(1);
    ir(0, true);
  }

  return (
    <section
      id="autoatendimento"
      aria-labelledby="titulo-tablet"
      className="mt-8 scroll-mt-4"
    >
      <div className="mb-4 grid items-end gap-2 md:grid-cols-[1.15fr_1fr] md:gap-6">
        <div>
          <p className={rotulo}>Autoatendimento</p>
          <h2 id="titulo-tablet" className={tituloSecao + " mt-2"}>
            Um tablet. Sua própria central de autoatendimento.
          </h2>
        </div>
        <p className="max-w-lg leading-relaxed">
          O cliente monta o pedido na tela da loja, paga pelo celular e retira
          no balcão. Um tablet comum em um suporte já serve para começar.
        </p>
      </div>
      <div className="overflow-hidden rounded-3xl border border-borda bg-superficie shadow-sm">
        <div className="grid items-stretch lg:grid-cols-[1.6fr_1fr]">
          <div className="flex flex-col justify-center bg-[#e8f1e8]">
            <div className="flex flex-wrap justify-between gap-2 bg-[#edf6f0] px-5 py-3 text-xs font-bold text-[#275c50]">
              <span className="uppercase tracking-widest">
                Marmitaria da Rua
              </span>
              <span>Tablet da loja</span>
            </div>
            <CenarioTablet etapa={etapa} relogio={cena} />
            <div className="bg-[#204f45] px-4 py-3 text-sm font-bold text-white">
              {etapa === 5
                ? "Na loja · Painel de pedidos"
                : etapa === 6
                  ? "Na janela · Retirada pelo número"
                  : etapa === 4
                    ? "No celular · Aplicativo do banco"
                    : "No atendimento · Tablet da loja"}
            </div>
          </div>
          <div className="flex min-w-0 flex-col justify-center gap-3 p-5 sm:px-7">
            <h3
              className="font-display text-2xl leading-tight font-bold tracking-tight"
              aria-live={pausa ? "polite" : "off"}
            >
              {momento.titulo}
            </h3>
            <p className="text-sm leading-relaxed">{momento.texto}</p>
            {etapa <= 2 && (
              <div className="rounded-2xl border-[5px] border-[#344b43] bg-white p-3 shadow-sm">
                <p className="flex items-center gap-2 border-b border-borda pb-2 text-sm font-bold">
                  <IconeLoja
                    aria-hidden="true"
                    className="size-5 shrink-0 text-[#247254]"
                  />
                  Marmitaria da Rua
                </p>
                <div className="flex items-center gap-2 py-3">
                  <Image
                    src="/landing/marmitaria-da-rua-marmita-da-casa.webp"
                    alt=""
                    width={48}
                    height={48}
                    className="rounded-lg"
                  />
                  <div className="flex-1 text-sm">
                    <b className="block">Marmita da casa</b>R$ 10,00
                  </div>
                  {etapa === 2 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="Remover marmita no tablet"
                        onClick={() => alterar(-1)}
                        disabled={quantidade === 0}
                        className="size-9 rounded-full bg-superficie-suave text-lg enabled:cursor-pointer disabled:opacity-40"
                      >
                        −
                      </button>
                      <output className="min-w-3 text-center tabular-nums">
                        {quantidade}
                      </output>
                      <button
                        type="button"
                        aria-label="Adicionar marmita no tablet"
                        onClick={() => alterar(1)}
                        disabled={quantidade === 9}
                        className="size-9 rounded-full bg-superficie-suave text-lg enabled:cursor-pointer disabled:opacity-40"
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
                {etapa === 2 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-borda pt-2">
                    <b className="text-sm">Total {total}</b>
                    <button
                      type="button"
                      disabled={semPedido}
                      className={acao}
                      onClick={() => ir(3)}
                    >
                      Pagar
                    </button>
                  </div>
                )}
                {etapa < 2 && (
                  <button type="button" className={acao} onClick={() => ir(2)}>
                    Ver cardápio
                  </button>
                )}
              </div>
            )}
            {etapa === 3 && (
              <div className="grid gap-3 rounded-2xl border-[5px] border-[#344b43] bg-white p-3 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
                  <b className="flex items-center gap-2">
                    <IconeQrCode aria-hidden="true" className="size-4" />
                    Pix do pedido #0048
                  </b>
                  <b>{total}</b>
                </div>
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-superficie-suave p-2">
                  <Image
                    src="/landing/qr-pix-exemplo.svg"
                    alt="Exemplo de QR Code de pagamento, sem cobrança"
                    width={78}
                    height={78}
                    unoptimized
                  />
                  <div className="min-w-24 flex-1 text-xs leading-relaxed">
                    <b className="block text-sm">Leia com o celular</b>Código de
                    demonstração, sem cobrança.
                  </div>
                </div>
                <button
                  type="button"
                  className={acao + " justify-self-start"}
                  onClick={() => ir(4)}
                >
                  Ver pagamento no celular
                </button>
              </div>
            )}
            {etapa === 4 && (
              <div className="w-full max-w-xs rounded-[24px] border-[5px] border-[#344b43] bg-white px-4 pt-2 pb-4 shadow-sm">
                <div
                  aria-hidden="true"
                  className="mx-auto mb-3 h-1 w-9 rounded-full bg-[#344b43]"
                />
                <p className="text-xs font-bold text-conteudo-suave">
                  Aplicativo do banco
                </p>
                <p className="mt-2 font-bold">Pagamento via Pix</p>
                <p className="text-sm">Marmitaria da Rua</p>
                <p className="mt-1 text-xl font-extrabold tabular-nums">
                  {total}
                </p>
                <button
                  type="button"
                  className={acao + " mt-3"}
                  onClick={() => ir(5)}
                >
                  Ver pedido no painel
                </button>
              </div>
            )}
            {etapa === 5 && (
              <div className="rounded-xl border-[5px] border-[#344b43] bg-white shadow-sm">
                <p className="bg-[#224e41] px-3 py-2 text-sm font-bold text-white">
                  Pedidos de retirada
                </p>
                <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <b>#0048</b>
                  <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-bold text-amber-950">
                    Aguardando pagamento
                  </span>
                </div>
                <button
                  type="button"
                  className={acao + " m-3 mt-1"}
                  onClick={() => ir(6)}
                >
                  Confirmar o Pix conferido
                </button>
              </div>
            )}
            {etapa >= 6 && (
              <div className="grid gap-2 rounded-xl border border-borda bg-superficie-suave p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <b>Pedido #0048</b>
                  <span className="flex items-center gap-1 font-bold text-[#225a41]">
                    <IconeCheck aria-hidden="true" className="size-4" />
                    {fim ? "Pedido concluído" : "Pago · Aguardando retirada"}
                  </span>
                </div>
                <div className="rounded-lg border border-borda bg-white p-3 text-sm">
                  {fim ? (
                    <>
                      <b className="block">Marmitaria da Rua</b>
                      <span>Cardápio disponível para o próximo cliente.</span>
                    </>
                  ) : (
                    <>
                      <b className="block">Pagamento confirmado!</b>
                      <p>Informe o número do pedido no balcão para retirar.</p>
                      <button
                        type="button"
                        className={acao + " mt-2"}
                        onClick={() => ir(7)}
                      >
                        Novo atendimento
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 bg-(--ink) px-4 py-2.5 text-white">
          <span className="text-xs font-bold">
            Autoatendimento · {etapa + 1}/{roteiroTablet.length}
          </span>
          <div className="flex gap-1">
            <button
              type="button"
              className={botao}
              disabled={!etapa}
              aria-label="Etapa anterior do tablet"
              onClick={() => ir(etapa - 1)}
            >
              ←
            </button>
            <button
              type="button"
              className={botao}
              disabled={semPedido}
              onClick={() => (fim ? voltarAoInicio() : pausar(!pausa))}
            >
              {fim ? "Rever" : pausa ? "Reproduzir" : "Pausar"}
            </button>
            <button
              type="button"
              className={botao}
              disabled={fim || semPedido}
              aria-label="Próxima etapa do tablet"
              onClick={() => ir(etapa + 1)}
            >
              →
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
