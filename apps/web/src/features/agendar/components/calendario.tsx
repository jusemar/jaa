"use client";

import { rotuloData, type DataLocal } from "@jaa/contratos";
import { IconeSetaBaixo } from "@/components/ui/icones";
import {
  LEGENDA_CALENDARIO,
  avisoDiasDepoisDaJanela,
  avisoDoMes,
  diaTocavel,
  mesesDaJanela,
  navegacaoDoMes,
  rotuloAcessivelDoDia,
  rotuloMes,
  semanasDoMes,
  situacaoDoDia,
  textoLimiteDaJanela,
  type DiasComHorario,
  type MesDoCalendario,
} from "../lib/fluxo-agendar";

const DIAS_DA_SEMANA = [
  ["D", "domingo"],
  ["S", "segunda"],
  ["T", "terça"],
  ["Q", "quarta"],
  ["Q", "quinta"],
  ["S", "sexta"],
  ["S", "sábado"],
] as const;

// Um QUADRADO arredondado por dia, de cor cheia e número forte: os estados se distinguem de longe.
const FUNDO_DIA = {
  "com-horario": "bg-marca-forte",
  "sem-horario": "bg-conteudo-suave",
  hoje: "bg-ouro",
  fora: "bg-superficie-suave",
  verificando: "bg-realce",
} as const;

const TEXTO_DIA = {
  "com-horario": "font-bold text-marca-conteudo hover:brightness-110",
  "sem-horario": "cursor-not-allowed font-semibold text-marca-conteudo",
  hoje: "font-bold text-marca-suave-conteudo",
  fora: "text-conteudo-suave",
  verificando: "text-conteudo-suave motion-safe:animate-pulse",
} as const;

/**
 * Calendário de UM mês por vez: os meses da janela que a API devolveu (`primeiraData` a `ultimaData`, no
 * fuso do profissional) e mais um depois dela, só para ver (`mesesDoCalendario`). Cada dia mostra o que o SERVIDOR respondeu para o serviço escolhido (`dias`):
 * com horário (verde forte), sem horário (cinza forte, desabilitado), hoje (dourado = `primeiraData`) e
 * fora da janela (cinza claro). O escolhido ganha um contorno escuro afastado — forma, não só cor.
 * Não sabe nada da grade semanal nem calcula disponibilidade.
 */
export function Calendario({
  meses,
  indice,
  aoMudarIndice,
  primeiraData,
  ultimaData,
  dias,
  selecionada,
  aoEscolher,
}: {
  meses: readonly MesDoCalendario[];
  indice: number;
  aoMudarIndice: (indice: number) => void;
  primeiraData: DataLocal;
  ultimaData: DataLocal;
  dias: DiasComHorario;
  selecionada: DataLocal | null;
  aoEscolher: (data: DataLocal) => void;
}) {
  const mes = meses[indice];
  if (!mes) return null;
  // "Veja o próximo mês" só quando o próximo ainda está DENTRO da janela (o mês extra é só para ver).
  const aviso = avisoDoMes(mes, dias, indice < mesesDaJanela(primeiraData, ultimaData).length - 1, ultimaData);
  const depoisDaJanela = avisoDiasDepoisDaJanela(mes, ultimaData);
  const navegacao = navegacaoDoMes(indice, meses.length);
  const seta = (lado: "anterior" | "proximo") => (
    <button
      type="button"
      aria-label={lado === "anterior" ? "Mês anterior" : "Próximo mês"}
      data-seta-mes={lado}
      disabled={!navegacao[lado]}
      onClick={() => aoMudarIndice(lado === "anterior" ? indice - 1 : indice + 1)}
      className="grid h-11 w-11 place-items-center rounded-jaa-compacto text-conteudo hover:bg-realce disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent sm:h-9 sm:w-9"
    >
      <IconeSetaBaixo className={`h-4 w-4 ${lado === "anterior" ? "rotate-90" : "-rotate-90"}`} />
    </button>
  );

  return (
    <div data-calendario className="flex flex-col gap-2">
      {/* Setas SEMPRE à vista (desabilitadas nas pontas); a linha de baixo diz até quando se marca. */}
      <div className="flex items-center justify-between">
        {seta("anterior")}
        <span className="flex flex-col items-center text-center" aria-live="polite">
          <span className="text-sm font-bold text-conteudo">{rotuloMes(mes)}</span>
          <span data-limite-janela className="text-xs text-conteudo-suave">
            {textoLimiteDaJanela(ultimaData)}
          </span>
        </span>
        {seta("proximo")}
      </div>
      <div role="grid" aria-label={rotuloMes(mes)} aria-busy={dias === null} className="grid grid-cols-7 gap-1 text-center">
        {DIAS_DA_SEMANA.map(([letra, nome], posicao) => (
          <span key={posicao} role="columnheader" aria-label={nome} className="text-xs font-medium text-conteudo-suave">
            {letra}
          </span>
        ))}
        {semanasDoMes(mes)
          .flat()
          .map((data, posicao) => {
            if (!data) return <span key={posicao} aria-hidden="true" />;
            const situacao = situacaoDoDia(data, primeiraData, ultimaData, dias);
            const tocavel = diaTocavel(situacao);
            const escolhido = data === selecionada;
            const hoje = data === primeiraData;
            // A cor é SEMPRE a disponibilidade real; "hoje" é uma marca à parte (anel dourado), nunca troca a cor.
            const estado = situacao;
            return (
              <button
                key={data}
                type="button"
                role="gridcell"
                data-dia={data}
                data-situacao={situacao}
                aria-label={rotuloAcessivelDoDia(rotuloData(data), situacao, hoje)}
                aria-current={hoje ? "date" : undefined}
                aria-selected={escolhido}
                aria-disabled={!tocavel}
                disabled={!tocavel}
                onClick={() => aoEscolher(data)}
                className={`mx-auto grid h-11 w-11 place-items-center rounded-jaa-compacto text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-conteudo sm:h-10 sm:w-10 ${FUNDO_DIA[estado]} ${TEXTO_DIA[estado]} ${escolhido ? "ring-[3px] ring-conteudo ring-offset-2 ring-offset-superficie" : hoje ? "ring-[3px] ring-ouro ring-offset-2 ring-offset-superficie" : ""}`}
              >
                {Number(data.slice(8, 10))}
              </button>
            );
          })}
      </div>
      {/* Legenda com as MESMAS cores e formato dos dias (não só o nome do estado). */}
      <ul aria-label="Legenda" className="flex flex-wrap gap-x-4 gap-y-2 pt-1">
        {LEGENDA_CALENDARIO.map((item) => (
          <li key={item.estado} className="flex items-center gap-2 text-sm text-conteudo">
            <span aria-hidden="true" className={`h-4 w-4 rounded-[4px] ${item.estado === "hoje" ? "bg-superficie ring-2 ring-ouro" : FUNDO_DIA[item.estado]}`} />
            {item.rotulo}
          </li>
        ))}
      </ul>
      {depoisDaJanela && (
        <p data-dias-depois-da-janela className="text-sm text-conteudo-suave">
          {depoisDaJanela}
        </p>
      )}
      {/* Hoje sem nenhum horário restante (o expediente acabou, ocupado, antecedência): dito, não só pintado. */}
      {dias !== null && dias !== "erro" && !dias.has(primeiraData) && mes.ano === Number(primeiraData.slice(0, 4)) && mes.mes === Number(primeiraData.slice(5, 7)) && (
        <p data-hoje-sem-horario className="text-sm text-conteudo-suave">
          Hoje não há mais horários disponíveis{selecionada === null ? ". Escolha outro dia." : "."}
        </p>
      )}
      <p aria-live="polite" className={`text-sm ${aviso ? "font-medium text-conteudo" : "text-conteudo-suave"}`}>
        {dias === null ? "Verificando os dias com horário…" : dias === "erro" ? "Não foi possível verificar os dias agora. Toque num dia para ver os horários." : aviso}
      </p>
    </div>
  );
}
