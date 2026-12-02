"use client";

import { IconeLixeira, IconeMais } from "@/components/ui/icones";
import { Botao, BotaoIcone, Interruptor } from "@/components/ui/primitivos";
import { ESTILO_HORA, exibirFim, lerFim } from "@/features/profissional/components/editor-horarios";
import { DIAS, FAIXA_PADRAO, erroDoDia, proximaFaixa, type FaixaHorario, type GradeSemanal } from "@/features/profissional/lib/apresentacao-perfil-profissional";

/**
 * A SEMANA em linhas compactas (dia com liga/desliga, períodos início–fim e remover na mesma linha, "+ Período"
 * ao lado) — o editor de horários aprovado na Agenda. Só desenha e devolve o dia mudado: quem usa guarda o
 * rascunho e decide como gravar (Agenda → Horários e agendamento; Equipe → proposta de novos horários).
 */
export function TabelaHorariosSemanais({ grade, aoMudarDia, prefixoId = "dia" }: { grade: GradeSemanal; aoMudarDia: (dia: number, faixas: FaixaHorario[]) => void; prefixoId?: string }) {
  const mudarDia = aoMudarDia;
  return (
        <div role="table" aria-label="Horários semanais" className="overflow-hidden rounded-jaa border border-borda">
          <div role="row" className="hidden grid-cols-[11rem_minmax(0,1fr)] gap-4 border-b border-borda bg-superficie-suave px-4 py-2 text-xs font-medium uppercase tracking-wide text-conteudo-suave sm:grid">
            <span role="columnheader">Dia</span>
            <span role="columnheader">Períodos (início – fim)</span>
          </div>
          {DIAS.map(({ dia, rotulo }) => {
            const faixas = grade[dia] ?? [];
            const aberto = faixas.length > 0;
            const erro = erroDoDia(dia, faixas);
            const proxima = proximaFaixa(faixas);
            const idErro = `${prefixoId}-${dia}-erro`;
            const maisPeriodo = proxima && (
              <Botao aparencia="discreto" data-mais-periodo={dia} aria-label={`Adicionar período em ${rotulo}`} onClick={() => mudarDia(dia, [...faixas, proxima])} className="!min-h-9 !px-2 text-marca-forte">
                <IconeMais className="h-4 w-4" /> Período
              </Botao>
            );
            return (
              <div
                key={dia}
                role="row"
                data-dia-horario={dia}
                className={`flex flex-col gap-2 border-b border-borda px-4 py-2.5 last:border-b-0 sm:grid sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-start sm:gap-4 ${aberto ? "" : "bg-superficie-suave/60"}`}
              >
                <div role="cell" className="flex min-h-10 items-center gap-3">
                  <Interruptor id={`${prefixoId}-${dia}`} rotulo={`Atende ${rotulo}`} ligado={aberto} somenteControle aoMudar={(ligado) => mudarDia(dia, ligado ? [FAIXA_PADRAO] : [])} />
                  <span className="font-medium text-conteudo">{rotulo}</span>
                  {!aberto && <span className="ml-auto text-sm text-conteudo-suave sm:hidden">Fechado</span>}
                </div>
                <div role="cell" className="flex flex-col gap-1.5">
                  {!aberto && <span className="hidden min-h-10 items-center text-sm text-conteudo-suave sm:flex">Fechado</span>}
                  {faixas.map((faixa, indice) => (
                    <div key={indice} className="flex flex-wrap items-center gap-2">
                      <input
                        type="time"
                        step={60}
                        value={faixa.inicio}
                        aria-label={`${rotulo}, início do período ${indice + 1}`}
                        aria-invalid={erro ? true : undefined}
                        aria-describedby={erro ? idErro : undefined}
                        onChange={(evento) => mudarDia(dia, faixas.map((item, i) => (i === indice ? { ...item, inicio: evento.target.value } : item)))}
                        className={`${ESTILO_HORA} sm:!min-h-9 ${erro ? "border-perigo" : ""}`}
                      />
                      <span aria-hidden="true" className="text-conteudo-suave">
                        –
                      </span>
                      <input
                        type="time"
                        step={60}
                        value={exibirFim(faixa.fim)}
                        aria-label={`${rotulo}, fim do período ${indice + 1}`}
                        aria-invalid={erro ? true : undefined}
                        aria-describedby={erro ? idErro : undefined}
                        onChange={(evento) => mudarDia(dia, faixas.map((item, i) => (i === indice ? { ...item, fim: lerFim(evento.target.value) } : item)))}
                        className={`${ESTILO_HORA} sm:!min-h-9 ${erro ? "border-perigo" : ""}`}
                      />
                      <BotaoIcone aria-label={`Remover período ${indice + 1} de ${rotulo}`} title="Remover período" onClick={() => mudarDia(dia, faixas.filter((_, i) => i !== indice))}>
                        <IconeLixeira className="h-4 w-4" />
                      </BotaoIcone>
                      {/* "+ Período" fica na linha do ÚLTIMO período, nunca numa linha só para ele. */}
                      {indice === faixas.length - 1 && maisPeriodo}
                    </div>
                  ))}
                  {erro && (
                    <p id={idErro} role="alert" className="text-xs text-perigo">
                      {erro}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
  );
}
