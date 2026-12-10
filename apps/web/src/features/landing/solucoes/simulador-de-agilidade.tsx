"use client";

import { useState } from "react";
import { rotulo, tituloSecao } from "./aparencia";
import { estimarAtendimento } from "./estimar-atendimento";

const campos = [
  {
    chave: "clientes",
    nome: "Clientes no horário de pico",
    min: 1,
    max: 100,
    passo: 1,
    unidade: "clientes",
  },
  {
    chave: "compra",
    nome: "Tempo para registrar e cobrar",
    min: 10,
    max: 180,
    passo: 5,
    unidade: "s",
  },
  {
    chave: "entrega",
    nome: "Tempo para entregar um pedido",
    min: 5,
    max: 90,
    passo: 5,
    unidade: "s",
  },
  {
    chave: "conferencia",
    nome: "Tempo de conferência por Pix",
    min: 0,
    max: 120,
    passo: 5,
    unidade: "s",
  },
  {
    chave: "simultaneos",
    nome: "Clientes comprando em paralelo",
    min: 1,
    max: 20,
    passo: 1,
    unidade: "clientes",
  },
] as const;

function tempo(segundos: number) {
  const minutos = Math.floor(segundos / 60);
  const sobra = segundos % 60;
  return minutos ? `${minutos} min${sobra ? ` ${sobra} s` : ""}` : `${sobra} s`;
}

const unidadeDe = (unidade: "s" | "clientes", valor: number) =>
  unidade === "clientes" && valor === 1 ? "cliente" : unidade;

const percentual = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

export function SimuladorDeAgilidade() {
  const [valores, ajustar] = useState({
    clientes: 20,
    compra: 45,
    entrega: 15,
    conferencia: 10,
    simultaneos: 5,
  });
  const { convencional, compraRapida, segundosGanhos, reducaoPercentual } =
    estimarAtendimento(valores);
  const maiorTempo = Math.max(convencional, compraRapida);
  const rotuloDiferenca =
    segundosGanhos > 0
      ? "Tempo economizado"
      : segundosGanhos < 0
        ? "Tempo a mais com a Compra Rápida"
        : "Empate no tempo estimado";

  return (
    <section
      id="agilidade"
      aria-labelledby="titulo-agilidade"
      className="my-7 scroll-mt-4 rounded-3xl border border-borda bg-superficie p-5 sm:p-8"
    >
      <p className={rotulo}>Simulador de agilidade</p>
      <h2 id="titulo-agilidade" className={tituloSecao + " mt-2"}>
        Quanto tempo você pode ganhar no balcão?
      </h2>
      <p className="mt-3 max-w-2xl leading-relaxed">
        Compare uma fila que compra na maquininha com clientes que escolhem e
        pagam ao mesmo tempo pelo celular.
      </p>
      <div className="mt-6 grid gap-5 lg:grid-cols-[1.15fr_1fr]">
        <fieldset className="grid min-w-0 gap-x-6 gap-y-4 rounded-2xl border border-borda bg-superficie-suave p-4 sm:grid-cols-2 sm:p-5">
          <legend className="sr-only">Tempos e clientes do atendimento</legend>
          {campos.map(({ chave, nome, min, max, passo, unidade }) => (
            <div key={chave} className="grid content-start gap-1">
              <label
                className="text-sm font-bold"
                htmlFor={`agilidade-${chave}`}
              >
                {nome}
              </label>
              <p
                aria-hidden="true"
                className="text-xl font-extrabold tabular-nums"
              >
                {valores[chave]} {unidade === "s" ? "s" : ""}
              </p>
              <input
                id={`agilidade-${chave}`}
                type="range"
                min={min}
                max={max}
                step={passo}
                value={valores[chave]}
                aria-valuetext={`${valores[chave]} ${unidade === "s" ? "segundos" : unidadeDe(unidade, valores[chave])}`}
                className="h-7 w-full cursor-pointer accent-[#247254]"
                onChange={(evento) => {
                  const valor = evento.currentTarget.valueAsNumber;
                  ajustar((anterior) => ({ ...anterior, [chave]: valor }));
                }}
              />
              <div
                className="flex justify-between text-xs text-conteudo-suave"
                aria-hidden="true"
              >
                <span>
                  {min} {unidadeDe(unidade, min)}
                </span>
                <span>
                  {max} {unidadeDe(unidade, max)}
                </span>
              </div>
            </div>
          ))}
        </fieldset>
        <div
          aria-live="polite"
          aria-atomic="true"
          className="grid content-center gap-5 rounded-2xl bg-(--ink) p-5 text-white"
        >
          <dl className="grid gap-4">
            {(
              [
                ["Atendimento convencional", convencional, "fill-white/65"],
                ["Compra Rápida", compraRapida, "fill-(--lime)"],
              ] as const
            ).map(([nome, total, cor]) => (
              <div key={nome}>
                <dt className="text-sm font-semibold">{nome}</dt>
                <dd className="mt-1 text-lg font-bold tabular-nums">
                  {tempo(total)}
                </dd>
                <svg
                  className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-white/15"
                  viewBox="0 0 100 10"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <rect
                    className={cor}
                    width={(100 * total) / maiorTempo}
                    height="10"
                  />
                </svg>
              </div>
            ))}
          </dl>
          <div className="border-t border-white/30 pt-4">
            <p className="text-sm font-semibold">{rotuloDiferenca}</p>
            <p
              className={`mt-1 text-xl font-extrabold tabular-nums ${segundosGanhos > 0 ? "text-(--lime)" : "text-white"}`}
            >
              {tempo(Math.abs(segundosGanhos))} ·{" "}
              {percentual.format(Math.abs(reducaoPercentual))}%{" "}
              {segundosGanhos < 0 ? "a mais" : "de redução"}
            </p>
          </div>
        </div>
      </div>
      <p className="mt-4 text-sm leading-relaxed text-conteudo-suave">
        A estimativa considera todos os clientes chegando juntos, produtos
        prontos e uma pessoa no balcão. O tempo de escolher e pagar é o mesmo
        nos dois fluxos. Na Compra Rápida, as compras ocorrem em paralelo e a
        equipe confere e entrega um pedido por vez. Os tempos são ilustrativos,
        variam conforme o negócio e não garantem redução de filas ou de tempo.
      </p>
      <details className="mt-3 rounded-xl border border-borda bg-superficie-suave px-4">
        <summary className="cursor-pointer py-3 text-sm font-bold">
          Como calculamos os tempos
        </summary>
        <div className="grid gap-2 pb-4 text-sm leading-relaxed">
          <p>
            <strong>Convencional.</strong> Clientes × (tempo de registrar e
            cobrar + tempo de entrega).
          </p>
          <p>
            <strong>Compra Rápida.</strong> Cada grupo libera seus pedidos
            quando termina de pagar. A equipe começa cada conferência no mais
            tarde de dois momentos: quando o Pix foi feito ou quando terminou a
            entrega anterior. Somamos conferência e entrega até a última
            retirada.
          </p>
        </div>
      </details>
    </section>
  );
}
