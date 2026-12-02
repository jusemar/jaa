"use client";

import { useRef } from "react";
import { Aviso, Carregando } from "@/components/ui/primitivos";
import { useContratarServico, type PrestadorDaConversa } from "../hooks/use-contratar-servico";
import { QUALQUER, cardsDoCarrossel } from "../lib/contratar-servico";
import { CarrosselDeProfissionais } from "./contratar/carrossel-de-profissionais";
import { FaixaDeDias } from "./contratar/faixa-de-dias";
import { FilaDeHoje } from "./contratar/fila-de-hoje";
import { HorariosPorPeriodo } from "./contratar/horarios-por-periodo";
import { ListaDeServicos } from "./contratar/lista-de-servicos";
import { Etapa } from "./contratar/partes";
import { AgendamentoConfirmado, ResumoDoAgendamento } from "./contratar/resumo-do-agendamento";

export type { PrestadorDaConversa } from "../hooks/use-contratar-servico";

/**
 * CONTRATAR UM SERVIÇO, no centro da conversa (o cabeçalho é o da própria conversa: nada duplicado). Com espaço,
 * DUAS COLUNAS — serviços à esquerda (pesquisa e rolagem própria), profissionais, dia, horários e resumo à direita;
 * sem espaço, uma coluna em sequência natural. Quem decide é a largura da ÁREA (`@container`, a partir de 46rem),
 * não a da janela.
 */
export function ContratarServico({ prestador, aoVoltar }: { prestador: PrestadorDaConversa; aoVoltar: () => void }) {
  const fluxo = useContratarServico(prestador);
  const area = useRef<HTMLElement>(null);
  const agendamento = useRef<HTMLDivElement>(null);
  const { servico, escolha, horario, data } = fluxo;
  const cards = servico ? cardsDoCarrossel(servico) : [];
  const profissionalEspecifico = Boolean(servico && escolha && escolha !== QUALQUER);

  function escolherServico(id: string) {
    fluxo.escolherServico(id);
    // Numa coluna só, o próximo passo fica logo abaixo da lista: leva o cliente até ele.
    if (area.current && area.current.clientWidth < 736) requestAnimationFrame(() => agendamento.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  return (
    <section ref={area} aria-label={`Agendar com ${prestador.nomeExibicao}`} data-contratar-servico className="painel-entrando @container flex min-h-0 flex-1 flex-col bg-superficie">
      <div className="min-h-0 flex-1 overflow-y-auto @min-[46rem]:overflow-hidden">
        {!fluxo.carregado && (
          <div className="p-6">
            <Carregando texto="Carregando serviços…" />
          </div>
        )}
        {fluxo.carregado && fluxo.servicos.length === 0 && (
          <div className="p-6">
            <Aviso>{prestador.nomeExibicao} não tem serviços para agendar no momento.</Aviso>
          </div>
        )}
        {fluxo.confirmado && (
          <div className="p-6">
            <AgendamentoConfirmado agendamento={fluxo.confirmado} aoVoltar={aoVoltar} />
          </div>
        )}

        {!fluxo.confirmado && fluxo.servicos.length > 0 && (
          <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-7 px-4 py-5 @min-[46rem]:h-full @min-[46rem]:grid-cols-[minmax(16rem,0.85fr)_minmax(0,1.15fr)] @min-[46rem]:gap-0 @min-[46rem]:p-0">
            <div data-coluna-servicos className="@min-[46rem]:min-h-0 @min-[46rem]:overflow-y-auto @min-[46rem]:border-r @min-[46rem]:border-borda @min-[46rem]:px-5 @min-[46rem]:py-5">
              <Etapa titulo="O que vamos fazer hoje?" auxiliar="Escolha seu serviço.">
                <ListaDeServicos servicos={fluxo.servicos} escolhido={servico?.servicoId ?? null} aoEscolher={escolherServico} />
              </Etapa>
            </div>

            {/*
              Coluna do agendamento: os passos rolam por conta própria e o RESUMO é um rodapé da coluna (duas colunas),
              fora da área que rola — nunca cobre horários. Numa coluna, ele vem no fim, em sequência.
            */}
            <div ref={agendamento} data-coluna-agendamento className="flex scroll-mt-2 flex-col @min-[46rem]:min-h-0">
              <div className="flex flex-col gap-6 @min-[46rem]:min-h-0 @min-[46rem]:flex-1 @min-[46rem]:overflow-y-auto @min-[46rem]:px-6 @min-[46rem]:py-5">
                {!servico && <p className="hidden text-sm text-conteudo-suave @min-[46rem]:block">Escolha um serviço para ver os profissionais e os horários.</p>}

                {servico && cards.length > 0 && (
                  <Etapa titulo="Com quem deseja agendar?">
                    <CarrosselDeProfissionais cards={cards} escolhido={escolha} aoEscolher={fluxo.escolherProfissional} />
                  </Etapa>
                )}

                {servico && escolha && fluxo.janela && (
                  <Etapa titulo="Escolha o dia">
                    <FaixaDeDias dias={fluxo.faixa} comHorario={fluxo.diasComHorario} selecionado={data} diaSoParaFila={fluxo.diaSoParaFila} aoEscolher={fluxo.escolherDia} />
                  </Etapa>
                )}

                {fluxo.aviso && <Aviso tom="atencao">{fluxo.aviso}</Aviso>}

                {servico && escolha && data && fluxo.filaVisivel && <FilaDeHoje naFila={fluxo.naFila} enviando={fluxo.enviando} aoEntrar={() => void fluxo.entrarNaFilaDeHoje()} />}

                {servico && escolha && data && !fluxo.filaVisivel && (
                  <Etapa titulo="Horários disponíveis">
                    {fluxo.listaHorarios === null && <Carregando texto="Consultando horários…" />}
                    {fluxo.listaHorarios?.length === 0 && <p className="text-sm text-conteudo-suave">Sem horários neste dia. Escolha outro dia.</p>}
                    {fluxo.listaHorarios && fluxo.listaHorarios.length > 0 && <HorariosPorPeriodo key={`${servico.servicoId}|${escolha}|${data}`} horarios={fluxo.listaHorarios} escolhido={horario} escolha={escolha} aoEscolher={fluxo.escolherHorario} />}
                  </Etapa>
                )}
              </div>

              {servico && horario && data && (
                <div className="mt-6 border-t border-borda pt-3 @min-[46rem]:mt-0 @min-[46rem]:shrink-0 @min-[46rem]:px-6 @min-[46rem]:pb-3">
                  <ResumoDoAgendamento servico={servico} horario={horario} data={data} profissionalEspecifico={profissionalEspecifico} enviando={fluxo.enviando} aoConfirmar={(extras) => void fluxo.confirmar(extras)} />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
