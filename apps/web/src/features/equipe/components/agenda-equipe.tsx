"use client";

import { ROTULO_STATUS_AGENDAMENTO, dataLocalDoInstante, somarDias, type AgendaEquipe } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { IconeSeta, IconeVoltar } from "@/components/ui/icones";
import { Aviso, Botao, Carregando, CampoSelecao, EstadoVazio } from "@/components/ui/primitivos";
import { FolhaAgendamento } from "@/features/agendamentos/components/area-agendamentos";
import { avisar } from "@/components/ui/avisos";
import { mudarAgendamento } from "@/features/agendamentos/lib/api-agendamentos";
import { AcaoRapida } from "@/features/atendimentos/components/acao-rapida";
import { FluxoEncaixe, FluxoImprevisto } from "@/features/atendimentos/components/ferramentas-do-dia";
import { executarAcaoPrincipal } from "@/features/atendimentos/components/operacao-do-atendimento";
import { AVISO_DA_ACAO, ROTULO_ACAO_PRINCIPAL, acaoPrincipal, rotuloEtapa, textoAtraso, type AcaoPrincipal } from "@/features/atendimentos/lib/apresentacao-atendimento";
import { agendaDaEquipe } from "../lib/api-equipe";
import { datasDaVisao, faixaDoItem, gradeDoDia, itensDoDia, rotuloDiaCurto } from "../lib/equipe";

/**
 * AGENDA DA EQUIPE: dia ou semana, todos os profissionais ou um só. Os atendimentos DESTA empresa aparecem
 * com cliente, serviço e status (tocar abre o detalhe com as ações da empresa); o resto do tempo ocupado de
 * cada profissional chega do servidor só como "Indisponível" — sem nada sobre o quê, onde ou com quem.
 */
export function AgendaDaEquipe({ empresaId, empresaIdentidadeId, fusoPadrao, aoAgendarCliente }: { empresaId: string; empresaIdentidadeId: string; fusoPadrao: string; aoAgendarCliente: () => void }) {
  const [visao, setVisao] = useState<1 | 7>(1);
  const [de, setDe] = useState(() => dataLocalDoInstante(new Date(), fusoPadrao));
  const [vinculoId, setVinculoId] = useState<string | null>(null);
  const [agenda, setAgenda] = useState<AgendaEquipe | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [profissionais, setProfissionais] = useState<Array<{ vinculoId: string; nome: string }>>([]);
  const [encaixando, setEncaixando] = useState(false);
  const [imprevisto, setImprevisto] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const buscar = useCallback(() => agendaDaEquipe(empresaId, de, visao, vinculoId), [empresaId, de, visao, vinculoId]);
  const adotar = useCallback(
    (resposta: Awaited<ReturnType<typeof buscar>>) => {
      if (!resposta.ok) return setErro(resposta.mensagem);
      setErro(null);
      setAgenda(resposta.dados);
      // O filtro lembra quem já apareceu (filtrar por um não some com os outros da lista).
      if (!vinculoId) setProfissionais(resposta.dados.profissionais.map((pessoa) => ({ vinculoId: pessoa.vinculoId, nome: pessoa.profissional.nomeExibicao })));
    },
    [vinculoId],
  );
  const carregar = useCallback(async () => adotar(await buscar()), [buscar, adotar]);

  useEffect(() => {
    let ativo = true;
    const ler = () =>
      void buscar().then((resposta) => {
        if (ativo) adotar(resposta);
      });
    ler();
    // Chegou, atrasou: o dia muda sem que esta tela peça. Relido enquanto ela está à vista.
    const relogio = setInterval(() => {
      if (document.visibilityState === "visible") ler();
    }, 30_000);
    return () => {
      ativo = false;
      clearInterval(relogio);
    };
  }, [buscar, adotar]);

  async function agir(id: string, acao: AcaoPrincipal) {
    setOcupado(id);
    const resposta = await executarAcaoPrincipal(acao, "empresa", id, () => mudarAgendamento("empresa", id, "concluir"));
    setOcupado(null);
    if (!resposta.ok) return avisar.erro(resposta.mensagem);
    avisar.sucesso(AVISO_DA_ACAO[acao]);
    void carregar();
  }

  const datas = datasDaVisao(de, visao);

  return (
    <div data-agenda-equipe data-visao={visao === 1 ? "dia" : "semana"} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-2">
        <div role="group" aria-label="Visão" className="flex rounded-jaa-compacto border border-borda p-0.5">
          {([1, 7] as const).map((opcao) => (
            <button
              key={opcao}
              type="button"
              aria-pressed={visao === opcao}
              data-visao-opcao={opcao === 1 ? "dia" : "semana"}
              onClick={() => setVisao(opcao)}
              className={`min-h-10 rounded-jaa-compacto px-3 text-sm font-medium ${visao === opcao ? "bg-marca text-marca-conteudo" : "text-conteudo-suave"}`}
            >
              {opcao === 1 ? "Dia" : "Semana"}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Anterior" onClick={() => setDe((atual) => somarDias(atual, -visao))} className="flex h-11 w-11 items-center justify-center rounded-jaa-compacto border border-borda hover:bg-realce">
            <IconeVoltar className="h-4 w-4" />
          </button>
          <span className="min-w-28 text-center text-sm font-semibold text-conteudo">{visao === 1 ? rotuloDiaCurto(de) : `${rotuloDiaCurto(de)} – ${rotuloDiaCurto(somarDias(de, 6))}`}</span>
          <button type="button" aria-label="Próximo" onClick={() => setDe((atual) => somarDias(atual, visao))} className="flex h-11 w-11 items-center justify-center rounded-jaa-compacto border border-borda hover:bg-realce">
            <IconeSeta className="h-4 w-4" />
          </button>
        </div>
        {profissionais.length > 1 && (
          <div className="min-w-44 flex-1 sm:flex-none">
            <CampoSelecao id="filtro-profissional" rotulo="Profissional" value={vinculoId ?? ""} onChange={(evento) => setVinculoId(evento.target.value || null)}>
              <option value="">Todos</option>
              {profissionais.map((pessoa) => (
                <option key={pessoa.vinculoId} value={pessoa.vinculoId}>
                  {pessoa.nome}
                </option>
              ))}
            </CampoSelecao>
          </div>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          <Botao aparencia="discreto" data-imprevisto onClick={() => setImprevisto(true)}>
            Imprevisto
          </Botao>
          <Botao aparencia="secundario" data-encaixar onClick={() => setEncaixando(true)}>
            Encaixar
          </Botao>
          <Botao data-agendar-cliente-equipe onClick={aoAgendarCliente}>
            Agendar cliente
          </Botao>
        </div>
      </div>

      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!agenda && !erro && <Carregando texto="Carregando agenda da equipe…" />}
      {agenda && agenda.profissionais.length === 0 && <EstadoVazio titulo="Nenhum profissional ativo" descricao="Convide profissionais em “Profissionais”. Quando um vínculo for aceito, a agenda dele aparece aqui." />}

      {agenda && agenda.profissionais.length > 0 && (
        <div className={`grid gap-3 ${visao === 1 ? "md:grid-cols-2 xl:grid-cols-3" : ""}`}>
          {agenda.profissionais.map((pessoa) => (
            <section key={pessoa.vinculoId} data-profissional-agenda={pessoa.vinculoId} aria-label={pessoa.profissional.nomeExibicao} className="flex min-w-0 flex-col gap-2 rounded-jaa border border-borda bg-superficie p-3">
              <header className="flex items-baseline justify-between gap-2">
                <h3 className="font-bold text-conteudo [overflow-wrap:anywhere]">{pessoa.profissional.nomeExibicao}</h3>
                {pessoa.status !== "ativo" && <span className="text-xs text-conteudo-suave">Vínculo encerrado</span>}
                {pessoa.atrasoMinutos ? <span data-atraso-profissional className="text-xs font-medium text-aviso">{textoAtraso(pessoa.atrasoMinutos, "empresa")}</span> : null}
              </header>
              <div className={visao === 7 ? "grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7" : "flex flex-col gap-2"}>
                {datas.map((data) => {
                  const itens = itensDoDia(pessoa, data, agenda.fusoHorario);
                  const grade = gradeDoDia(pessoa.periodos, data);
                  return (
                    <div key={data} className="flex min-w-0 flex-col gap-1">
                      {visao === 7 && <p className="text-xs font-semibold text-conteudo-suave">{rotuloDiaCurto(data)}</p>}
                      <p className="text-xs text-conteudo-suave">{grade ? `Atende ${grade}` : "Não atende pela empresa"}</p>
                      {itens.length === 0 && <p className="text-xs text-conteudo-suave">—</p>}
                      <ul className="flex flex-col gap-1">
                        {itens.map((item, indice) =>
                          item.tipo === "agendamento" ? (
                            <li key={item.agendamento.id} className="flex flex-col gap-1">
                              <button
                                type="button"
                                data-agendamento-equipe={item.agendamento.id}
                                onClick={() => setAberto(item.agendamento.id)}
                                className={`flex w-full flex-col rounded-jaa-compacto border-l-4 px-2 py-1.5 text-left text-xs hover:bg-realce ${item.agendamento.status === "cancelado" ? "border-borda bg-superficie-suave text-conteudo-suave line-through" : "border-marca bg-marca-suave text-marca-suave-conteudo"}`}
                              >
                                <span className="font-semibold">{faixaDoItem(item, agenda.fusoHorario)}</span>
                                <span className="[overflow-wrap:anywhere]">
                                  {item.agendamento.servico.nome} · {item.agendamento.cliente.nomeExibicao}
                                </span>
                                {item.agendamento.status !== "confirmado" && <span>{ROTULO_STATUS_AGENDAMENTO[item.agendamento.status]}</span>}
                                {rotuloEtapa(item.agendamento.operacao?.etapa, "empresa") && <span data-etapa-agenda className="font-semibold">{rotuloEtapa(item.agendamento.operacao?.etapa, "empresa")}</span>}
                              </button>
                              {acaoPrincipal(item.agendamento) && (
                                <AcaoRapida rotulo={ROTULO_ACAO_PRINCIPAL[acaoPrincipal(item.agendamento) as AcaoPrincipal]} ocupado={ocupado === item.agendamento.id} aoTocar={() => void agir(item.agendamento.id, acaoPrincipal(item.agendamento) as AcaoPrincipal)} />
                              )}
                            </li>
                          ) : (
                            <li key={`ocupado-${indice}`} data-indisponivel className="rounded-jaa-compacto bg-superficie-suave px-2 py-1.5 text-xs text-conteudo-suave">
                              <span className="font-semibold">{faixaDoItem(item, agenda.fusoHorario)}</span> · Indisponível
                            </li>
                          ),
                        )}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
      {aberto && <FolhaAgendamento papel="empresa" agendamentoId={aberto} aoFechar={() => setAberto(null)} aoMudar={() => void carregar()} />}
      {encaixando && <FluxoEncaixe porta="equipe" empresaIdentidadeId={empresaIdentidadeId} euIdentidadeId={empresaIdentidadeId} aoFechar={() => setEncaixando(false)} aoCriar={() => void carregar()} />}
      {imprevisto && (
        <FluxoImprevisto
          porta="equipe"
          hoje={dataLocalDoInstante(new Date(), fusoPadrao)}
          profissionais={profissionais}
          aoFechar={() => {
            setImprevisto(false);
            void carregar();
          }}
          aoAbrirAgendamento={(id) => {
            setImprevisto(false);
            setAberto(id);
          }}
        />
      )}
    </div>
  );
}
