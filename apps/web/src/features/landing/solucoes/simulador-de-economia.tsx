"use client";

import { useState } from "react";
import { rotulo, tituloSecao } from "./aparencia";

const moeda = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const inteiro = new Intl.NumberFormat("pt-BR");

const campos = [
  {
    chave: "pedidos",
    nome: "Pedidos por mês",
    min: 100,
    max: 5000,
    passo: 50,
    formatar: (n: number) => inteiro.format(n),
  },
  {
    chave: "ticket",
    nome: "Ticket médio",
    min: 5,
    max: 150,
    passo: 1,
    formatar: (n: number) => moeda.format(n),
  },
  {
    chave: "comissao",
    nome: "Comissão da plataforma atual",
    min: 0,
    max: 25,
    passo: 0.5,
    formatar: (n: number) => `${inteiro.format(n)}%`,
  },
  {
    chave: "mensalidade",
    nome: "Mensalidade da plataforma atual",
    min: 0,
    max: 500,
    passo: 1,
    formatar: (n: number) => moeda.format(n),
  },
] as const;

export function SimuladorDeEconomia() {
  const [valores, ajustar] = useState({
    pedidos: 600,
    ticket: 32,
    comissao: 12,
    mensalidade: 99,
  });
  const { pedidos, ticket, comissao, mensalidade } = valores;
  const custoAtual =
    (Math.round(pedidos * ticket * comissao) + mensalidade * 100) / 100;
  const custoJaaa = 0;
  const economiaMensal = custoAtual - custoJaaa;
  const economiaAnual = economiaMensal * 12;

  return (
    <section
      id="economia"
      className="my-7 scroll-mt-4 rounded-3xl border border-borda bg-superficie p-5 sm:p-8"
      aria-labelledby="titulo-economia"
    >
      <p className={rotulo}>Simulador de economia</p>
      <h2 className={tituloSecao + " mt-2"} id="titulo-economia">
        Quanto você pode economizar?
      </h2>
      <p className="mt-3 max-w-2xl leading-relaxed">
        Ajuste o volume de pedidos e as taxas da sua plataforma para comparar
        com a Compra Rápida do Jaaa.
      </p>
      <div className="mt-6 grid items-stretch gap-5 lg:grid-cols-[1.15fr_1fr]">
        <fieldset className="grid min-w-0 gap-x-6 gap-y-4 rounded-2xl border border-borda bg-superficie-suave p-4 sm:grid-cols-2 sm:p-5">
          <legend className="sr-only">Dados da sua operação</legend>
          {campos.map(({ chave, nome, min, max, passo, formatar }) => (
            <div
              className="flex min-w-0 flex-col justify-between gap-1"
              key={chave}
            >
              <label
                className="text-sm font-bold"
                htmlFor={`economia-${chave}`}
              >
                {nome}
              </label>
              <p
                aria-hidden="true"
                className="text-xl font-extrabold tabular-nums text-(--ink)"
              >
                {formatar(valores[chave])}
              </p>
              <input
                className="h-7 w-full cursor-pointer accent-[#247254]"
                id={`economia-${chave}`}
                type="range"
                min={min}
                max={max}
                step={passo}
                value={valores[chave]}
                aria-valuetext={formatar(valores[chave])}
                onChange={(evento) => {
                  const valor = evento.currentTarget.valueAsNumber;
                  ajustar((anterior) => ({ ...anterior, [chave]: valor }));
                }}
              />
              <div
                className="flex justify-between gap-2 text-xs text-conteudo-suave"
                aria-hidden="true"
              >
                <span>{formatar(min)}</span>
                <span>{formatar(max)}</span>
              </div>
            </div>
          ))}
        </fieldset>
        <div
          className="grid gap-4 rounded-2xl bg-(--ink) p-5 text-white"
          aria-live="polite"
          aria-atomic="true"
        >
          <dl className="grid gap-2 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <dt>Plataforma atual por mês</dt>
              <dd className="font-bold tabular-nums">
                {moeda.format(custoAtual)}
              </dd>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <dt>Compra Rápida do Jaaa por mês</dt>
              <dd className="font-bold tabular-nums">
                {moeda.format(custoJaaa)}
              </dd>
            </div>
          </dl>
          <dl className="grid gap-3 border-t border-white/30 pt-4 min-[420px]:grid-cols-2">
            <div>
              <dt className="text-sm font-semibold">
                Economia mensal estimada
              </dt>
              <dd className="mt-1 text-[clamp(1.25rem,2.1vw,1.85rem)] font-extrabold tracking-tight text-(--lime) tabular-nums">
                {moeda.format(economiaMensal)}
              </dd>
            </div>
            <div>
              <dt className="text-sm font-semibold">Economia anual estimada</dt>
              <dd className="mt-1 text-[clamp(1.25rem,2.1vw,1.85rem)] font-extrabold tracking-tight text-(--lime) tabular-nums">
                {moeda.format(economiaAnual)}
              </dd>
            </div>
          </dl>
        </div>
      </div>
      <p className="mt-4 text-sm leading-relaxed text-conteudo-suave">
        O custo mensal soma a mensalidade e a comissão sobre o valor dos
        pedidos. A estimativa anual mantém os mesmos valores por 12 meses.
        Tarifas bancárias e de serviços externos ficam fora da conta.
      </p>
    </section>
  );
}
