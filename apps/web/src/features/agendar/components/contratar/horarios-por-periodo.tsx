"use client";

import { useState } from "react";
import { IconeSetaBaixo } from "@/components/ui/icones";
import { QUALQUER, horariosPorPeriodo, periodosAbertos, type EscolhaProfissional, type HorarioParaContratar, type Periodo } from "../../lib/contratar-servico";

/**
 * Horários do dia em Manhã / Tarde / Noite (só os períodos com horário). O primeiro e o do horário escolhido abrem
 * sozinhos; os outros expandem e recolhem. Os horários são exatamente os do servidor (granularidade preservada).
 */
export function HorariosPorPeriodo({ horarios, escolhido, escolha, aoEscolher }: { horarios: readonly HorarioParaContratar[]; escolhido: HorarioParaContratar | null; escolha: EscolhaProfissional | null; aoEscolher: (inicio: string) => void }) {
  const grupos = horariosPorPeriodo(horarios);
  const padrao = periodosAbertos(grupos, escolhido?.hora ?? null);
  const [alternados, setAlternados] = useState<Partial<Record<Periodo, boolean>>>({});
  const aberto = (periodo: Periodo) => alternados[periodo] ?? padrao.has(periodo);

  return (
    <div className="flex flex-col gap-3">
      {grupos.map(({ periodo, rotulo, horarios: doPeriodo }) => {
        const estaAberto = aberto(periodo);
        const temEscolhido = doPeriodo.some((item) => item.inicio === escolhido?.inicio);
        return (
          <div key={periodo} data-periodo={periodo} className="flex flex-col gap-2">
            <button
              type="button"
              aria-expanded={estaAberto}
              aria-controls={`periodo-${periodo}`}
              onClick={() => setAlternados((atual) => ({ ...atual, [periodo]: !estaAberto }))}
              className="flex min-h-9 items-center justify-between gap-2 rounded-jaa-compacto text-left text-sm font-semibold text-conteudo hover:text-marca-forte"
            >
              <span>
                {rotulo}
                <span className="ml-1.5 text-xs font-normal text-conteudo-suave">
                  {doPeriodo.length} {doPeriodo.length === 1 ? "horário" : "horários"}
                  {!estaAberto && temEscolhido && escolhido ? ` · ${escolhido.hora} escolhido` : ""}
                </span>
              </span>
              <span className="flex items-center gap-1 text-xs font-medium text-conteudo-suave">
                {estaAberto ? "Recolher" : "Expandir"}
                <IconeSetaBaixo className={`h-4 w-4 transition-transform ${estaAberto ? "rotate-180" : ""}`} />
              </span>
            </button>
            {estaAberto && (
              <div id={`periodo-${periodo}`} role="radiogroup" aria-label={`Horários da ${rotulo.toLowerCase()}`} className="grid grid-cols-4 gap-2">
                {doPeriodo.map((item) => {
                  const ativo = item.inicio === escolhido?.inicio;
                  return (
                    <button
                      key={item.inicio}
                      type="button"
                      role="radio"
                      aria-checked={ativo}
                      data-horario={item.hora}
                      aria-label={escolha === QUALQUER ? `${item.hora} com ${item.opcao.nome}` : item.hora}
                      onClick={() => aoEscolher(item.inicio)}
                      className={`min-h-11 rounded-jaa-compacto border text-sm font-semibold tabular-nums transition-colors sm:min-h-10 ${ativo ? "border-marca-forte bg-marca-forte text-marca-conteudo" : "border-borda bg-superficie text-conteudo hover:border-marca"}`}
                    >
                      {item.hora}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
