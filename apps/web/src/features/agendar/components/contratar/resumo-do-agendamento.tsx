"use client";

import type { Agendamento, DataLocal } from "@jaa/contratos";
import { useState } from "react";
import { IconeCheck, IconeSeta } from "@/components/ui/icones";
import { Botao } from "@/components/ui/primitivos";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { linhaDoResumo, type HorarioParaContratar, type ServicoParaContratar } from "../../lib/contratar-servico";

/** Resumo compacto (serviço, quem, quando, preço real) com observação e "pode ser outro" opcionais e o Confirmar. */
export function ResumoDoAgendamento({
  servico,
  horario,
  data,
  profissionalEspecifico,
  enviando,
  aoConfirmar,
}: {
  servico: ServicoParaContratar;
  horario: HorarioParaContratar;
  data: DataLocal;
  profissionalEspecifico: boolean;
  enviando: boolean;
  aoConfirmar: (extras: { observacao: string; podeSerOutro: boolean }) => void;
}) {
  const [observacao, setObservacao] = useState("");
  const [comObservacao, setComObservacao] = useState(false);
  const [podeSerOutro, setPodeSerOutro] = useState(false);
  // Compacto: uma linha com serviço e preço, outra com quem/quando/duração, e as opções na linha do botão.
  return (
    <section aria-label="Resumo" data-resumo-agendamento className="flex flex-col gap-2">
      <div className="flex items-start gap-3">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-semibold text-conteudo">{servico.nome}</span>
          <span data-linha-resumo className="text-xs text-conteudo-suave">{linhaDoResumo(horario, data)}</span>
        </span>
        <span data-valor-resumo aria-label={`Valor do serviço: ${formatarPrecoCentavos(horario.opcao.precoCentavos)}`} className="shrink-0 text-base font-bold tabular-nums text-conteudo">
          {formatarPrecoCentavos(horario.opcao.precoCentavos)}
        </span>
      </div>
      {comObservacao && (
        <textarea
          data-observacao-agendamento
          aria-label="Observação (opcional)"
          placeholder="Alguma informação importante sobre o serviço?"
          maxLength={500}
          rows={2}
          value={observacao}
          onChange={(evento) => setObservacao(evento.target.value)}
          className="w-full rounded-jaa-compacto border border-borda bg-superficie px-3 py-2 text-sm text-conteudo placeholder:text-conteudo-suave/60 focus:border-marca focus:outline-none"
        />
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {profissionalEspecifico && (
          <label className="flex min-h-9 items-center gap-2 text-xs text-conteudo">
            <input data-pode-ser-outro type="checkbox" checked={podeSerOutro} onChange={(evento) => setPodeSerOutro(evento.target.checked)} /> Pode ser com outro profissional
          </label>
        )}
        {!comObservacao && (
          <button type="button" data-adicionar-observacao onClick={() => setComObservacao(true)} className="min-h-9 text-xs font-medium text-conteudo-suave hover:text-conteudo hover:underline">
            + Adicionar observação
          </button>
        )}
        <Botao data-confirmar-contratacao className="w-full @min-[46rem]:ml-auto @min-[46rem]:w-auto" carregando={enviando} textoCarregando="Confirmando…" onClick={() => aoConfirmar({ observacao: comObservacao ? observacao : "", podeSerOutro })}>
          <span className="inline-flex items-center gap-2">
            Confirmar agendamento <IconeSeta className="h-4 w-4" />
          </span>
        </Botao>
      </div>
    </section>
  );
}

export function AgendamentoConfirmado({ agendamento, aoVoltar }: { agendamento: Agendamento; aoVoltar: () => void }) {
  return (
    <div data-contratacao-confirmada className="mx-auto flex w-full max-w-md flex-col items-center gap-3 rounded-jaa border border-selecionado-borda bg-selecionado-fundo px-4 py-8 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-full bg-marca text-marca-conteudo">
        <IconeCheck className="h-7 w-7" />
      </span>
      <p className="fonte-display text-lg font-semibold text-conteudo">Agendamento confirmado!</p>
      <p className="text-sm text-conteudo">
        {agendamento.servico.nome} com {agendamento.profissional.nomeExibicao}
        <br />
        {agendamento.data.slice(8, 10)}/{agendamento.data.slice(5, 7)} às {agendamento.hora}
      </p>
      <p className="text-xs text-conteudo-suave">O agendamento fica registrado na conversa e em Seus agendamentos.</p>
      <Botao onClick={aoVoltar}>Voltar à conversa</Botao>
    </div>
  );
}
