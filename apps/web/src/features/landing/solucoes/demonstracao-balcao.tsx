"use client";

import Image from "next/image";
import { useState } from "react";
import { CenarioMarmitaria } from "./cenario-marmitaria";
import { rotulo } from "./aparencia";

import { roteiro, situacaoDoPedido } from "./roteiro-balcao";
import { useVisitaBalcao } from "./use-visita-balcao";
import { IconeQrCode, IconeLoja, IconeSino } from "@/components/ui/icones";

const produtos = [
  ["Marmita da casa", "marmita-da-casa", 10],
  ["Refrigerante", "refrigerante", 5],
] as const;
const moeda = (valor: number) =>
  valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const controle =
  "min-h-10 rounded-full border border-current/25 px-3 text-sm font-bold enabled:cursor-pointer enabled:hover:bg-white/15 disabled:opacity-40";

export function DemonstracaoBalcao({
  abrirCardapio,
}: {
  abrirCardapio: boolean;
}) {
  const { etapa, pausa, pausar, ir, fim, palco, relogio } =
    useVisitaBalcao(abrirCardapio);
  const cena = roteiro[etapa];
  const [quantidades, ajustar] = useState([1, 0]);
  const total = quantidades.reduce((s, v, i) => s + v * produtos[i][2], 0);
  const painel = Boolean(cena.confirmar) || cena.id === "liberado" || fim;
  const retirada = cena.retirar;
  function avancar() {
    ir(etapa + 1);
  }
  return (
    <section
      id="demonstracao"
      ref={palco}
      aria-label="História animada da marmitaria"
      className="scroll-mt-3 overflow-hidden rounded-3xl border border-[#cbd3bc] bg-white shadow-sm"
    >
      <div className="grid items-stretch lg:grid-cols-[1.6fr_1fr]">
        <div className="flex flex-col justify-center bg-[#e8f1e8]">
          <div className="flex items-center justify-between gap-2 bg-[#edf6f0] px-5 py-3 text-xs font-bold text-[#275c50]">
            <span className="uppercase tracking-widest">Marmitaria da Rua</span>
            <span>Retirada no balcão</span>
          </div>
          <CenarioMarmitaria
            cena={cena.id}
            retirada={retirada}
            relogio={relogio}
          />
          <div className="flex items-center gap-2 bg-[#204f45] px-4 py-3 text-sm font-bold text-white">
            {painel
              ? "Na loja · Painel de pedidos"
              : retirada
                ? "Na janela · Entrega pelo número"
                : cena.id === "acesso"
                  ? "No atendimento · QR Code ou Jaaa Web"
                  : "No celular · Compra Rápida"}
          </div>
        </div>
        <div className="flex flex-col justify-center gap-3 p-5 sm:px-7">
          <span className={rotulo}>
            {painel
              ? "Monitor da atendente"
              : retirada
                ? "Chamada para retirada"
                : "Celular do cliente"}
          </span>
          <h2
            aria-live={pausa ? "polite" : "off"}
            className="font-display text-2xl leading-tight font-bold tracking-tight"
          >
            {cena.titulo}
          </h2>
          <p className="text-sm leading-relaxed">{cena.descricao}</p>
          {cena.id === "acesso" && (
            <div className="grid gap-2">
              {(
                [
                  [IconeQrCode, "Pelo QR do balcão", "Ler o código"],
                  [IconeLoja, "Pelo Jaaa no navegador", "Abrir a loja"],
                ] as const
              ).map(([Icone, nome, acao]) => (
                <button
                  onClick={avancar}
                  key={nome}
                  className="flex cursor-pointer items-center gap-3 rounded-xl border border-[#ccded1] bg-[#f5faf6] p-3 text-left hover:border-[#428065]"
                >
                  <Icone aria-hidden="true" className="size-7 text-[#29654e]" />
                  <span className="flex-1">
                    <b className="block text-sm">{nome}</b>
                    <span className="text-xs">{acao}</span>
                  </span>
                  <span aria-hidden="true">→</span>
                </button>
              ))}
            </div>
          )}
          {cena.id === "cardapio" && (
            <div className="rounded-[24px] border-4 border-[#364e46] bg-superficie px-3 pt-2 pb-3 text-conteudo shadow-md motion-safe:animate-demo-abrir">
              <div
                aria-hidden="true"
                className="mx-auto mb-2 h-1 w-9 rounded-full bg-[#364e46]"
              />
              <b>Cardápio da marmitaria</b>
              {produtos.map(([nome, arquivo, preco], i) => (
                <div
                  key={arquivo}
                  className="flex items-center gap-2 border-b border-borda py-2"
                >
                  <Image
                    alt=""
                    src={"/landing/marmitaria-da-rua-" + arquivo + ".webp"}
                    width={42}
                    height={42}
                    className="rounded-lg"
                  />
                  <span className="flex-1 text-sm">
                    <b>{nome}</b>
                    <br />
                    {moeda(preco)}
                  </span>
                  {[-1, 0, 1].map((delta) =>
                    delta === 0 ? (
                      <output key={0}>{quantidades[i]}</output>
                    ) : (
                      <button
                        key={delta}
                        className="size-8 rounded-full bg-superficie-suave disabled:opacity-35"
                        disabled={delta < 0 && !quantidades[i]}
                        aria-label={
                          (delta > 0 ? "Adicionar " : "Remover ") + nome
                        }
                        onClick={() => {
                          pausar(true);
                          ajustar((q) =>
                            q.map((v, k) => (k === i ? v + delta : v)),
                          );
                        }}
                      >
                        {delta > 0 ? "+" : "−"}
                      </button>
                    ),
                  )}
                </div>
              ))}
              <div className="mt-3 flex items-center justify-between">
                <strong>Total {moeda(total)}</strong>
                <button
                  disabled={!total}
                  onClick={() => {
                    ir(2);
                  }}
                  className="rounded-full bg-marca px-5 py-2 font-bold text-white disabled:opacity-40"
                >
                  Pagar
                </button>
              </div>
            </div>
          )}
          {cena.id === "pix" && (
            <div className="rounded-2xl bg-[#edf5ed] p-4">
              <div className="flex justify-between gap-2 border-b border-[#c9dcca] pb-3">
                <b>Pix Copia e Cola</b>
                <span className="font-mono">#045</span>
              </div>
              <p className="mt-3 text-sm">Marmitaria da Rua</p>
              <strong className="text-3xl">{moeda(total)}</strong>
              <p className="mt-2 text-sm">
                Depois de pagar no banco, acompanhe a confirmação da loja.
              </p>
              <button onClick={avancar} className={controle + " mt-3 bg-white"}>
                Acompanhar pedido →
              </button>
            </div>
          )}
          {painel && (
            <div className="relative mb-3 rounded-xl border-[5px] border-[#344b43] bg-white shadow-md after:absolute after:top-full after:left-1/2 after:h-3 after:w-12 after:-translate-x-1/2 after:border-b-4 after:border-[#344b43] after:bg-[#719081]">
              <div className="bg-[#224e41] px-4 py-2 text-sm font-bold text-white">
                Pedidos de retirada
              </div>
              <ul className="divide-y divide-[#dce7df] px-3">
                {(["045", "046", "047"] as const).map((numero) => {
                  const situacao = situacaoDoPedido(numero, cena.inicio);
                  return (
                    <li
                      key={numero}
                      className={`flex items-center justify-between gap-2 py-2.5 text-sm ${cena.confirmar === numero ? "font-bold" : ""}`}
                    >
                      <strong className="font-mono">#{numero}</strong>
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-bold ${situacao === "Aguardando confirmação" ? "bg-amber-100 text-amber-950" : "bg-emerald-100 text-emerald-950"}`}
                      >
                        {situacao}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {cena.confirmar && (
                <button
                  className="m-3 mt-1 rounded-full bg-[#205c46] px-4 py-2 font-bold text-white"
                  onClick={avancar}
                >
                  Confirmar Pix do #{cena.confirmar} ·{" "}
                  {moeda(cena.confirmar === "045" ? total : 10)}
                </button>
              )}
            </div>
          )}
          {retirada && (
            <div className="rounded-2xl bg-[#e9f2db] p-4">
              <p className="flex items-center gap-2 text-sm font-bold">
                <IconeSino className="size-5" aria-hidden="true" />
                Número para retirada
              </p>
              <strong className="font-mono text-5xl">#{retirada}</strong>
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 bg-(--ink) px-4 py-2.5 text-white">
        <span className="text-xs font-bold">
          Como funciona · {etapa + 1}/{roteiro.length}
        </span>
        <div className="flex gap-1">
          <button
            className={controle}
            disabled={!etapa}
            aria-label="Etapa anterior"
            onClick={() => {
              ir(etapa - 1);
            }}
          >
            ←
          </button>
          <button
            className={controle}
            disabled={cena.id === "cardapio" && !total}
            onClick={() => {
              if (fim) {
                ajustar([1, 0]);
                ir(0, true);
              } else if (cena.id !== "cardapio" || total) pausar(!pausa);
            }}
          >
            {fim ? "Rever" : pausa ? "Reproduzir" : "Pausar"}
          </button>
          <button
            className={controle}
            aria-label="Próxima etapa"
            disabled={fim || (cena.id === "cardapio" && !total)}
            onClick={avancar}
          >
            →
          </button>
        </div>
      </div>
    </section>
  );
}
