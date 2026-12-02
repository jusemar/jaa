"use client";

import { formatarDuracaoMinutos, type Agendamento, type DetalheAgendamento, type DisponibilidadeServico, type PapelNoAgendamento } from "@jaa/contratos";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { useAgendaAtualizada } from "@/features/agenda/hooks/use-agenda-atualizada";
import { SeloEstado } from "@/features/atendimentos/components/selo-estado";
import { useCallback, useEffect, useState } from "react";
import { avisar } from "@/components/ui/avisos";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { Folha } from "@/components/ui/folha";
import { FluxoAgendar } from "@/features/agendar/components/fluxo-agendar";
import { MinhasFilas } from "@/features/atendimentos/components/ferramentas-do-dia";
import { OperacaoDoAtendimento } from "@/features/atendimentos/components/operacao-do-atendimento";
import { rotuloEtapa } from "@/features/atendimentos/lib/apresentacao-atendimento";
import { FluxoAgendarEquipe } from "@/features/equipe/components/fluxo-agendar-equipe";
import { Aviso, Botao, Cartao, Carregando, EstadoVazio, Secao, Selo, CampoTexto } from "@/components/ui/primitivos";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { Calendario } from "@/features/agendar/components/calendario";
import { chaveDoMes, mesesDoCalendario, type DiasComHorario } from "@/features/agendar/lib/fluxo-agendar";
import { diasParaReagendar, horariosParaReagendar, listarAgendamentos, mudarAgendamento, obterAgendamento, reagendar, type AcaoDeMudanca } from "../lib/api-agendamentos";
import { formatarTelefoneClienteExterno } from "@jaa/contratos";
import { ROTULO_ACAO, ROTULO_STATUS_AGENDAMENTO, TOM_STATUS, descreverEvento, outraParte, quandoAgendamento, textoCancelamento, textoPrazoAlteracao } from "../lib/apresentacao-agendamentos";

type Situacao = "proximos" | "anteriores";

/**
 * AGENDAMENTOS de um LADO — os do cliente (em Perfil) ou os recebidos pelo profissional (na Agenda do
 * Perfil Profissional). Próximos e Anteriores; tocar abre o detalhe numa folha, com o histórico e só as
 * ações que o servidor diz serem possíveis agora (`acoes`): nada de botão para estado que não permite.
 */
export function AreaAgendamentos({ papel, titulo, descricao }: { papel: PapelNoAgendamento; titulo: string; descricao?: string }) {
  const [situacao, setSituacao] = useState<Situacao>("proximos");
  const [itens, setItens] = useState<Agendamento[] | null>(null);
  const [temMais, setTemMais] = useState(false);
  const [pagina, setPagina] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [abertoId, setAbertoId] = useState<string | null>(null);

  const carregar = useCallback(
    async (qual: Situacao, numero: number) => {
      const resposta = await listarAgendamentos(papel, qual, numero);
      if (!resposta.ok) {
        setErro(resposta.mensagem);
        return;
      }
      setErro(null);
      setItens((atuais) => (numero === 0 ? resposta.dados.itens : [...(atuais ?? []), ...resposta.dados.itens]));
      setTemMais(resposta.dados.temMais);
      setPagina(numero);
    },
    [papel],
  );

  useEffect(() => {
    let ativo = true;
    void listarAgendamentos(papel, situacao, 0).then((resposta) => {
      if (!ativo) return;
      if (!resposta.ok) return setErro(resposta.mensagem);
      setErro(null);
      setItens(resposta.dados.itens);
      setTemMais(resposta.dados.temMais);
      setPagina(0);
    });
    return () => {
      ativo = false;
    };
  }, [papel, situacao]);

  return (
    <Secao titulo={titulo} {...(descricao ? { descricao } : {})}>
      {papel === "cliente" && <MinhasFilas />}
      <div role="tablist" aria-label={titulo} className="flex gap-2">
        {(
          [
            ["proximos", "Próximos"],
            ["anteriores", "Anteriores"],
          ] as const
        ).map(([valor, rotulo]) => (
          <button
            key={valor}
            type="button"
            role="tab"
            aria-selected={situacao === valor}
            onClick={() => {
              setItens(null);
              setSituacao(valor);
            }}
            className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium sm:min-h-9 ${
              situacao === valor ? "border-marca bg-marca-suave text-marca" : "border-borda bg-superficie text-conteudo-suave hover:text-conteudo"
            }`}
          >
            {rotulo}
          </button>
        ))}
      </div>

      {erro && (
        <Aviso tom="erro">
          {erro}{" "}
          <button type="button" className="underline" onClick={() => void carregar(situacao, 0)}>
            Tentar de novo
          </button>
        </Aviso>
      )}
      {!erro && itens === null && <Carregando texto="Carregando agendamentos…" />}
      {itens?.length === 0 && (
        <EstadoVazio
          titulo={situacao === "proximos" ? "Nenhum agendamento próximo" : "Nada por aqui ainda"}
          descricao={situacao === "proximos" ? "Quando houver um horário marcado, ele aparece aqui." : "Agendamentos passados, cancelados ou concluídos aparecem aqui."}
        />
      )}
      {itens && itens.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={situacao === "proximos" ? "Próximos agendamentos" : "Agendamentos anteriores"}>
          {itens.map((agendamento) => (
            <li key={agendamento.id}>
              <button type="button" data-agendamento={agendamento.id} onClick={() => setAbertoId(agendamento.id)} className="block w-full text-left">
                <Cartao className="flex items-start justify-between gap-3 p-4 hover:bg-realce">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-bold text-conteudo">{agendamento.servico.nome}</span>
                    <span className="text-sm text-conteudo">{quandoAgendamento(agendamento)}</span>
                    <span className="truncate text-sm text-conteudo-suave">
                      {papel === "cliente" ? "com " : ""}
                      {outraParte(agendamento).nomeExibicao}
                    </span>
                    {rotuloEtapa(agendamento.operacao?.etapa, papel) && <span data-etapa-lista className="text-sm font-semibold text-marca">{rotuloEtapa(agendamento.operacao?.etapa, papel)}</span>}
                  </div>
                  <Selo tom={TOM_STATUS[agendamento.status]}>{ROTULO_STATUS_AGENDAMENTO[agendamento.status]}</Selo>
                </Cartao>
              </button>
            </li>
          ))}
        </ul>
      )}
      {temMais && (
        <div>
          <Botao aparencia="secundario" onClick={() => void carregar(situacao, pagina + 1)}>
            Ver mais
          </Botao>
        </div>
      )}

      {abertoId && (
        <FolhaAgendamento
          papel={papel}
          agendamentoId={abertoId}
          aoFechar={() => setAbertoId(null)}
          aoMudar={() => void carregar(situacao, 0)}
        />
      )}
    </Secao>
  );
}

export function FolhaAgendamento({
  papel,
  agendamentoId,
  aoFechar,
  aoMudar,
  fotoProfissionalUrl = null,
}: {
  papel: PapelNoAgendamento;
  agendamentoId: string;
  aoFechar: () => void;
  aoMudar: () => void;
  // A foto do profissional que quem abre já recebeu do servidor (Agenda da empresa); sem ela, as iniciais.
  fotoProfissionalUrl?: string | null;
}) {
  const [detalhe, setDetalhe] = useState<DetalheAgendamento | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState<AcaoDeMudanca | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [reagendando, setReagendando] = useState(false);
  const [retorno, setRetorno] = useState(false);
  const [motivo, setMotivo] = useState("");

  const [versao, setVersao] = useState(0);
  // O outro lado mudou ESTE atendimento (chegada, início, conclusão…): o detalhe aberto acompanha sem F5.
  useAgendaAtualizada((id) => {
    if (id === null || id === agendamentoId) setVersao((atual) => atual + 1);
  });

  useEffect(() => {
    let ativo = true;
    void obterAgendamento(papel, agendamentoId).then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) setDetalhe(resposta.dados);
      else setErro(resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [papel, agendamentoId, versao]);

  function adotar(novo: DetalheAgendamento, aviso: string) {
    setDetalhe(novo);
    setReagendando(false);
    avisar.sucesso(aviso);
    aoMudar();
  }

  async function mudar(acao: AcaoDeMudanca) {
    setOcupado(true);
    const resposta = await mudarAgendamento(papel, agendamentoId, acao, acao === "cancelar" && motivo.trim() ? { motivo: motivo.trim() } : undefined);
    setOcupado(false);
    setConfirmando(null);
    if (!resposta.ok) return avisar.erro(resposta.mensagem);
    adotar(resposta.dados, acao === "cancelar" ? "Agendamento cancelado" : acao === "concluir" ? "Marcado como concluído" : "Marcado como não compareceu");
  }

  const agendamento = detalhe?.agendamento;
  const outra = agendamento ? outraParte(agendamento) : null;

  return (
    <Folha
      rotulo="Agendamento"
      titulo={reagendando ? "Reagendar" : (agendamento?.servico.nome ?? "Agendamento")}
      aoFechar={aoFechar}
      {...(reagendando ? { aoVoltar: () => setReagendando(false), rotuloVoltar: "Voltar ao agendamento" } : {})}
    >
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!detalhe && !erro && <Carregando />}
      {agendamento && reagendando && <PassoReagendar papel={papel} agendamento={agendamento} aoReagendar={(novo) => adotar(novo, "Agendamento reagendado")} />}
      {agendamento && outra && !reagendando && (
        <div data-detalhe-agendamento className="flex flex-col gap-5 pb-2">
          <div className="flex flex-wrap items-center gap-2">
            {papel === "cliente" ? (
              <Selo tom={TOM_STATUS[agendamento.status]}>{rotuloEtapa(agendamento.operacao?.etapa, papel) ?? ROTULO_STATUS_AGENDAMENTO[agendamento.status]}</Selo>
            ) : (
              <SeloEstado agendamento={agendamento} />
            )}
            {textoCancelamento(agendamento) && <span className="text-sm text-conteudo-suave">{textoCancelamento(agendamento)}</span>}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-conteudo-suave">Quando</dt>
            <dd className="text-conteudo">{quandoAgendamento(agendamento)}</dd>
            <dt className="text-conteudo-suave">{papel === "cliente" ? "Profissional" : "Cliente"}</dt>
            <dd className="text-conteudo">
              {outra.nomeExibicao}{" "}
              {/* Cliente sem conta no Jaaa: sem @usuario; o telefone (se houver) só para quem administra. */}
              {agendamento.clienteExterno && agendamento.papel !== "cliente" ? (
                <span data-cliente-sem-conta-detalhe className="text-conteudo-suave">
                  · sem conta no Jaaa{agendamento.clienteExterno.telefone ? ` · ${formatarTelefoneClienteExterno(agendamento.clienteExterno.telefone)}` : ""}
                </span>
              ) : (
                <span className="text-conteudo-suave">@{outra.nomeUsuario}</span>
              )}
            </dd>
            {/* Marcado por uma empresa (equipe): de qual, e — para a empresa — quem atende. */}
            {agendamento.empresa && papel !== "empresa" && (
              <>
                <dt className="text-conteudo-suave">Empresa</dt>
                <dd className="text-conteudo">{agendamento.empresa.nomeExibicao}</dd>
              </>
            )}
            {papel === "empresa" && (
              <>
                <dt className="text-conteudo-suave">Profissional</dt>
                <dd data-profissional-detalhe className="flex items-center gap-2 text-conteudo">
                  <AvatarIdentidade identidade={{ identidadeId: agendamento.profissional.identidadeId, nomeExibicao: agendamento.profissional.nomeExibicao, tipo: "pessoal" }} fotoUrl={fotoProfissionalUrl} tamanho="pequeno" />
                  {agendamento.profissional.nomeExibicao}
                </dd>
              </>
            )}
            <dt className="text-conteudo-suave">Serviço</dt>
            <dd className="text-conteudo">
              {agendamento.servico.nome} · {agendamento.atividade.nome}
            </dd>
            <dt className="text-conteudo-suave">Valor</dt>
            <dd className="text-conteudo">
              {formatarPrecoCentavos(agendamento.servico.precoCentavos)} · {formatarDuracaoMinutos(agendamento.servico.duracaoMinutos)}
            </dd>
            {agendamento.observacao && (
              <>
                <dt className="text-conteudo-suave">Observação</dt>
                <dd className="whitespace-pre-line text-conteudo [overflow-wrap:anywhere]">{agendamento.observacao}</dd>
              </>
            )}
          </dl>

          <OperacaoDoAtendimento papel={papel} agendamento={agendamento} adotar={adotar} concluir={(formaPagamento) => mudarAgendamento(papel, agendamentoId, "concluir", formaPagamento ? { formaPagamento } : undefined)} aoAgendarRetorno={() => setRetorno(true)} />

          {textoPrazoAlteracao(agendamento) && (
            <p data-prazo-alteracao className="text-sm text-conteudo-suave">
              {textoPrazoAlteracao(agendamento)}
            </p>
          )}

          {agendamento.acoes.length > 0 && (
            <div className="flex flex-wrap gap-2" aria-label="Ações">
              {agendamento.acoes.includes("reagendar") && (
                <Botao aparencia="secundario" disabled={ocupado} onClick={() => setReagendando(true)}>
                  {ROTULO_ACAO.reagendar}
                </Botao>
              )}
              {/* Concluir direto (sem iniciar) segue valendo; em atendimento, a ação principal já é essa. */}
              {agendamento.acoes.includes("concluir") && agendamento.operacao?.etapa !== "em_atendimento" && (
                <Botao aparencia="secundario" disabled={ocupado} onClick={() => void mudar("concluir")}>
                  {ROTULO_ACAO.concluir}
                </Botao>
              )}
              {agendamento.acoes.includes("nao_compareceu") && (
                <Botao aparencia="secundario" disabled={ocupado} onClick={() => setConfirmando("nao-compareceu")}>
                  {ROTULO_ACAO.nao_compareceu}
                </Botao>
              )}
              {agendamento.acoes.includes("cancelar") && (
                <Botao aparencia="perigo" disabled={ocupado} onClick={() => setConfirmando("cancelar")}>
                  {ROTULO_ACAO.cancelar}
                </Botao>
              )}
            </div>
          )}

          <section className="flex flex-col gap-2" aria-labelledby="historico-agendamento">
            <h3 id="historico-agendamento" className="text-sm font-bold text-conteudo">
              Histórico
            </h3>
            <ol className="flex flex-col gap-2 border-l-2 border-borda pl-3">
              {(detalhe?.historicoOperacional ?? detalhe?.historico ?? []).map((evento, indice) => {
                const linha = descreverEvento(evento, agendamento.fusoHorario);
                return (
                  <li key={indice} className="flex flex-col text-sm">
                    <span className="text-conteudo">{linha.titulo}</span>
                    <span className="text-xs text-conteudo-suave">{linha.quando}</span>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      )}

      {confirmando && agendamento && (
        <DialogoConfirmacao
          titulo={confirmando === "cancelar" ? "Cancelar este agendamento?" : confirmando === "concluir" ? "Marcar como concluído?" : "Marcar que o cliente não compareceu?"}
          texto={
            <>
              {`${agendamento.servico.nome} · ${quandoAgendamento(agendamento)}. ${confirmando === "cancelar" ? "O horário fica livre para outras pessoas." : "Isso encerra o agendamento."}`}
              {confirmando === "cancelar" && <CampoTexto id="motivo-cancelamento" rotulo="Motivo (opcional)" maxLength={200} value={motivo} onChange={(evento) => setMotivo(evento.target.value)} />}
            </>
          }
          rotuloConfirmar={confirmando === "cancelar" ? "Cancelar agendamento" : "Confirmar"}
          rotuloCancelar="Voltar"
          perigosa={confirmando === "cancelar"}
          ocupado={ocupado}
          aoConfirmar={() => void mudar(confirmando)}
          aoCancelar={() => setConfirmando(null)}
          dados={{ "data-confirmar-acao-agendamento": confirmando }}
        />
      )}

      {retorno && agendamento && <AgendarRetorno agendamento={agendamento} papel={papel} aoFechar={() => setRetorno(false)} />}
    </Folha>
  );
}

/** "AGENDAR RETORNO": um atendimento NOVO, já com cliente, profissional e serviço; o original continua concluído. */
function AgendarRetorno({ agendamento, papel, aoFechar }: { agendamento: Agendamento; papel: PapelNoAgendamento; aoFechar: () => void }) {
  const dados = agendamento.operacao?.retorno;
  const cliente = { identidadeId: agendamento.cliente.identidadeId, nomeExibicao: agendamento.cliente.nomeExibicao, nomeUsuario: agendamento.cliente.nomeUsuario };
  if (papel === "empresa" && agendamento.empresa && dados?.empresaId) {
    return <FluxoAgendarEquipe empresaIdentidadeId={agendamento.empresa.identidadeId} quem={{ quem: "empresa", empresaId: dados.empresaId }} euIdentidadeId={agendamento.empresa.identidadeId} retorno={{ cliente, ofertaId: dados?.ofertaId ?? null, retornoDeId: agendamento.id }} aoFechar={aoFechar} />;
  }
  return <FluxoAgendar profissional={agendamento.profissional} retomada={null} cliente={cliente} retorno={{ servicoId: dados?.servicoId ?? null, retornoDeId: agendamento.id }} aoFechar={aoFechar} />;
}

/**
 * REAGENDAR com o MESMO calendário do novo agendamento: o mês mostra só os dias em que a duração
 * contratada cabe (servidor, com as regras de quem reagenda — o profissional sem a antecedência do
 * cliente), o dia escolhido mostra os horários livres e "Confirmar" troca. O próprio agendamento não
 * ocupa o horário; a confirmação no servidor continua sendo a palavra final.
 */
function PassoReagendar({ papel, agendamento, aoReagendar }: { papel: PapelNoAgendamento; agendamento: Agendamento; aoReagendar: (detalhe: DetalheAgendamento) => void }) {
  // Janela (hoje até hoje + janela, no fuso do profissional): vem da primeira resposta de dias.
  const [janela, setJanela] = useState<{ primeiraData: string; ultimaData: string } | null>(null);
  const [indiceMes, setIndiceMes] = useState(0);
  // Dias com horário por mês (AAAA-MM); "erro" = não deu para verificar (o dia ainda pode ser tocado).
  const [diasPorMes, setDiasPorMes] = useState<Record<string, Exclude<DiasComHorario, null>>>({});
  // Sobe quando algo pode ter mudado a agenda (horário recusado): relê o mês.
  const [releitura, setReleitura] = useState(0);
  const [data, setData] = useState<string | null>(null);
  const [disponibilidade, setDisponibilidade] = useState<DisponibilidadeServico | null>(null);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const meses = janela ? mesesDoCalendario(janela.primeiraData, janela.ultimaData) : [];
  const indice = Math.min(indiceMes, Math.max(meses.length - 1, 0));
  const mesVisivel = meses[indice];
  // Antes da janela, o mês do próprio agendamento (é a primeira coisa que a pessoa quer ver).
  const chaveMes = mesVisivel ? chaveDoMes(mesVisivel) : agendamento.data.slice(0, 7);
  const chaveDias = `${chaveMes}|${releitura}`;
  const dias: DiasComHorario = diasPorMes[chaveDias] ?? null;
  const semJanela = janela === null;

  useEffect(() => {
    if (diasPorMes[chaveDias]) return;
    let ativo = true;
    void diasParaReagendar(papel, agendamento.id, chaveMes).then((resposta) => {
      if (!ativo) return;
      setDiasPorMes((atual) => ({ ...atual, [chaveDias]: resposta.ok ? new Set(resposta.dados.datas) : "erro" }));
      if (!resposta.ok) return setErro(resposta.mensagem);
      setErro(null);
      if (!semJanela) return;
      // Primeira resposta: guarda a janela e abre no mês do agendamento (se estiver nela).
      const { primeiraData, ultimaData } = resposta.dados;
      setJanela({ primeiraData, ultimaData });
      setIndiceMes(Math.max(0, mesesDoCalendario(primeiraData, ultimaData).findIndex((mes) => chaveDoMes(mes) === agendamento.data.slice(0, 7))));
    });
    return () => {
      ativo = false;
    };
  }, [papel, agendamento.id, agendamento.data, chaveMes, chaveDias, diasPorMes, semJanela]);

  useEffect(() => {
    if (!data) return;
    let ativo = true;
    void horariosParaReagendar(papel, agendamento.id, data).then((resposta) => {
      if (!ativo) return;
      setEscolhido(null);
      if (resposta.ok) {
        setErro(null);
        setDisponibilidade(resposta.dados);
      } else {
        setDisponibilidade(null);
        setErro(resposta.mensagem);
      }
    });
    return () => {
      ativo = false;
    };
  }, [papel, agendamento.id, data]);

  async function confirmar() {
    if (!escolhido || !data) return;
    setOcupado(true);
    const resposta = await reagendar(papel, agendamento.id, escolhido);
    setOcupado(false);
    if (resposta.ok) return aoReagendar(resposta.dados);
    setErro(resposta.mensagem);
    // O horário pode ter sido ocupado nesse meio-tempo: o dia e o mês são relidos.
    const nova = await horariosParaReagendar(papel, agendamento.id, data);
    if (nova.ok) setDisponibilidade(nova.dados);
    setEscolhido(null);
    setReleitura((atual) => atual + 1);
  }

  const horarios = (disponibilidade?.data === data ? disponibilidade.horarios : []).filter((horario) => horario.inicio !== agendamento.inicio);

  return (
    <div data-reagendar className="flex flex-col gap-4 pb-2">
      <p className="text-sm text-conteudo-suave">
        Agora: {quandoAgendamento(agendamento)}. O serviço continua o mesmo ({formatarDuracaoMinutos(agendamento.servico.duracaoMinutos)}, {formatarPrecoCentavos(agendamento.servico.precoCentavos)}).
      </p>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {janela ? (
        <Calendario
          meses={meses}
          indice={indice}
          aoMudarIndice={setIndiceMes}
          primeiraData={janela.primeiraData}
          ultimaData={janela.ultimaData}
          dias={dias}
          selecionada={data}
          aoEscolher={(dia) => {
            setData(dia);
            setDisponibilidade(null);
            setEscolhido(null);
          }}
        />
      ) : (
        !erro && <Carregando texto="Verificando os dias com horário…" />
      )}
      {data && !disponibilidade && !erro && <Carregando texto="Carregando horários…" />}
      {data && disponibilidade && horarios.length === 0 && <p className="text-sm text-conteudo-suave">Nenhum horário livre nesta data. Escolha outra.</p>}
      {horarios.length > 0 && (
        <div role="radiogroup" aria-label="Horários livres" data-horarios-reagendar className="flex flex-wrap gap-2">
          {horarios.map((horario) => (
            <button
              key={horario.inicio}
              type="button"
              role="radio"
              aria-checked={escolhido === horario.inicio}
              onClick={() => setEscolhido(horario.inicio)}
              className={`inline-flex min-h-11 min-w-16 items-center justify-center rounded-jaa-compacto border px-3 text-sm font-medium sm:min-h-9 ${
                escolhido === horario.inicio ? "border-marca bg-marca-suave text-marca" : "border-borda bg-superficie text-conteudo hover:bg-realce"
              }`}
            >
              {horario.hora}
            </button>
          ))}
        </div>
      )}
      <div>
        <Botao disabled={!escolhido || ocupado} carregando={ocupado} textoCarregando="Reagendando…" onClick={() => void confirmar()}>
          Confirmar novo horário
        </Botao>
      </div>
    </div>
  );
}
