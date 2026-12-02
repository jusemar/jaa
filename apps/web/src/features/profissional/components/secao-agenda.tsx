"use client";

import {
  LEMBRETES_AGENDAMENTO_MINUTOS,
  LIMITES_AGENDA,
  OPCOES_ALTERACAO_CLIENTE_MINUTOS,
  OPCOES_ANTECEDENCIA_MINUTOS,
  OPCOES_INTERVALO_MINUTOS,
  OPCOES_JANELA_DIAS,
  OPCOES_PASSO_HORARIOS_MINUTOS,
  descreverBloqueio,
  formatarDuracaoMinutos,
  rotuloAlteracaoCliente,
  rotuloAntecedencia,
  rotuloIntervalo,
  textoJanelaAgendamento,
  rotuloLembrete,
  type AgendaDaIdentidade,
  type ConfiguracaoAgendaEntrada,
  type LembreteAgendamentoMinutos,
  type RespostaAgendaDaIdentidade,
} from "@jaa/contratos";
import { useState, type ReactNode } from "react";
import { IconeCheck, IconeLixeira } from "@/components/ui/icones";
import { Aviso, Botao, BotaoIcone, Cartao, CampoSelecao, CampoTexto, Secao } from "@/components/ui/primitivos";
import { adicionarBloqueio, removerBloqueio, salvarFusoDaAgenda, salvarRegrasDaAgenda } from "@/features/agenda/lib/api-agenda";
import { RASCUNHO_BLOQUEIO_VAZIO, entradaDoBloqueio, opcoesComAtual, opcoesFuso, rotuloJanela, type RascunhoBloqueio } from "../lib/agenda-profissional";
import { resumoHorarios } from "../lib/apresentacao-perfil-profissional";
import type { ResultadoApi } from "@/lib/api";
import type { OpcoesAplicar } from "./tipos";

/*
 * CONFIGURAÇÃO DA AGENDA — as condições para receber agendamentos, em peças que a área Agenda mostra
 * uma por vez (Regras, Bloqueios, Lembretes). Os HORÁRIOS DE ATENDIMENTO não moram aqui: são de cada
 * atividade (aba Atividades); daqui só se vê o resumo e o caminho até lá. Tudo pela agenda da
 * identidade (`/agenda/...`) — a mesma com ou sem Perfil Profissional. Nada disso é mostrado a clientes.
 */

export interface PropsAgenda {
  agenda: AgendaDaIdentidade;
  // Devolve a agenda nova (ou null se recusada) — serve onde se espera `AplicarMutacao`.
  aplicar: (requisicao: Promise<ResultadoApi<RespostaAgendaDaIdentidade>>, opcoes?: OpcoesAplicar) => Promise<AgendaDaIdentidade | null>;
  // Chave da ação em andamento (null = nenhuma).
  pendente: string | null;
}

/** Regras de agendamento (e o fuso em que horários e bloqueios valem), com o resumo dos horários. */
export function SecaoRegrasAgenda({ agenda, aplicar, pendente, aoIrParaAtividades }: PropsAgenda & { aoIrParaAtividades?: (() => void) | undefined }) {
  const salvarRegra = (entrada: ConfiguracaoAgendaEntrada) => void aplicar(salvarRegrasDaAgenda(entrada), { sucesso: "Agenda salva", chave: "agenda-regras" });

  return (
    <div className="flex flex-col gap-6">
      <Aviso>Estas regras valem para os serviços que os clientes podem agendar. Os dias e horários em que você atende ficam em cada categoria, na aba Serviços.</Aviso>

      <Secao titulo="Horários de atendimento" descricao="Quando você atende em cada categoria de serviços. A agenda só oferece horários dentro deles.">
        <Cartao className="flex flex-col gap-3 p-4">
          {agenda.atividades.length === 0 && <p className="text-sm text-conteudo-suave">Cadastre um serviço para definir seus horários.</p>}
          {agenda.atividades.map((atividade) => (
            <div key={atividade.id} className="flex flex-col gap-0.5">
              <span className="text-sm font-bold text-conteudo">{atividade.nome}</span>
              <span className="text-sm text-conteudo-suave">{resumoHorarios(atividade.periodos).join(" · ")}</span>
            </div>
          ))}
          {aoIrParaAtividades && (
            <div>
              <Botao aparencia="secundario" onClick={aoIrParaAtividades}>
                Alterar horários
              </Botao>
            </div>
          )}
          <CampoSelecao
            id="agenda-fuso"
            rotulo="Fuso horário"
            dica="Seus horários e bloqueios valem neste fuso."
            value={agenda.fusoHorario}
            disabled={pendente !== null}
            onChange={(evento) => void aplicar(salvarFusoDaAgenda(evento.target.value), { sucesso: "Fuso salvo", chave: "agenda-fuso" })}
          >
            {opcoesFuso(agenda.fusoHorario).map((item) => (
              <option key={item.fuso} value={item.fuso}>
                {item.rotulo}
              </option>
            ))}
          </CampoSelecao>
        </Cartao>
      </Secao>

      {/* Três intenções diferentes, cada uma com o seu título: quando marcar, como os horários se
          organizam e até quando o cliente muda. Cada escolha salva na hora, como antes. */}
      <Secao titulo="Regras de agendamento">
        <Cartao className="flex flex-col divide-y divide-borda">
          <GrupoRegras titulo="Quando podem agendar" descricao="Limites para o cliente marcar pelo Jaaa.">
            <div className="grid gap-4 sm:grid-cols-2">
              <CampoSelecao
                id="agenda-antecedencia"
                rotulo="Antecedência mínima"
                dica="Com quanto tempo antes o cliente precisa marcar."
                value={agenda.antecedenciaMinimaMinutos}
                disabled={pendente !== null}
                onChange={(evento) => salvarRegra({ antecedenciaMinimaMinutos: Number(evento.target.value) })}
              >
                {opcoesComAtual(OPCOES_ANTECEDENCIA_MINUTOS, agenda.antecedenciaMinimaMinutos).map((minutos) => (
                  <option key={minutos} value={minutos}>
                    {rotuloAntecedencia(minutos)}
                  </option>
                ))}
              </CampoSelecao>
              <CampoSelecao
                id="agenda-janela"
                rotulo="Aceitar marcação até"
                dica={`O cliente pode escolher ${textoJanelaAgendamento(agenda.janelaMaximaDias)}.`}
                value={agenda.janelaMaximaDias}
                disabled={pendente !== null}
                onChange={(evento) => salvarRegra({ janelaMaximaDias: Number(evento.target.value) })}
              >
                {opcoesComAtual(OPCOES_JANELA_DIAS, agenda.janelaMaximaDias).map((dias) => (
                  <option key={dias} value={dias}>
                    {rotuloJanela(dias)} à frente
                  </option>
                ))}
              </CampoSelecao>
            </div>
          </GrupoRegras>

          <GrupoRegras titulo="Organização dos horários" descricao="Duas coisas diferentes: quando um atendimento pode começar e a folga depois dele.">
            <div className="grid gap-5 sm:grid-cols-2">
              {/* Os INÍCIOS oferecidos (08:00, 08:30…), não a duração nem o intervalo depois do atendimento. */}
              <fieldset className="flex flex-col gap-2" disabled={pendente !== null}>
                <legend className="mb-1 text-sm font-medium text-conteudo">Horários de início</legend>
                <div className="grid grid-cols-3 gap-1 rounded-jaa-compacto border border-borda bg-superficie-suave p-1">
                  {OPCOES_PASSO_HORARIOS_MINUTOS.map((minutos) => (
                    <label key={minutos} className="relative">
                      <input
                        type="radio"
                        name="agenda-passo-horarios"
                        value={minutos}
                        checked={agenda.passoHorariosMinutos === minutos}
                        onChange={() => salvarRegra({ passoHorariosMinutos: minutos })}
                        className="peer sr-only"
                      />
                      <span className="flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-jaa-compacto px-2 text-sm font-medium text-conteudo peer-checked:bg-marca-forte peer-checked:font-bold peer-checked:text-marca-conteudo peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-conteudo peer-disabled:cursor-not-allowed peer-disabled:opacity-60 sm:min-h-10">
                        {agenda.passoHorariosMinutos === minutos && <IconeCheck className="h-4 w-4" aria-hidden="true" />}
                        {formatarDuracaoMinutos(minutos)}
                      </span>
                    </label>
                  ))}
                </div>
                <p className="text-sm text-conteudo-suave">Define de quanto em quanto tempo podem começar novos atendimentos, contando do início do seu expediente.</p>
              </fieldset>
              <CampoSelecao
                id="agenda-intervalo"
                rotulo="Intervalo entre atendimentos"
                dica="Tempo livre entre o fim de um atendimento e o início do próximo."
                value={agenda.intervaloMinutos}
                disabled={pendente !== null}
                onChange={(evento) => salvarRegra({ intervaloMinutos: Number(evento.target.value) })}
              >
                {opcoesComAtual(OPCOES_INTERVALO_MINUTOS, agenda.intervaloMinutos).map((minutos) => (
                  <option key={minutos} value={minutos}>
                    {rotuloIntervalo(minutos)}
                  </option>
                ))}
              </CampoSelecao>
            </div>
          </GrupoRegras>

          {/* Outra coisa que a antecedência para MARCAR: até quando o cliente muda o que já marcou. */}
          <GrupoRegras titulo="Cancelamento e reagendamento" descricao="Até quando o cliente muda o que já marcou.">
            <div className="sm:max-w-[calc(50%-0.625rem)]">
              <CampoSelecao
                id="agenda-alteracao-cliente"
                rotulo="Cliente pode cancelar ou reagendar"
                dica="Depois desse prazo, o cliente não cancela nem reagenda pelo Jaaa. Vale para novos agendamentos."
                value={agenda.antecedenciaAlteracaoClienteMinutos}
                disabled={pendente !== null}
                onChange={(evento) => salvarRegra({ antecedenciaAlteracaoClienteMinutos: Number(evento.target.value) })}
              >
                {opcoesComAtual(OPCOES_ALTERACAO_CLIENTE_MINUTOS, agenda.antecedenciaAlteracaoClienteMinutos).map((minutos) => (
                  <option key={minutos} value={minutos}>
                    {rotuloAlteracaoCliente(minutos)}
                  </option>
                ))}
              </CampoSelecao>
            </div>
          </GrupoRegras>
        </Cartao>
      </Secao>
    </div>
  );
}

/** Lembretes do Jaaa para o CLIENTE antes do atendimento (nunca uma mensagem sua na conversa). */
export function SecaoLembretesAgenda({ agenda, aplicar, pendente }: PropsAgenda) {
  const salvarRegra = (entrada: ConfiguracaoAgendaEntrada) => void aplicar(salvarRegrasDaAgenda(entrada), { sucesso: "Agenda salva", chave: "agenda-regras" });
  return (
      <Secao titulo="Lembretes" descricao="O Jaaa lembra o cliente do atendimento. Você recebe só os avisos de novos agendamentos, remarcações e cancelamentos.">
        <Cartao>
          <fieldset className="flex flex-col gap-1 p-4">
            <legend className="sr-only">Lembretes para o cliente</legend>
            {LEMBRETES_AGENDAMENTO_MINUTOS.map((minutos) => {
              const ligado = agenda.lembretesMinutos.includes(minutos);
              const lembretes = agenda.lembretesMinutos.filter((valor): valor is LembreteAgendamentoMinutos => LEMBRETES_AGENDAMENTO_MINUTOS.some((opcao) => opcao === valor));
              return (
                <label key={minutos} className="flex min-h-11 items-center gap-3 text-sm text-conteudo">
                  <input
                    type="checkbox"
                    data-lembrete={minutos}
                    checked={ligado}
                    disabled={pendente !== null}
                    onChange={() => salvarRegra({ lembretesMinutos: ligado ? lembretes.filter((valor) => valor !== minutos) : [...lembretes, minutos] })}
                    className="h-5 w-5"
                  />
                  {rotuloLembrete(minutos)}
                </label>
              );
            })}
          </fieldset>
        </Cartao>
      </Secao>
  );
}

/** Bloqueios e folgas: dia inteiro, vários dias (férias) ou só um horário, com motivo que só você vê. */
export function SecaoBloqueios({ agenda, aplicar, pendente }: PropsAgenda) {
  const { bloqueios } = agenda;
  const [rascunho, setRascunho] = useState<RascunhoBloqueio>(RASCUNHO_BLOQUEIO_VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const cheio = bloqueios.length >= LIMITES_AGENDA.maximoBloqueiosFuturos;
  const mudar = (campo: keyof RascunhoBloqueio) => (evento: { target: { value: string } }) => {
    setRascunho({ ...rascunho, [campo]: evento.target.value });
    setErro(null);
  };

  async function bloquear() {
    const lido = entradaDoBloqueio(rascunho);
    if (!lido.ok) {
      setErro(lido.erro);
      return;
    }
    if (await aplicar(adicionarBloqueio(lido.entrada), { sucesso: "Bloqueio salvo", chave: "agenda-bloquear" })) setRascunho({ ...RASCUNHO_BLOQUEIO_VAZIO, tipo: rascunho.tipo });
  }

  return (
    <Secao titulo="Bloqueios e folgas" descricao="Datas em que você não atende, sem mudar seus horários semanais.">
      {bloqueios.length === 0 ? (
        <p className="text-sm text-conteudo-suave">Nenhum bloqueio de hoje em diante.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-borda rounded-jaa-compacto border border-borda" aria-label="Seus bloqueios">
          {bloqueios.map((bloqueio) => (
            <li key={bloqueio.id} data-bloqueio-agenda className="flex items-center justify-between gap-2 p-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-medium text-conteudo">{descreverBloqueio(bloqueio)}</span>
                {bloqueio.motivo && <span className="text-sm text-conteudo-suave [overflow-wrap:anywhere]">{bloqueio.motivo}</span>}
              </div>
              <BotaoIcone
                aria-label={`Remover bloqueio de ${descreverBloqueio(bloqueio)}`}
                title="Remover"
                disabled={pendente !== null}
                onClick={() => void aplicar(removerBloqueio(bloqueio.id), { sucesso: "Bloqueio removido", chave: `agenda-remover-${bloqueio.id}` })}
              >
                <IconeLixeira className="h-4 w-4" />
              </BotaoIcone>
            </li>
          ))}
        </ul>
      )}

      {cheio ? (
        <p className="text-sm text-conteudo-suave">Você chegou ao máximo de {LIMITES_AGENDA.maximoBloqueiosFuturos} bloqueios. Remova um para incluir outro.</p>
      ) : (
        <Cartao>
          <form
            aria-label="Novo bloqueio"
            className="flex flex-col gap-3 p-4"
            onSubmit={(evento) => {
              evento.preventDefault();
              void bloquear();
            }}
          >
            <p className="text-sm font-bold text-conteudo">Novo bloqueio</p>
            <div role="radiogroup" aria-label="O que bloquear" className="flex flex-wrap gap-2">
              {(
                [
                  ["dia", "Dia inteiro"],
                  ["horario", "Só um horário"],
                ] as const
              ).map(([tipo, rotulo]) => (
                <button
                  key={tipo}
                  type="button"
                  role="radio"
                  aria-checked={rascunho.tipo === tipo}
                  onClick={() => {
                    setRascunho({ ...rascunho, tipo });
                    setErro(null);
                  }}
                  className={`inline-flex min-h-11 items-center rounded-full border px-3 text-sm font-medium sm:min-h-9 ${
                    rascunho.tipo === tipo ? "border-marca bg-marca-suave text-marca" : "border-borda bg-superficie text-conteudo-suave hover:text-conteudo"
                  }`}
                >
                  {rotulo}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <CampoTexto id="bloqueio-data" type="date" rotulo={rascunho.tipo === "dia" ? "De" : "Data"} value={rascunho.dataInicio} onChange={mudar("dataInicio")} />
              {rascunho.tipo === "dia" ? (
                <CampoTexto id="bloqueio-ate" type="date" rotulo="Até (opcional)" dica="Para vários dias seguidos, como férias." min={rascunho.dataInicio || undefined} value={rascunho.dataFim} onChange={mudar("dataFim")} />
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <CampoTexto id="bloqueio-inicio" type="time" rotulo="Das" value={rascunho.horaInicio} onChange={mudar("horaInicio")} />
                  <CampoTexto id="bloqueio-fim" type="time" rotulo="Até" value={rascunho.horaFim} onChange={mudar("horaFim")} />
                </div>
              )}
            </div>
            <CampoTexto id="bloqueio-motivo" rotulo="Motivo (opcional, só você vê)" placeholder="Ex.: consulta médica" maxLength={LIMITES_AGENDA.motivoMaximo} value={rascunho.motivo} onChange={mudar("motivo")} />
            {erro && (
              <p role="alert" className="text-xs text-perigo">
                {erro}
              </p>
            )}
            <div>
              <Botao type="submit" carregando={pendente === "agenda-bloquear"} disabled={pendente !== null}>
                Bloquear
              </Botao>
            </div>
          </form>
        </Cartao>
      )}
    </Secao>
  );
}

/** Um grupo das regras: título, explicação curta e os controles, com respiro entre os grupos. */
function GrupoRegras({ titulo, descricao, children }: { titulo: string; descricao: string; children: ReactNode }) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-base font-bold text-conteudo">{titulo}</h3>
        <p className="text-sm text-conteudo-suave">{descricao}</p>
      </div>
      {children}
    </section>
  );
}
