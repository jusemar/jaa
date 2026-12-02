"use client";

import type { PropostaVinculo } from "@jaa/contratos";
import { useState } from "react";
import { IconeCopiar, IconeVoltar } from "@/components/ui/icones";
import { Aviso, Botao, BotaoIcone } from "@/components/ui/primitivos";
import { TabelaHorariosSemanais } from "@/features/agenda/components/tabela-horarios-semanais";
import { CopiarHorarios, origemSugerida } from "@/features/profissional/components/editor-horarios";
import { copiarHorariosDoDia, gradeDosPeriodos, gradeTemErro, periodosDaGrade, type GradeSemanal } from "@/features/profissional/lib/apresentacao-perfil-profissional";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { alteracoesDaProposta, erroDaGrade } from "../lib/equipe";
import { AlteracoesPropostas } from "./alteracoes-propostas";

/**
 * PROPOR NOVOS HORÁRIOS de um vínculo ativo: só a grade, no MESMO editor de horários da Agenda. Serviços, preços,
 * comissão, descontos e o resto da versão em vigor seguem intactos (`propostaSoDeHorarios`; o servidor herda o
 * financeiro). Vira uma PROPOSTA: vale depois do aceite do outro lado, e nenhum atendimento marcado muda.
 */
export function ProporHorarios({
  vigente,
  outraParte,
  enviando,
  erro,
  aoEnviar,
  aoCancelar,
}: {
  vigente: PropostaVinculo;
  outraParte: string;
  enviando: boolean;
  erro: string | null;
  aoEnviar: (periodos: ReturnType<typeof periodosDaGrade>) => void;
  aoCancelar: () => void;
}) {
  const [grade, setGrade] = useState<GradeSemanal>(() => gradeDosPeriodos(vigente.periodos));
  const [copiando, setCopiando] = useState<{ origem: number; destinos: number[] } | null>(null);
  const periodos = periodosDaGrade(grade);
  const invalida = gradeTemErro(grade) || erroDaGrade(periodos) !== null;
  const mudancas = alteracoesDaProposta(vigente, { ...vigente, periodos }, formatarPrecoCentavos);
  const mudou = mudancas.dias.length > 0;

  return (
    <section data-propor-horarios-pagina aria-labelledby="titulo-propor-horarios" className="flex flex-col gap-5">
      <header className="flex items-center gap-2 border-b border-borda pb-3 sm:gap-3">
        <BotaoIcone data-voltar-propor-horarios aria-label="Voltar ao vínculo" title="Voltar ao vínculo" onClick={aoCancelar}>
          <IconeVoltar className="h-5 w-5" />
        </BotaoIcone>
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 id="titulo-propor-horarios" className="fonte-display text-lg font-bold leading-tight text-conteudo">
            Propor novos horários
          </h3>
          <p className="text-sm text-conteudo-suave">Serviços, preços, comissão e as demais condições continuam como estão.</p>
        </div>
      </header>

      <div className="flex flex-wrap items-end justify-between gap-2">
        <p className="text-sm text-conteudo-suave">Quando atende pela empresa. Use mais de um período para pausas.</p>
        <Botao aparencia="secundario" data-copiar-horarios onClick={() => setCopiando({ origem: origemSugerida(grade), destinos: [] })}>
          <IconeCopiar className="h-4 w-4" /> Copiar horários
        </Botao>
      </div>
      <TabelaHorariosSemanais grade={grade} prefixoId="vinculo-dia" aoMudarDia={(dia, faixas) => setGrade((atual) => ({ ...atual, [dia]: faixas }))} />
      <p className="text-xs text-conteudo-suave">Passa da meia-noite? Termine em 00:00 e continue no dia seguinte.</p>

      {mudou && !invalida && <AlteracoesPropostas alteracoes={mudancas} titulo="O que muda" />}
      <p className="text-sm text-conteudo-suave">
        Vira uma proposta: vale depois que {outraParte} aceitar. Os atendimentos já marcados não mudam — se algum ficar fora do novo horário, ele continua valendo até
        ser reagendado ou cancelado por alguém.
      </p>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <div className="flex flex-wrap justify-end gap-2">
        <Botao aparencia="discreto" onClick={aoCancelar} disabled={enviando}>
          Cancelar
        </Botao>
        <Botao data-enviar-horarios carregando={enviando} disabled={!mudou || invalida} onClick={() => aoEnviar(periodos)}>
          Enviar proposta
        </Botao>
      </div>

      {copiando && (
        <CopiarHorarios
          grade={grade}
          copiando={copiando}
          aoMudar={setCopiando}
          aoCancelar={() => setCopiando(null)}
          aoAplicar={() => {
            setGrade((atual) => copiarHorariosDoDia(atual, copiando.origem, copiando.destinos));
            setCopiando(null);
          }}
        />
      )}
    </section>
  );
}
