"use client";

import {
  OBSERVACAO_AGENDAMENTO_TAMANHO_MAXIMO,
  formatarDuracaoMinutos,
  rotuloData,
  type AgendaPublica,
  type Agendamento,
  type HorarioDisponivel,
  type ServicoAgendavel,
} from "@jaa/contratos";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCapacidadesSessao } from "@/components/navegacao/capacidades-sessao";
import { avisar } from "@/components/ui/avisos";
import { Folha } from "@/components/ui/folha";
import { IconeCheck } from "@/components/ui/icones";
import { Aviso, Botao, Carregando, CampoTextoLongo } from "@/components/ui/primitivos";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { avisarAgendamentoCriado } from "../lib/abrir-agendar";
import {
  agendarCliente,
  buscarAgendaPublica,
  buscarDiasComHorario,
  buscarDiasComHorarioDoProfissional,
  buscarHorarios,
  buscarHorariosDoProfissional,
  confirmarAgendamento,
} from "../lib/api-agendar";
import {
  AVISO_HORARIO_OCUPADO,
  AVISO_SERVICO_INDISPONIVEL,
  PLACEHOLDER_OBSERVACAO_CLIENTE,
  chaveDoMes,
  etapaAposRecusa,
  horarioContinuaLivre,
  limparPendente,
  mesesDaJanela,
  mesesDoCalendario,
  salvarPendente,
  type AgendamentoPendente,
  type ClienteDoAgendar,
  type DiasComHorario,
  type ProfissionalDoAgendar,
} from "../lib/fluxo-agendar";
import { Calendario } from "./calendario";
import { entrarNaFila } from "@/features/atendimentos/lib/api-atendimentos";
import { EscolherCliente } from "./escolher-cliente";

type Etapa = "cliente" | "servico" | "dia" | "revisao" | "confirmado";

const precoEDuracao = (servico: Pick<ServicoAgendavel, "precoCentavos" | "duracaoMinutos">) =>
  `${formatarPrecoCentavos(servico.precoCentavos)} · ${formatarDuracaoMinutos(servico.duracaoMinutos)}`;

/**
 * AGENDAR: Serviço → Dia e horário → Revisar → Confirmado, numa folha só (voltar troca a etapa).
 *
 * Tudo até a revisão funciona sem conta (rotas públicas). Em "Confirmar agendamento":
 * - com conta: o servidor confirma (a mesma tentativa `idCliente` protege o clique duplo e o retry);
 * - VISITANTE: o que ele escolheu fica guardado (memória + sessão desta aba) e abre a entrada de
 *   sempre ("Criar conta / Entrar"). Quando a sessão deixa de ser de visitante, o horário é CONSULTADO
 *   DE NOVO: se continua livre, volta à revisão para confirmar; se não, volta aos horários do mesmo dia.
 * Nada é reservado antes da confirmação, e nunca se troca o horário escolhido por outro sozinho.
 *
 * Com `cliente`, é o PROFISSIONAL (`profissional` = ele mesmo) agendando alguém na própria Agenda: pela
 * conversa o cliente já vem escolhido; pela Agenda (`"escolher"`) o fluxo começa por ele. Mesmos passos,
 * mesmos serviços; horários pelas regras do profissional e confirmação pela rota dele.
 */
export function FluxoAgendar({
  profissional,
  retomada,
  cliente: clienteInicial,
  retorno,
  servicoInicialId = null,
  aoFechar,
}: {
  profissional: ProfissionalDoAgendar;
  retomada: AgendamentoPendente | null;
  cliente?: ClienteDoAgendar | "escolher" | undefined;
  // "Agendar retorno": o mesmo serviço já escolhido (dá para trocar voltando) e de qual atendimento nasceu.
  retorno?: { servicoId: string | null; retornoDeId: string } | undefined;
  // Resultado de SERVIÇO na busca: já abre nos dias e horários dele (voltar deixa trocar). Pelo perfil, null.
  servicoInicialId?: string | null | undefined;
  aoFechar: () => void;
}) {
  const { visitante: sessaoVisitante, exigirConta } = useCapacidadesSessao();
  const modoProfissional = clienteInicial !== undefined;
  // O serviço que já vem escolhido: o do retorno ou o tocado na busca. Fora da agenda pública, escolhe-se de novo.
  const servicoDoRetorno = retorno?.servicoId ?? servicoInicialId;
  // Agendando um cliente, a sessão é sempre de conta (o servidor também confere).
  const visitante = sessaoVisitante && !modoProfissional;
  const [cliente, setCliente] = useState<ClienteDoAgendar | null>(clienteInicial === "escolher" || clienteInicial === undefined ? null : clienteInicial);
  const [agenda, setAgenda] = useState<AgendaPublica | null>(null);
  const [erroAgenda, setErroAgenda] = useState<string | null>(null);
  const [etapa, setEtapa] = useState<Etapa>(clienteInicial === "escolher" ? "cliente" : "servico");
  const [servico, setServico] = useState<ServicoAgendavel | null>(null);
  const [data, setData] = useState<string | null>(null);
  const [horarios, setHorarios] = useState<{ data: string; lista: HorarioDisponivel[] } | null>(null);
  const [erroHorarios, setErroHorarios] = useState<string | null>(null);
  const [horario, setHorario] = useState<HorarioDisponivel | null>(null);
  const [observacao, setObservacao] = useState("");
  const [idCliente, setIdCliente] = useState(() => crypto.randomUUID());
  const [aviso, setAviso] = useState<string | null>(null);
  const [erroConfirmacao, setErroConfirmacao] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [aguardandoConta, setAguardandoConta] = useState(false);
  const [confirmado, setConfirmado] = useState<Agendamento | null>(null);
  const enviandoRef = useRef(false);
  // Calendário: o mês à vista e os dias dele com horário PARA O SERVIÇO escolhido (resposta do servidor).
  const [indiceMes, setIndiceMes] = useState(0);
  const [diasComHorario, setDiasComHorario] = useState<{ chave: string; dias: Exclude<DiasComHorario, null> } | null>(null);
  // Sobe quando algo pode ter mudado a agenda (horário recusado, dia que esvaziou): relê os dias do mês.
  const [releitura, setReleitura] = useState(0);
  const meses = agenda ? mesesDoCalendario(agenda.primeiraData, agenda.ultimaData) : [];
  const mesVisivel = meses[Math.min(indiceMes, meses.length - 1)];
  const chaveDias = etapa === "dia" && servico && mesVisivel ? `${servico.id}|${chaveDoMes(mesVisivel)}|${releitura}` : null;
  const dias: DiasComHorario = diasComHorario && diasComHorario.chave === chaveDias ? diasComHorario.dias : null;

  const carregarAgenda = useCallback(async () => {
    const resposta = await buscarAgendaPublica(profissional.identidadeId);
    if (resposta.ok && resposta.dados.servicos.length > 0) {
      setErroAgenda(null);
      setAgenda(resposta.dados);
      return resposta.dados;
    }
    setAgenda(null);
    setErroAgenda(resposta.ok || resposta.status === 404 ? "Este profissional não está recebendo agendamentos no momento." : resposta.mensagem);
    return null;
  }, [profissional.identidadeId]);

  const carregarHorarios = useCallback(
    async (servicoId: string, dia: string) => {
      setHorarios(null);
      setErroHorarios(null);
      const resposta = modoProfissional ? await buscarHorariosDoProfissional(servicoId, dia) : await buscarHorarios(profissional.identidadeId, servicoId, dia);
      if (resposta.ok) {
        setHorarios({ data: dia, lista: resposta.dados.horarios });
        // O dia estava marcado com horário e esvaziou (outra pessoa agendou): o calendário relê o mês.
        if (resposta.dados.horarios.length === 0) setReleitura((atual) => atual + 1);
        return resposta.dados.horarios;
      }
      setErroHorarios(resposta.mensagem);
      return null;
    },
    [profissional.identidadeId, modoProfissional],
  );

  /** Confere de novo o horário escolhido: livre → revisão; ocupado → horários do mesmo dia, com aviso. */
  const revalidar = useCallback(
    async (servicoId: string, dia: string, inicio: string, avisoSeLivre: string | null) => {
      const lista = await carregarHorarios(servicoId, dia);
      if (lista && horarioContinuaLivre(lista, inicio)) {
        setAviso(avisoSeLivre);
        setEtapa("revisao");
      } else {
        setHorario(null);
        setAviso(AVISO_HORARIO_OCUPADO);
        setEtapa("dia");
      }
    },
    [carregarHorarios],
  );

  // Abertura: a agenda pública; se veio de um login, retoma o que estava escolhido (e confere de novo).
  const retomadaAplicada = useRef(false);
  useEffect(() => {
    let ativo = true;
    void Promise.resolve()
      .then(carregarAgenda)
      .then((carregada) => {
        if (ativo && carregada && servicoDoRetorno && !retomadaAplicada.current) {
          retomadaAplicada.current = true;
          const doRetorno = carregada.servicos.find((item) => item.id === servicoDoRetorno);
          if (doRetorno) {
            setServico(doRetorno);
            setEtapa("dia");
          }
          return;
        }
        if (!ativo || !carregada || !retomada || retomadaAplicada.current) return;
        retomadaAplicada.current = true;
        limparPendente();
        const escolhido = carregada.servicos.find((item) => item.id === retomada.servicoId);
        if (!escolhido) {
          setAviso(AVISO_SERVICO_INDISPONIVEL);
          return;
        }
        setServico(escolhido);
        setData(retomada.data);
        setIndiceMes(Math.max(0, mesesDaJanela(carregada.primeiraData, carregada.ultimaData).findIndex((mes) => retomada.data.startsWith(chaveDoMes(mes)))));
        setHorario({ hora: retomada.hora, inicio: retomada.inicio });
        setObservacao(retomada.observacao);
        setIdCliente(retomada.idCliente);
        void revalidar(escolhido.id, retomada.data, retomada.inicio, "Pronto! Confira e confirme seu agendamento.");
      });
    return () => {
      ativo = false;
    };
  }, [carregarAgenda, retomada, revalidar, servicoDoRetorno]);

  // Uma pergunta por mês à vista (não uma por dia), relida a cada volta à etapa: nada fica guardado.
  useEffect(() => {
    if (!chaveDias) return;
    const [servicoId = "", mes = ""] = chaveDias.split("|");
    let ativo = true;
    void (modoProfissional ? buscarDiasComHorarioDoProfissional(servicoId, mes) : buscarDiasComHorario(profissional.identidadeId, servicoId, mes)).then((resposta) => {
      if (ativo) setDiasComHorario({ chave: chaveDias, dias: resposta.ok ? new Set(resposta.dados.datas) : "erro" });
    });
    return () => {
      ativo = false;
    };
  }, [chaveDias, modoProfissional, profissional.identidadeId]);

  // O visitante acabou de entrar/criar a conta com o fluxo aberto: confere o horário e volta à revisão.
  useEffect(() => {
    if (visitante || !aguardandoConta || !servico || !data || !horario) return;
    const { id } = servico;
    const { inicio } = horario;
    void Promise.resolve().then(() => {
      setAguardandoConta(false);
      limparPendente();
      return revalidar(id, data, inicio, "Pronto! Confira e confirme seu agendamento.");
    });
  }, [visitante, aguardandoConta, servico, data, horario, revalidar]);

  function escolherServico(escolhido: ServicoAgendavel) {
    setServico(escolhido);
    setHorario(null);
    setAviso(null);
    setEtapa("dia");
    if (data) void carregarHorarios(escolhido.id, data);
  }

  function escolherDia(dia: string) {
    setData(dia);
    setHorario(null);
    setAviso(null);
    if (servico) void carregarHorarios(servico.id, dia);
  }

  function escolherHorario(escolhido: HorarioDisponivel) {
    setHorario(escolhido);
    setAviso(null);
    setErroConfirmacao(null);
    // Nova escolha = nova tentativa de confirmação.
    setIdCliente(crypto.randomUUID());
    setEtapa("revisao");
  }

  async function confirmar() {
    if (!servico || !data || !horario || enviandoRef.current) return;
    setErroConfirmacao(null);
    if (visitante) {
      salvarPendente({ profissional, servicoId: servico.id, data, inicio: horario.inicio, hora: horario.hora, observacao, idCliente, salvoEm: Date.now() });
      setAguardandoConta(true);
      exigirConta("Para confirmar o agendamento, entre ou crie sua conta. O que você escolheu fica guardado.");
      return;
    }
    enviandoRef.current = true;
    setEnviando(true);
    const comum = { idCliente, servicoId: servico.id, inicio: horario.inicio, ...(observacao.trim() ? { observacao } : {}) };
    const resposta = cliente
      ? await agendarCliente({ ...comum, clienteIdentidadeId: cliente.identidadeId, ...(retorno ? { retornoDeId: retorno.retornoDeId } : {}) })
      : await confirmarAgendamento({ ...comum, profissionalIdentidadeId: profissional.identidadeId });
    enviandoRef.current = false;
    setEnviando(false);
    if (resposta.ok) {
      limparPendente();
      if (cliente) avisarAgendamentoCriado();
      setConfirmado(resposta.dados);
      setAviso(null);
      setEtapa("confirmado");
      return;
    }
    if (resposta.codigo === "CONTA_NECESSARIA") {
      // A sessão virou visitante por baixo (ou expirou): mesmo caminho do visitante.
      salvarPendente({ profissional, servicoId: servico.id, data, inicio: horario.inicio, hora: horario.hora, observacao, idCliente, salvoEm: Date.now() });
      setAguardandoConta(true);
      return;
    }
    const proxima = etapaAposRecusa(resposta.codigo);
    if (proxima === "dia") {
      setHorario(null);
      setAviso(AVISO_HORARIO_OCUPADO);
      setReleitura((atual) => atual + 1);
      setEtapa("dia");
      void carregarHorarios(servico.id, data);
    } else if (proxima === "servico") {
      setServico(null);
      setHorario(null);
      setAviso(AVISO_SERVICO_INDISPONIVEL);
      setEtapa("servico");
      void carregarAgenda();
    } else {
      if (resposta.codigo === "ID_CLIENTE_REUTILIZADO") setIdCliente(crypto.randomUUID());
      setErroConfirmacao(resposta.mensagem);
    }
  }

  // Pela Agenda, dá para voltar dos serviços e trocar o cliente; pela conversa, ele já veio certo.
  const voltar =
    etapa === "dia" ? () => setEtapa("servico") : etapa === "revisao" ? () => setEtapa("dia") : etapa === "servico" && clienteInicial === "escolher" ? () => setEtapa("cliente") : undefined;
  const rotuloVoltar = etapa === "dia" ? "Voltar aos serviços" : etapa === "servico" ? "Trocar cliente" : "Alterar dia ou horário";
  const tituloInicial = modoProfissional ? (cliente ? `Agendar ${cliente.nomeExibicao}` : "Agendar") : `Agendar com ${profissional.nomeExibicao}`;
  const titulo = etapa === "confirmado" ? "Agendamento confirmado" : etapa === "revisao" ? (modoProfissional ? "Revise o agendamento" : "Revise seu agendamento") : tituloInicial;
  const subtitulo =
    etapa === "cliente" ? "Escolha o cliente" : etapa === "servico" ? "Escolha o serviço" : etapa === "dia" && servico ? `${servico.nome} · ${precoEDuracao(servico)}` : undefined;

  return (
    <Folha
      rotulo={modoProfissional ? "Agendar" : `Agendar com ${profissional.nomeExibicao}`}
      titulo={titulo}
      subtitulo={subtitulo}
      aoFechar={aoFechar}
      {...(voltar ? { aoVoltar: voltar, rotuloVoltar } : {})}
      {...(etapa === "revisao"
        ? {
            rodape: (
              <Botao
                larguraTotal
                data-confirmar-agendamento
                carregando={enviando}
                textoCarregando="Confirmando…"
                disabled={enviando || aguardandoConta}
                onClick={() => void confirmar()}
              >
                Confirmar agendamento
              </Botao>
            ),
          }
        : {})}
    >
      <div data-fluxo-agendar={etapa} className="flex flex-col gap-4 pb-2">
        {aviso && (
          <div data-aviso-agendar>
            <Aviso tom={aviso === AVISO_HORARIO_OCUPADO || aviso === AVISO_SERVICO_INDISPONIVEL ? "atencao" : "informacao"}>{aviso}</Aviso>
          </div>
        )}

        {etapa === "cliente" && (
          <EscolherCliente
            euIdentidadeId={profissional.identidadeId}
            aoEscolher={(escolhido) => {
              setCliente(escolhido);
              setIdCliente(crypto.randomUUID());
              setEtapa("servico");
            }}
          />
        )}

        {etapa === "servico" &&
          (erroAgenda ? (
            <Aviso tom="erro">{erroAgenda}</Aviso>
          ) : !agenda ? (
            <Carregando texto="Carregando serviços…" />
          ) : (
            <ul className="flex flex-col gap-2" aria-label="Serviços">
              {agenda.servicos.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    data-servico-agendavel={item.nome}
                    onClick={() => escolherServico(item)}
                    className="flex w-full flex-col gap-0.5 rounded-jaa-compacto border border-borda bg-superficie p-4 text-left hover:bg-realce"
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-bold text-conteudo">{item.nome}</span>
                      <span className="shrink-0 text-sm font-medium text-conteudo">{formatarPrecoCentavos(item.precoCentavos)}</span>
                    </span>
                    <span className="text-sm text-conteudo-suave">
                      {formatarDuracaoMinutos(item.duracaoMinutos)} · {item.atividade.nome}
                    </span>
                    {item.descricao && <span className="line-clamp-2 text-sm text-conteudo-suave">{item.descricao}</span>}
                  </button>
                </li>
              ))}
            </ul>
          ))}

        {etapa === "dia" && agenda && servico && (
          <>
            {!modoProfissional && !visitante && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-conteudo-suave">Quer atendimento hoje, sem horário marcado?</span>
                <Botao
                  aparencia="discreto"
                  data-fila-profissional
                  onClick={() =>
                    void entrarNaFila({ prestadorIdentidadeId: profissional.identidadeId, servicoId: servico.id, vinculoId: null }).then((resposta) => {
                      if (resposta.ok) avisar.sucesso("Você entrou na fila de espera");
                      else avisar.erro(resposta.mensagem);
                    })
                  }
                >
                  Entrar na fila
                </Botao>
              </div>
            )}
            <Calendario
              meses={meses}
              indice={Math.min(indiceMes, meses.length - 1)}
              aoMudarIndice={setIndiceMes}
              primeiraData={agenda.primeiraData}
              ultimaData={agenda.ultimaData}
              dias={dias}
              selecionada={data}
              aoEscolher={escolherDia}
            />
            <section aria-label="Horários" className="flex flex-col gap-2">
              {!data && <p className="text-sm text-conteudo-suave">Escolha um dia com horário para ver os inícios possíveis.</p>}
              {data && (
                <p className="text-sm font-bold text-conteudo">
                  Horários de {rotuloData(data)}
                  {!modoProfissional && <span className="font-normal text-conteudo-suave"> (horário de {profissional.nomeExibicao})</span>}
                </p>
              )}
              {data && erroHorarios && <Aviso tom="erro">{erroHorarios}</Aviso>}
              {data && !erroHorarios && horarios?.data !== data && <Carregando texto="Procurando horários…" />}
              {data && horarios?.data === data && horarios.lista.length === 0 && (
                <p data-sem-horarios className="rounded-jaa-compacto bg-superficie-suave p-3 text-sm text-conteudo">
                  Nenhum horário disponível neste dia. Escolha outro dia.
                </p>
              )}
              {data && horarios?.data === data && horarios.lista.length > 0 && (
                <div role="radiogroup" aria-label="Horários disponíveis" className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                  {horarios.lista.map((item) => (
                    <button
                      key={item.inicio}
                      type="button"
                      role="radio"
                      aria-checked={horario?.inicio === item.inicio}
                      onClick={() => escolherHorario(item)}
                      className={`min-h-11 rounded-jaa-compacto border text-sm font-medium sm:min-h-10 ${
                        horario?.inicio === item.inicio ? "border-marca bg-marca text-marca-conteudo" : "border-borda bg-superficie text-conteudo hover:bg-realce"
                      }`}
                    >
                      {item.hora}
                    </button>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {etapa === "revisao" && servico && data && horario && (
          <>
            <Resumo profissional={profissional} cliente={cliente} servico={servico} data={data} hora={horario.hora} />
            <CampoTextoLongo
              id="observacao-agendamento"
              rotulo="Observação (opcional)"
              placeholder={modoProfissional ? "Ex.: Combinado pela conversa." : PLACEHOLDER_OBSERVACAO_CLIENTE}
              maxLength={OBSERVACAO_AGENDAMENTO_TAMANHO_MAXIMO}
              disabled={enviando}
              value={observacao}
              onChange={(evento) => setObservacao(evento.target.value)}
            />
            {aguardandoConta && visitante && <Aviso>Entre ou crie sua conta para confirmar. Seu horário continua escolhido aqui — ele só fica seu depois da confirmação.</Aviso>}
            {erroConfirmacao && <Aviso tom="erro">{erroConfirmacao}</Aviso>}
          </>
        )}

        {etapa === "confirmado" && confirmado && (
          <div data-agendamento-confirmado className="flex flex-col items-center gap-4 pt-2 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-full bg-marca-suave text-marca">
              <IconeCheck className="h-7 w-7" aria-hidden="true" />
            </span>
            <Resumo
              profissional={confirmado.profissional}
              cliente={modoProfissional ? confirmado.cliente : null}
              servico={{ nome: confirmado.servico.nome, precoCentavos: confirmado.servico.precoCentavos, duracaoMinutos: confirmado.servico.duracaoMinutos }}
              data={confirmado.data}
              hora={confirmado.hora}
            />
            <p className="text-sm text-conteudo-suave">
              {modoProfissional ? `${confirmado.cliente.nomeExibicao} recebe o aviso no Jaaa. O atendimento já está na sua Agenda.` : "Você acompanha, reagenda ou cancela em Perfil › Agendamentos."}
            </p>
            {/* Já está agendado: aqui só se sai (o mesmo do X e do Esc), nunca um segundo "confirmar". */}
            <Botao larguraTotal aparencia="secundario" data-fechar-confirmado onClick={aoFechar}>
              Fechar
            </Botao>
          </div>
        )}
      </div>
    </Folha>
  );
}

function Resumo({
  profissional,
  cliente = null,
  servico,
  data,
  hora,
}: {
  profissional: Pick<ProfissionalDoAgendar, "nomeExibicao" | "nomeUsuario">;
  // O profissional agendando: no lugar dele mesmo, quem é o cliente.
  cliente?: Pick<ClienteDoAgendar, "nomeExibicao" | "nomeUsuario"> | null;
  servico: Pick<ServicoAgendavel, "nome" | "precoCentavos" | "duracaoMinutos">;
  data: string;
  hora: string;
}) {
  return (
    <dl data-resumo-agendamento className="grid w-full grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-jaa-compacto border border-borda p-4 text-left text-sm">
      <dt className="text-conteudo-suave">{cliente ? "Cliente" : "Profissional"}</dt>
      <dd className="text-conteudo">
        {(cliente ?? profissional).nomeExibicao} <span className="text-conteudo-suave">@{(cliente ?? profissional).nomeUsuario}</span>
      </dd>
      <dt className="text-conteudo-suave">Serviço</dt>
      <dd className="font-medium text-conteudo">{servico.nome}</dd>
      <dt className="text-conteudo-suave">Valor</dt>
      <dd className="text-conteudo">{precoEDuracao(servico)}</dd>
      <dt className="text-conteudo-suave">Quando</dt>
      <dd className="font-medium text-conteudo">
        {rotuloData(data)} às {hora}
      </dd>
    </dl>
  );
}
