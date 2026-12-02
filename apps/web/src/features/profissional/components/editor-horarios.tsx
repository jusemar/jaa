"use client";

import { useEffect, useState } from "react";
import { IconeCheck, IconeCopiar, IconeLixeira, IconeMais } from "@/components/ui/icones";
import { Janela } from "@/components/ui/janela";
import { Botao, BotaoIcone, Interruptor } from "@/components/ui/primitivos";
import {
  DIAS,
  FAIXA_PADRAO,
  copiarHorariosDoDia,
  destinosDaCopia,
  erroDoDia,
  gradeDosPeriodos,
  gradeTemErro,
  periodosDaGrade,
  proximaFaixa,
  resumoHorarios,
  type FaixaHorario,
  type GradeSemanal,
} from "../lib/apresentacao-perfil-profissional";
import type { AplicarMutacao, AtividadeOperavel, OperacoesAtividade } from "./tipos";

// O campo de hora do navegador não aceita 24:00: no FIM, 00:00 significa "até a meia-noite".
export const exibirFim = (fim: string) => (fim === "24:00" ? "00:00" : fim);
export const lerFim = (valor: string) => (valor === "00:00" ? "24:00" : valor);

export const ESTILO_HORA = "min-h-11 w-[6.5rem] rounded-jaa-compacto border border-borda bg-superficie px-2 text-base sm:min-h-10";

/**
 * HORÁRIOS DE ATENDIMENTO desta atividade: quando a pessoa atende nela (vários períodos por dia, dia
 * sem período = fechado). Resumido: poucas linhas ("Seg–Sex · 08:00–18:00"). Em edição: um cartão com
 * uma linha por dia (chave "atende", períodos com "até", "Adicionar período") e UMA ação "Copiar
 * horários" no título (dia de origem → dias de destino → aplicar), nunca um botão repetido em cada dia.
 * A barra de baixo diz se está salvo; "Salvar horários" só vale quando há alteração.
 *
 * `sempreEditando`: na aba Horários da atividade a grade já abre editável (é a página dela). O mesmo no
 * Perfil Profissional e na Agenda: `operacoes` diz por qual porta gravar.
 */
export function EditorHorarios<R>({
  atividade,
  aplicar,
  operacoes,
  pendente,
  aoMudarPendencia,
  sempreEditando = false,
  descricao = "Só desta atividade. Use mais de um período para pausas.",
}: {
  atividade: AtividadeOperavel;
  aplicar: AplicarMutacao<R>;
  operacoes: OperacoesAtividade<R>;
  pendente: string | null;
  // Avisa o editor da atividade: há horário alterado e não salvo (não dá para voltar).
  aoMudarPendencia: (pendente: boolean) => void;
  sempreEditando?: boolean;
  // Texto sob o título (na Agenda → Serviços, a atividade aparece como categoria).
  descricao?: string;
}) {
  const [editandoEscolhido, setEditando] = useState(false);
  const editando = sempreEditando || editandoEscolhido;
  const [grade, setGrade] = useState<GradeSemanal>(() => gradeDosPeriodos(atividade.periodos));
  const alterado = JSON.stringify(periodosDaGrade(grade)) !== JSON.stringify(periodosDaGrade(gradeDosPeriodos(atividade.periodos)));
  const chave = `horarios-${atividade.id}`;
  // "Copiar horários": de qual dia e para quais (null = fechado). Só muda o rascunho.
  const [copiando, setCopiando] = useState<{ origem: number; destinos: number[] } | null>(null);
  const invalida = gradeTemErro(grade);

  useEffect(() => {
    aoMudarPendencia(alterado);
  }, [alterado, aoMudarPendencia]);

  const mudarDia = (dia: number, faixas: FaixaHorario[]) => setGrade((atual) => ({ ...atual, [dia]: faixas }));
  const descartar = () => {
    setGrade(gradeDosPeriodos(atividade.periodos));
    setCopiando(null);
    setEditando(false);
  };
  const aplicarCopia = () => {
    if (!copiando) return;
    setGrade((atual) => copiarHorariosDoDia(atual, copiando.origem, copiando.destinos));
    setCopiando(null);
  };

  async function salvar() {
    if (await aplicar(operacoes.salvarHorarios(atividade.id, { periodos: periodosDaGrade(grade) }), { sucesso: "Horários salvos", chave })) setEditando(false);
  }

  if (!editando) {
    return (
      <section aria-labelledby={`${chave}-titulo`} className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h4 id={`${chave}-titulo`} className="text-sm font-bold text-conteudo">
            Horários de atendimento
          </h4>
          {resumoHorarios(atividade.periodos).map((linha) => (
            <p key={linha} className="text-sm text-conteudo-suave">
              {linha}
            </p>
          ))}
        </div>
        <Botao aparencia="secundario" onClick={() => setEditando(true)} disabled={pendente !== null}>
          Editar horários
        </Botao>
      </section>
    );
  }

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="sr-only">Horários de atendimento</legend>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span aria-hidden="true" className="font-semibold text-conteudo">
            Horários de atendimento
          </span>
          <span className="text-sm text-conteudo-suave">{descricao}</span>
        </div>
        <Botao aparencia="secundario" data-copiar-horarios onClick={() => setCopiando({ origem: origemSugerida(grade), destinos: [] })} className="shrink-0" aria-label="Copiar horários entre dias">
          <IconeCopiar className="h-4 w-4" />
          <span className="hidden sm:inline">Copiar horários</span>
        </Botao>
      </div>

      <ul className="flex flex-col divide-y divide-borda overflow-hidden rounded-jaa border border-borda bg-superficie">
        {DIAS.map(({ dia, rotulo }) => {
          const faixas = grade[dia] ?? [];
          const aberto = faixas.length > 0;
          const erro = erroDoDia(dia, faixas);
          const proxima = proximaFaixa(faixas);
          const idErro = `${chave}-dia-${dia}-erro`;
          return (
            <li key={dia} data-dia-horario={dia} className={`flex flex-col gap-3 p-4 md:flex-row md:items-start ${aberto ? "" : "bg-superficie-suave"}`}>
              <div className="flex items-center gap-3 md:w-40 md:pt-1">
                <Interruptor id={`${chave}-dia-${dia}`} rotulo={`Atende ${rotulo}`} ligado={aberto} somenteControle aoMudar={(ligado) => mudarDia(dia, ligado ? [FAIXA_PADRAO] : [])} />
                <span className="font-medium text-conteudo">{rotulo}</span>
                {!aberto && <span className="ml-auto text-sm text-conteudo-suave md:hidden">Fechado</span>}
              </div>
              {aberto ? (
                <div className="flex flex-1 flex-col gap-2">
                  {faixas.map((faixa, indice) => (
                    <div key={indice} className="flex flex-wrap items-center gap-2">
                      <input
                        type="time"
                        step={60}
                        value={faixa.inicio}
                        aria-label={`${rotulo}, início do horário ${indice + 1}`}
                        aria-invalid={erro ? true : undefined}
                        aria-describedby={erro ? idErro : undefined}
                        onChange={(evento) => mudarDia(dia, faixas.map((item, i) => (i === indice ? { ...item, inicio: evento.target.value } : item)))}
                        className={`${ESTILO_HORA} ${erro ? "border-perigo" : ""}`}
                      />
                      <span className="text-sm text-conteudo-suave">até</span>
                      <input
                        type="time"
                        step={60}
                        value={exibirFim(faixa.fim)}
                        aria-label={`${rotulo}, fim do horário ${indice + 1}`}
                        aria-invalid={erro ? true : undefined}
                        aria-describedby={erro ? idErro : undefined}
                        onChange={(evento) => mudarDia(dia, faixas.map((item, i) => (i === indice ? { ...item, fim: lerFim(evento.target.value) } : item)))}
                        className={`${ESTILO_HORA} ${erro ? "border-perigo" : ""}`}
                      />
                      <BotaoIcone aria-label={`Remover horário ${indice + 1} de ${rotulo}`} onClick={() => mudarDia(dia, faixas.filter((_, i) => i !== indice))}>
                        <IconeLixeira className="h-4 w-4" />
                      </BotaoIcone>
                    </div>
                  ))}
                  {erro && (
                    <p id={idErro} role="alert" className="text-xs text-perigo">
                      {erro}
                    </p>
                  )}
                  {proxima && (
                    <Botao aparencia="discreto" aria-label={`Adicionar horário em ${rotulo}`} onClick={() => mudarDia(dia, [...faixas, proxima])} className="-ml-2 self-start !px-2 text-marca-forte">
                      <IconeMais className="h-4 w-4" /> Adicionar período
                    </Botao>
                  )}
                </div>
              ) : (
                <p className="hidden flex-1 text-sm text-conteudo-suave md:block md:pt-2">Fechado</p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-conteudo-suave">Passa da meia-noite? Termine em 00:00 e continue no dia seguinte.</p>

      {/* Barra de situação: sempre diz se o que está na tela já está salvo. */}
      <div className="sticky bottom-20 z-10 flex flex-wrap items-center justify-end gap-2 rounded-jaa border border-borda bg-superficie/95 p-3 backdrop-blur md:bottom-4">
        <p aria-live="polite" className={`mr-auto flex items-center gap-1.5 text-sm ${invalida ? "text-perigo" : alterado ? "font-medium text-aviso" : "text-marca"}`}>
          {invalida ? (
            "Corrija os horários marcados."
          ) : alterado ? (
            "Alterações ainda não salvas"
          ) : (
            <>
              <IconeCheck className="h-4 w-4" /> Horários salvos
            </>
          )}
        </p>
        {alterado ? (
          <>
            <Botao aparencia="discreto" disabled={pendente !== null} onClick={descartar}>
              Descartar
            </Botao>
            <Botao carregando={pendente === chave} disabled={pendente !== null || invalida} onClick={() => void salvar()}>
              Salvar horários
            </Botao>
          </>
        ) : (
          !sempreEditando && (
            <Botao aparencia="discreto" onClick={() => setEditando(false)}>
              Fechar
            </Botao>
          )
        )}
      </div>

      {copiando && <CopiarHorarios grade={grade} copiando={copiando} aoMudar={setCopiando} aoCancelar={() => setCopiando(null)} aoAplicar={aplicarCopia} />}
    </fieldset>
  );
}

// Dia sugerido como origem: o primeiro que já tem horário (copiar de um dia aberto é o caso comum).
export function origemSugerida(grade: GradeSemanal): number {
  return DIAS.find(({ dia }) => (grade[dia] ?? []).length > 0)?.dia ?? 1;
}

const resumoDoDia = (faixas: readonly FaixaHorario[]) => (faixas.length === 0 ? "Fechado" : faixas.map((faixa) => `${faixa.inicio}–${exibirFim(faixa.fim)}`).join(", "));

/**
 * A ação ÚNICA de copiar: escolhe o dia de origem, marca os destinos e aplica — todos os períodos da
 * origem vão para cada destino (origem fechada fecha os destinos). Só mexe no rascunho; gravar
 * continua sendo "Salvar horários".
 */
export function CopiarHorarios({
  grade,
  copiando,
  aoMudar,
  aoCancelar,
  aoAplicar,
}: {
  grade: GradeSemanal;
  copiando: { origem: number; destinos: number[] };
  aoMudar: (copiando: { origem: number; destinos: number[] }) => void;
  aoCancelar: () => void;
  aoAplicar: () => void;
}) {
  const { origem, destinos } = copiando;
  const faixas = grade[origem] ?? [];
  // Só copia um dia válido (o erro dele iria junto).
  const erroOrigem = erroDoDia(origem, faixas);
  const rotuloDia = (dia: number) => DIAS.find((item) => item.dia === dia)?.rotulo ?? "";
  const quantos = destinos.length;
  return (
    <Janela
      rotulo="Copiar horários"
      titulo="Copiar horários"
      largura="estreita"
      aoFechar={aoCancelar}
      rodape={
        <div className="flex flex-wrap justify-end gap-2">
          <Botao aparencia="discreto" onClick={aoCancelar}>
            Cancelar
          </Botao>
          <Botao data-aplicar-copia disabled={quantos === 0 || erroOrigem !== null} onClick={aoAplicar}>
            <IconeCheck className="h-4 w-4" />
            Aplicar{quantos > 0 ? ` em ${quantos} ${quantos === 1 ? "dia" : "dias"}` : ""}
          </Botao>
        </div>
      }
    >
      <div data-copiar-para-dias className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-conteudo">Copiar de</legend>
          <div role="radiogroup" aria-label="Dia de origem" data-origem-copia className="flex flex-wrap gap-2">
            {DIAS.map(({ dia, rotulo }) => (
              <button
                key={dia}
                type="button"
                role="radio"
                aria-checked={origem === dia}
                onClick={() => aoMudar({ origem: dia, destinos: destinos.filter((item) => item !== dia) })}
                className={`inline-flex min-h-10 items-center rounded-full border px-3 text-sm ${origem === dia ? "border-marca bg-marca-suave font-medium text-marca" : "border-borda bg-superficie text-conteudo"}`}
              >
                {rotulo}
              </button>
            ))}
          </div>
          <p className="text-sm text-conteudo-suave">{resumoDoDia(faixas)}</p>
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <legend className="text-sm font-medium text-conteudo">Para</legend>
            <div className="flex gap-1">
              <Botao aparencia="discreto" data-atalho-dias-uteis onClick={() => aoMudar({ origem, destinos: destinosDaCopia(copiando.origem).diasUteis })} className="!px-2 text-xs">
                Dias úteis
              </Botao>
              <Botao aparencia="discreto" data-atalho-todos onClick={() => aoMudar({ origem, destinos: destinosDaCopia(copiando.origem).todos })} className="!px-2 text-xs">
                Todos os outros
              </Botao>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {destinosDaCopia(origem).todos.map((destino) => (
              <label key={destino} data-destino={destino} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-jaa-compacto border border-borda px-3 text-sm">
                <input
                  type="checkbox"
                  checked={destinos.includes(destino)}
                  onChange={(evento) => aoMudar({ origem, destinos: evento.target.checked ? [...destinos, destino] : destinos.filter((item) => item !== destino) })}
                  className="h-5 w-5 shrink-0 accent-[var(--cor-marca)] sm:h-4 sm:w-4"
                />
                <span className="min-w-0">
                  <span className="block font-medium text-conteudo">{rotuloDia(destino)}</span>
                  <span className="block truncate text-xs text-conteudo-suave">Agora: {resumoDoDia(grade[destino] ?? [])}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {erroOrigem && (
          <p role="alert" className="text-xs text-perigo">
            Corrija {rotuloDia(origem).toLowerCase()} antes de copiar: {erroOrigem.toLowerCase()}.
          </p>
        )}
        <p className="text-xs text-conteudo-suave">Todos os períodos de {rotuloDia(origem).toLowerCase()} são copiados. Dias não marcados não mudam.</p>
      </div>
    </Janela>
  );
}
