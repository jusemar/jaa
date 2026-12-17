"use client";

import { useState } from "react";
import { IconeConversa, IconeDinheiro, IconePrato } from "@/components/ui/icones";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { calcularEconomia } from "./calcular-economia";

const campos = [
  { chave: "pedidos", rotulo: "Pedidos por mês", unidade: "pedidos", teclado: "numeric" },
  { chave: "ticket", rotulo: "Valor médio por pedido", unidade: "R$", teclado: "decimal" },
  { chave: "comissao", rotulo: "Comissão atual", unidade: "%", teclado: "decimal" },
  { chave: "mensalidade", rotulo: "Mensalidade atual", unidade: "R$", teclado: "decimal", opcional: true },
] as const;

export function SimuladorEconomia() {
  const [valores, setValores] = useState({
    pedidos: "500",
    ticket: "25",
    comissao: "15",
    mensalidade: "100",
  });
  const resultado = calcularEconomia(
    valores.pedidos,
    valores.ticket,
    valores.comissao,
    valores.mensalidade,
  );

  return (
    <section id="economia" className="scroll-mt-8 py-14 md:py-24" aria-labelledby="titulo-economia">
      <h2 id="titulo-economia" className="max-w-3xl font-display text-3xl font-bold tracking-tight sm:text-5xl">
        Quanto seu restaurante poderia economizar com o Jaaa?
      </h2>
      <p className="mt-4 max-w-2xl text-conteudo-suave">
        Use os valores do seu negócio. Se seu sistema cobra só mensalidade ou só comissão, informe zero para o outro custo.
      </p>

      <div className="mt-8 grid overflow-hidden rounded-3xl border border-borda bg-superficie md:grid-cols-2">
        <fieldset className="min-w-0 p-5 sm:p-8" aria-describedby="premissas-economia">
          <legend className="sr-only">Dados do seu restaurante</legend>
          <div className="grid gap-5 sm:grid-cols-2">
            {campos.map((campo) => (
              <div key={campo.chave}>
                <label htmlFor={`economia-${campo.chave}`} className="mb-2 block text-sm font-semibold">
                  {campo.rotulo}
                  {campo.unidade === "R$" && <span className="sr-only"> em reais</span>}
                  {campo.unidade === "%" && <span className="sr-only"> em porcentagem</span>}
                  {"opcional" in campo && <span className="ml-1 font-normal text-conteudo-suave">(opcional)</span>}
                </label>
                <div className="flex min-h-12 items-center gap-2 rounded-xl border border-borda bg-fundo px-3 focus-within:ring-2 focus-within:ring-marca-forte">
                  {campo.unidade === "R$" && (
                    <span aria-hidden="true" className="text-sm text-conteudo-suave">R$</span>
                  )}
                  <input
                    id={`economia-${campo.chave}`}
                    type="text"
                    inputMode={campo.teclado}
                    value={valores[campo.chave]}
                    onChange={(evento) => {
                      const valor = evento.currentTarget.value;
                      setValores((anteriores) => ({ ...anteriores, [campo.chave]: valor }));
                    }}
                    className="min-w-0 flex-1 py-2 text-base font-semibold tabular-nums outline-none"
                  />
                  {campo.unidade !== "R$" && (
                    <span aria-hidden="true" className="text-sm text-conteudo-suave">{campo.unidade}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
          <p id="premissas-economia" className="mt-5 text-sm leading-relaxed text-conteudo-suave">
            Os valores iniciais são ilustrativos. A estimativa considera a substituição dos custos informados e exclui custos operacionais, entregas e tarifas de serviços financeiros.
          </p>
          {resultado && (
            <dl className="mt-6 space-y-3 border-t border-borda pt-5 text-sm">
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                <dt>Faturamento mensal estimado</dt>
                <dd className="font-semibold tabular-nums">{formatarPrecoCentavos(resultado.faturamento)}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                <dt>Comissões por mês</dt>
                <dd className="font-semibold tabular-nums">{formatarPrecoCentavos(resultado.custoComissao)}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                <dt>Mensalidade</dt>
                <dd className="font-semibold tabular-nums">{formatarPrecoCentavos(resultado.custoMensal)}</dd>
              </div>
            </dl>
          )}
        </fieldset>

        <div className="flex flex-col justify-center bg-marca-forte p-5 text-white sm:p-8 lg:p-10" aria-live="polite" aria-atomic="true">
          {resultado ? (
            <dl>
              <dt className="text-sm font-semibold">Economia potencial por mês</dt>
              <dd className="mt-2 break-words font-display text-4xl font-bold tracking-tight tabular-nums lg:text-5xl">
                {formatarPrecoCentavos(resultado.economiaMensal)}
              </dd>
              <dt className="mt-6 border-t border-white/35 pt-6 text-sm font-semibold">Economia potencial em 12 meses</dt>
              <dd className="mt-2 break-words font-display text-2xl font-bold tracking-tight tabular-nums lg:text-3xl">
                {formatarPrecoCentavos(resultado.economiaAnual)}
              </dd>
            </dl>
          ) : (
            <p className="max-w-xs leading-relaxed">
              Informe uma quantidade inteira de pedidos, valores com até duas casas decimais e uma comissão entre 0% e 100%.
            </p>
          )}
        </div>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b border-borda pb-5">
        <p className="font-display text-sm font-bold sm:text-base">Imagine o que você poderia fazer com esse dinheiro no seu restaurante.</p>
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-conteudo-suave">
          <li className="flex items-center gap-2"><IconePrato aria-hidden="true" className="size-4 text-marca" /> Melhorar sua cozinha</li>
          <li className="flex items-center gap-2"><IconeConversa aria-hidden="true" className="size-4 text-marca" /> Divulgar seu negócio</li>
          <li className="flex items-center gap-2"><IconeDinheiro aria-hidden="true" className="size-4 text-marca" /> Preservar seu lucro</li>
        </ul>
      </div>
    </section>
  );
}
