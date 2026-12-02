import { OBSERVACAO_AGENDAMENTO_TAMANHO_MAXIMO, formatarDuracaoMinutos, rotuloData, type AgendaPublica, type Agendamento, type HorarioDisponivel, type ServicoAgendavel } from "@jaa/contratos";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Aviso } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio, type Cor } from "@/constants/theme";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { gerarIdCliente } from "@/lib/id-cliente";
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
  LEGENDA_CALENDARIO,
  navegacaoDoMes,
  textoLimiteDaJanela,
  PLACEHOLDER_OBSERVACAO_CLIENTE,
  avisoDiasDepoisDaJanela,
  avisoDoMes,
  chaveDoMes,
  diaTocavel,
  etapaAposRecusa,
  mesesDaJanela,
  mesesDoCalendario,
  rotuloAcessivelDoDia,
  rotuloMes,
  semanasDoMes,
  situacaoDoDia,
  type ClienteDoAgendar,
  type DiasComHorario,
  type MesDoCalendario,
  type ProfissionalDoAgendar,
} from "../lib/fluxo-agendar";
import { IdentificarCliente, type ClienteExternoEscolhido } from "./identificar-cliente";

type Etapa = "cliente" | "servico" | "dia" | "revisao" | "confirmado";

const precoEDuracao = (servico: Pick<ServicoAgendavel, "precoCentavos" | "duracaoMinutos">) => `${formatarPrecoCentavos(servico.precoCentavos)} · ${formatarDuracaoMinutos(servico.duracaoMinutos)}`;

/**
 * AGENDAR no app — as mesmas etapas da Web (Serviço → Dia e horário → Revisar → Confirmado), em tela
 * cheia por cima da conversa. No app sempre há conta: "Confirmar agendamento" vai direto ao servidor,
 * com a mesma tentativa (`idCliente`) protegendo o toque duplo. Horário ocupado no meio do caminho →
 * volta aos horários do mesmo dia, relidos, com o aviso; nunca troca o horário sozinho.
 *
 * Com `cliente`, é o PROFISSIONAL (`profissional` = ele mesmo) agendando alguém na própria Agenda: pela
 * conversa o cliente já vem escolhido; pela Agenda (`"escolher"`) o fluxo começa por ele. Como na Web.
 */
export function FluxoAgendar({
  profissional,
  cliente: clienteInicial,
  retorno,
  servicoInicialId = null,
  aoFechar,
  aoAgendar,
}: {
  profissional: ProfissionalDoAgendar;
  cliente?: ClienteDoAgendar | "escolher" | undefined;
  // "Agendar retorno": o mesmo serviço já escolhido (dá para trocar voltando) e de qual atendimento nasceu.
  retorno?: { servicoId: string | null; retornoDeId: string } | undefined;
  // Resultado de SERVIÇO na busca: já abre nos dias e horários dele (voltar deixa trocar). Pelo perfil, null.
  servicoInicialId?: string | null | undefined;
  aoFechar: () => void;
  // O profissional acabou de agendar alguém (a Agenda aberta se atualiza).
  aoAgendar?: (() => void) | undefined;
}) {
  const modoProfissional = clienteInicial !== undefined;
  // O serviço que já vem escolhido: o do retorno ou o tocado na busca. Fora da agenda pública, escolhe-se de novo.
  const servicoDoRetorno = retorno?.servicoId ?? servicoInicialId;
  const [cliente, setCliente] = useState<ClienteDoAgendar | null>(clienteInicial === "escolher" || clienteInicial === undefined ? null : clienteInicial);
  // Cliente SEM conta no Jaaa (só nome e telefone): a confirmação manda `clienteExterno` (nada é criado).
  const [clienteExterno, setClienteExterno] = useState<ClienteExternoEscolhido | null>(null);
  const { top, bottom } = useSafeAreaInsets();
  const [agenda, setAgenda] = useState<AgendaPublica | null>(null);
  const [erroAgenda, setErroAgenda] = useState<string | null>(null);
  const [etapa, setEtapa] = useState<Etapa>(clienteInicial === "escolher" ? "cliente" : "servico");
  const [servico, setServico] = useState<ServicoAgendavel | null>(null);
  const [data, setData] = useState<string | null>(null);
  const [horarios, setHorarios] = useState<{ data: string; lista: HorarioDisponivel[] } | null>(null);
  const [erroHorarios, setErroHorarios] = useState<string | null>(null);
  const [horario, setHorario] = useState<HorarioDisponivel | null>(null);
  const [observacao, setObservacao] = useState("");
  const [idCliente, setIdCliente] = useState(gerarIdCliente);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erroConfirmacao, setErroConfirmacao] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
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
      const doRetorno = servicoDoRetorno ? resposta.dados.servicos.find((item) => item.id === servicoDoRetorno) : null;
      if (doRetorno) {
        setServico(doRetorno);
        setEtapa("dia");
      }
      return;
    }
    setAgenda(null);
    setErroAgenda(resposta.ok || resposta.status === 404 ? "Este profissional não está recebendo agendamentos no momento." : resposta.mensagem);
  }, [profissional.identidadeId, servicoDoRetorno]);

  const carregarHorarios = useCallback(
    async (servicoId: string, dia: string) => {
      setHorarios(null);
      setErroHorarios(null);
      const resposta = modoProfissional ? await buscarHorariosDoProfissional(servicoId, dia) : await buscarHorarios(profissional.identidadeId, servicoId, dia);
      if (resposta.ok) setHorarios({ data: dia, lista: resposta.dados.horarios });
      else setErroHorarios(resposta.mensagem);
      // O dia estava marcado com horário e esvaziou (outra pessoa agendou): o calendário relê o mês.
      if (resposta.ok && resposta.dados.horarios.length === 0) setReleitura((atual) => atual + 1);
    },
    [profissional.identidadeId, modoProfissional],
  );

  useEffect(() => {
    void Promise.resolve().then(carregarAgenda);
  }, [carregarAgenda]);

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
    setIdCliente(gerarIdCliente());
    setEtapa("revisao");
  }

  async function confirmar() {
    if (!servico || !data || !horario || enviandoRef.current) return;
    enviandoRef.current = true;
    setEnviando(true);
    setErroConfirmacao(null);
    const comum = { idCliente, servicoId: servico.id, inicio: horario.inicio, ...(observacao.trim() ? { observacao } : {}) };
    const resposta = cliente
      ? await agendarCliente(
          clienteExterno
            ? { ...comum, clienteExterno: { nome: clienteExterno.nome, ...(clienteExterno.telefone ? { telefone: clienteExterno.telefone } : {}) } }
            : { ...comum, clienteIdentidadeId: cliente.identidadeId, ...(retorno ? { retornoDeId: retorno.retornoDeId } : {}) },
        )
      : await confirmarAgendamento({ ...comum, profissionalIdentidadeId: profissional.identidadeId });
    enviandoRef.current = false;
    setEnviando(false);
    if (resposta.ok) {
      if (cliente) aoAgendar?.();
      setConfirmado(resposta.dados);
      setAviso(null);
      setEtapa("confirmado");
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
      if (resposta.codigo === "ID_CLIENTE_REUTILIZADO") setIdCliente(gerarIdCliente());
      setErroConfirmacao(resposta.mensagem);
    }
  }

  // Pela Agenda, dá para voltar dos serviços e trocar o cliente; pela conversa, ele já veio certo.
  const voltar =
    etapa === "dia" ? () => setEtapa("servico") : etapa === "revisao" ? () => setEtapa("dia") : etapa === "servico" && clienteInicial === "escolher" ? () => setEtapa("cliente") : null;
  const rotuloVoltar = etapa === "dia" ? "Voltar aos serviços" : etapa === "servico" ? "Trocar cliente" : "Alterar dia ou horário";
  const tituloInicial = modoProfissional ? (cliente ? `Agendar ${cliente.nomeExibicao}` : "Agendar") : `Agendar com ${profissional.nomeExibicao}`;
  const titulo = etapa === "confirmado" ? "Agendamento confirmado" : etapa === "revisao" ? (modoProfissional ? "Revise o agendamento" : "Revise seu agendamento") : tituloInicial;

  return (
    <Modal visible animationType="slide" onRequestClose={voltar ?? aoFechar} statusBarTranslucent>
      <View style={[estilos.tela, { paddingTop: top }]}>
        <View style={estilos.cabecalho}>
          {voltar ? (
            <Pressable accessibilityRole="button" accessibilityLabel={rotuloVoltar} onPress={voltar} hitSlop={6} style={estilos.botaoIcone}>
              <Icone nome="voltar" tamanho={22} cor="conteudo" />
            </Pressable>
          ) : (
            <View style={estilos.botaoIcone} />
          )}
          <View style={estilos.flex}>
            <Texto variante="subtitulo" numberOfLines={1}>
              {titulo}
            </Texto>
            {etapa === "dia" && servico && (
              <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1}>
                {servico.nome} · {precoEDuracao(servico)}
              </Texto>
            )}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={aoFechar} hitSlop={6} style={estilos.botaoIcone}>
            <Icone nome="fechar" tamanho={22} cor="conteudo" />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={estilos.conteudo} keyboardShouldPersistTaps="handled">
          {aviso && <Aviso tom={aviso === AVISO_HORARIO_OCUPADO || aviso === AVISO_SERVICO_INDISPONIVEL ? "atencao" : "informacao"}>{aviso}</Aviso>}

          {etapa === "cliente" && (
            <IdentificarCliente
              euIdentidadeId={profissional.identidadeId}
              aoEscolher={(escolhido, externo) => {
                setCliente(escolhido);
                setClienteExterno(externo);
                setIdCliente(gerarIdCliente());
                setEtapa("servico");
              }}
            />
          )}

          {etapa === "servico" &&
            (erroAgenda ? (
              <Aviso tom="erro">{erroAgenda}</Aviso>
            ) : !agenda ? (
              <ActivityIndicator color={Cores.marca} />
            ) : (
              agenda.servicos.map((item) => (
                <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`${item.nome}, ${precoEDuracao(item)}`} onPress={() => escolherServico(item)} style={({ pressed }) => [estilos.servico, pressed && estilos.pressionado]}>
                  <View style={estilos.linhaServico}>
                    <Texto variante="corpoForte" style={estilos.flex}>
                      {item.nome}
                    </Texto>
                    <Texto variante="corpoMedio">{formatarPrecoCentavos(item.precoCentavos)}</Texto>
                  </View>
                  <Texto variante="pequeno" cor="conteudoSuave">
                    {formatarDuracaoMinutos(item.duracaoMinutos)} · {item.atividade.nome}
                  </Texto>
                  {item.descricao && (
                    <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={2}>
                      {item.descricao}
                    </Texto>
                  )}
                </Pressable>
              ))
            ))}

          {etapa === "dia" && agenda && servico && (
            <>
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
              {!data && <Texto cor="conteudoSuave">Escolha um dia com horário para ver os inícios possíveis.</Texto>}
              {data && (
                <Texto variante="corpoForte">
                  Horários de {rotuloData(data)}
                </Texto>
              )}
              {data && erroHorarios && <Aviso tom="erro">{erroHorarios}</Aviso>}
              {data && !erroHorarios && horarios?.data !== data && <ActivityIndicator color={Cores.marca} />}
              {data && horarios?.data === data && horarios.lista.length === 0 && <Aviso>Nenhum horário disponível neste dia. Escolha outro dia.</Aviso>}
              {data && horarios?.data === data && horarios.lista.length > 0 && (
                <View style={estilos.horarios} accessibilityRole="radiogroup" accessibilityLabel="Horários disponíveis">
                  {horarios.lista.map((item) => (
                    <Pressable
                      key={item.inicio}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: horario?.inicio === item.inicio }}
                      onPress={() => escolherHorario(item)}
                      style={[estilos.horario, horario?.inicio === item.inicio && estilos.horarioEscolhido]}
                    >
                      <Texto variante="corpoMedio" cor={horario?.inicio === item.inicio ? "marcaConteudo" : "conteudo"}>
                        {item.hora}
                      </Texto>
                    </Pressable>
                  ))}
                </View>
              )}
            </>
          )}

          {etapa === "revisao" && servico && data && horario && (
            <>
              <Resumo profissional={profissional} cliente={cliente} servico={servico} data={data} hora={horario.hora} />
              <CampoTexto
                rotulo="Observação (opcional)"
                placeholder={modoProfissional ? "Ex.: Combinado pela conversa." : PLACEHOLDER_OBSERVACAO_CLIENTE}
                multiline
                maxLength={OBSERVACAO_AGENDAMENTO_TAMANHO_MAXIMO}
                editable={!enviando}
                value={observacao}
                onChangeText={setObservacao}
                style={estilos.observacao}
              />
              {erroConfirmacao && <Aviso tom="erro">{erroConfirmacao}</Aviso>}
            </>
          )}

          {etapa === "confirmado" && confirmado && (
            <View style={estilos.confirmado}>
              <View style={estilos.selo}>
                <Icone nome="check" tamanho={28} cor="marca" />
              </View>
              <Resumo profissional={confirmado.profissional} cliente={modoProfissional ? confirmado.cliente : null} servico={confirmado.servico} data={confirmado.data} hora={confirmado.hora} />
              <Texto cor="conteudoSuave" style={estilos.centro}>
                {modoProfissional ? `${confirmado.cliente.nomeExibicao} recebe o aviso no Jaaa. O atendimento já está na sua Agenda.` : "Você acompanha, reagenda ou cancela em Perfil › Seus agendamentos."}
              </Texto>
            </View>
          )}
        </ScrollView>

        {(etapa === "revisao" || etapa === "confirmado") && (
          <View style={[estilos.rodape, { paddingBottom: Math.max(bottom, Espaco.tres) }]}>
            {etapa === "revisao" ? (
              <Botao rotulo="Confirmar agendamento" carregando={enviando} textoCarregando="Confirmando…" disabled={enviando} onPress={() => void confirmar()} />
            ) : (
              // Já está agendado: aqui só se sai (o mesmo do X e do Voltar do Android), nunca um segundo "confirmar".
              <Botao rotulo="Fechar" aparencia="secundario" onPress={aoFechar} />
            )}
          </View>
        )}
      </View>
    </Modal>
  );
}

const DIAS_DA_SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];

// Um QUADRADO arredondado por dia, de cor cheia e número forte: os estados se distinguem de longe.
const ESTILO_DIA = {
  "com-horario": { fundo: "marcaForte", texto: "marcaConteudo" },
  "sem-horario": { fundo: "conteudoSuave", texto: "marcaConteudo" },
  hoje: { fundo: "ouro", texto: "marcaSuaveConteudo" },
  fora: { fundo: "superficieSuave", texto: "conteudoSuave" },
  verificando: { fundo: "realce", texto: "conteudoSuave" },
} as const satisfies Record<string, { fundo: Cor; texto: Cor }>;

/**
 * Um mês por vez: os da janela da API e mais um depois dela, só para ver (`mesesDoCalendario`). Cada dia mostra o que o SERVIDOR respondeu para o
 * serviço: com horário (fundo suave da marca, número forte e um ponto — forma, não só cor), sem horário
 * (número simples, sem fundo, desabilitado) ou fora da janela (bem apagado). O escolhido é o círculo cheio.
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
  primeiraData: string;
  ultimaData: string;
  dias: DiasComHorario;
  selecionada: string | null;
  aoEscolher: (data: string) => void;
}) {
  const mes = meses[indice];
  if (!mes) return null;
  // "Veja o próximo mês" só quando o próximo ainda está DENTRO da janela (o mês extra é só para ver).
  const aviso = avisoDoMes(mes, dias, indice < mesesDaJanela(primeiraData, ultimaData).length - 1, ultimaData);
  const depoisDaJanela = avisoDiasDepoisDaJanela(mes, ultimaData);
  const navegacao = navegacaoDoMes(indice, meses.length);
  return (
    <View style={estilos.calendario}>
      {/* Setas SEMPRE à vista (desabilitadas nas pontas); a linha de baixo diz até quando se marca. */}
      <View style={estilos.linhaMes}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mês anterior"
          accessibilityState={{ disabled: !navegacao.anterior }}
          disabled={!navegacao.anterior}
          hitSlop={4}
          onPress={() => aoMudarIndice(indice - 1)}
          style={[estilos.botaoIcone, !navegacao.anterior && estilos.apagado]}
        >
          <Icone nome="voltar" tamanho={20} cor="conteudo" />
        </Pressable>
        <View style={estilos.mes} accessibilityLiveRegion="polite">
          <Texto variante="corpoForte" style={estilos.centro}>
            {rotuloMes(mes)}
          </Texto>
          <Texto variante="pequeno" cor="conteudoSuave" style={estilos.centro}>
            {textoLimiteDaJanela(ultimaData)}
          </Texto>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Próximo mês"
          accessibilityState={{ disabled: !navegacao.proximo }}
          disabled={!navegacao.proximo}
          hitSlop={4}
          onPress={() => aoMudarIndice(indice + 1)}
          style={[estilos.botaoIcone, !navegacao.proximo && estilos.apagado]}
        >
          <Icone nome="seta" tamanho={20} cor="conteudo" />
        </Pressable>
      </View>
      <View style={estilos.semana}>
        {DIAS_DA_SEMANA.map((letra, posicao) => (
          <Texto key={posicao} variante="pequeno" cor="conteudoSuave" style={estilos.celulaCabecalho}>
            {letra}
          </Texto>
        ))}
      </View>
      {semanasDoMes(mes).map((semana, linha) => (
        <View key={linha} style={estilos.semana}>
          {semana.map((data, posicao) => {
            if (!data) return <View key={posicao} style={estilos.celula} />;
            const situacao = situacaoDoDia(data, primeiraData, ultimaData, dias);
            const tocavel = diaTocavel(situacao);
            const escolhido = data === selecionada;
            const hoje = data === primeiraData;
            // A cor é SEMPRE a disponibilidade real; "hoje" é uma moldura dourada à parte (como na Web).
            const estado = situacao;
            return (
              <View key={data} style={estilos.celula}>
                {/* Moldura (contorno escuro só no escolhido) + quadrado cheio com a cor do estado. */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={rotuloAcessivelDoDia(rotuloData(data), situacao, hoje)}
                  accessibilityState={{ disabled: !tocavel, selected: escolhido }}
                  disabled={!tocavel}
                  onPress={() => aoEscolher(data)}
                  style={[estilos.dia, escolhido ? estilos.diaEscolhido : hoje ? estilos.diaHoje : null]}
                >
                  <View style={[estilos.quadradoDia, { backgroundColor: Cores[ESTILO_DIA[estado].fundo] }]}>
                    <Texto variante={estado === "fora" || estado === "verificando" ? "corpo" : "corpoForte"} cor={ESTILO_DIA[estado].texto}>
                      {Number(data.slice(8, 10))}
                    </Texto>
                  </View>
                </Pressable>
              </View>
            );
          })}
        </View>
      ))}
      {/* Legenda com as MESMAS cores e formato dos dias (não só o nome do estado). */}
      <View style={estilos.legenda}>
        {LEGENDA_CALENDARIO.map((item) => (
          <View key={item.estado} style={estilos.itemLegenda}>
            <View style={[estilos.amostraLegenda, item.estado === "hoje" ? estilos.amostraHoje : { backgroundColor: Cores[ESTILO_DIA[item.estado].fundo] }]} />
            <Texto variante="pequeno">{item.rotulo}</Texto>
          </View>
        ))}
      </View>
      {depoisDaJanela && (
        <Texto variante="pequeno" cor="conteudoSuave">
          {depoisDaJanela}
        </Texto>
      )}
      {/* Hoje sem nenhum horário restante (expediente acabou, ocupado, antecedência): dito, não só pintado. */}
      {dias !== null && dias !== "erro" && !dias.has(primeiraData) && mes.ano === Number(primeiraData.slice(0, 4)) && mes.mes === Number(primeiraData.slice(5, 7)) && (
        <Texto variante="pequeno" cor="conteudoSuave">
          Hoje não há mais horários disponíveis.
        </Texto>
      )}
      {(dias === null || dias === "erro" || aviso) && (
        <View style={estilos.avisoCalendario} accessibilityLiveRegion="polite">
          <Texto cor={aviso && dias !== null && dias !== "erro" ? "conteudo" : "conteudoSuave"}>
            {dias === null ? "Verificando os dias com horário…" : dias === "erro" ? "Não foi possível verificar os dias agora. Toque num dia para ver os horários." : aviso}
          </Texto>
        </View>
      )}
    </View>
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
  const parte = cliente ?? profissional;
  return (
    <View style={estilos.resumo}>
      <LinhaResumo rotulo={cliente ? "Cliente" : "Profissional"} valor={`${parte.nomeExibicao} · @${parte.nomeUsuario}`} />
      <LinhaResumo rotulo="Serviço" valor={servico.nome} />
      <LinhaResumo rotulo="Valor" valor={precoEDuracao(servico)} />
      <LinhaResumo rotulo="Quando" valor={`${rotuloData(data)} às ${hora}`} />
    </View>
  );
}

function LinhaResumo({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <View>
      <Texto variante="pequeno" cor="conteudoSuave">
        {rotulo}
      </Texto>
      <Texto variante="corpoMedio">{valor}</Texto>
    </View>
  );
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  tela: { backgroundColor: Cores.fundo, flex: 1 },
  cabecalho: { alignItems: "center", backgroundColor: Cores.superficie, borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: Espaco.dois, paddingHorizontal: Espaco.dois, paddingVertical: Espaco.dois },
  botaoIcone: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  apagado: { opacity: 0.3 },
  conteudo: { gap: Espaco.tres, padding: Espaco.quatro },
  servico: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, gap: Espaco.um, padding: Espaco.quatro },
  pressionado: { opacity: 0.7 },
  linhaServico: { alignItems: "baseline", flexDirection: "row", gap: Espaco.dois },
  calendario: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, gap: Espaco.um, padding: Espaco.dois },
  linhaMes: { alignItems: "center", flexDirection: "row" },
  mes: { alignItems: "center", flex: 1 },
  semana: { flexDirection: "row" },
  celulaCabecalho: { flex: 1, textAlign: "center" },
  celula: { alignItems: "center", flex: 1, paddingVertical: 2 },
  // Área de toque de 44; a moldura transparente vira o contorno escuro do dia escolhido.
  dia: { borderColor: "transparent", borderRadius: Raio.bloco, borderWidth: 3, height: ALTURA_TOQUE, padding: 2, width: ALTURA_TOQUE },
  diaEscolhido: { borderColor: Cores.conteudo },
  diaHoje: { borderColor: Cores.ouro },
  amostraHoje: { backgroundColor: Cores.superficie, borderColor: Cores.ouro, borderWidth: 2 },
  quadradoDia: { alignItems: "center", borderRadius: Raio.compacto, flex: 1, justifyContent: "center" },
  legenda: { columnGap: Espaco.quatro, flexDirection: "row", flexWrap: "wrap", paddingHorizontal: Espaco.dois, paddingTop: Espaco.dois, rowGap: Espaco.dois },
  itemLegenda: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  amostraLegenda: { borderRadius: 4, height: 16, width: 16 },
  avisoCalendario: { paddingHorizontal: Espaco.dois, paddingTop: Espaco.um },
  horarios: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  horario: { alignItems: "center", backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, width: "22%" },
  horarioEscolhido: { backgroundColor: Cores.marca, borderColor: Cores.marca },
  resumo: { alignSelf: "stretch", backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, gap: Espaco.dois, padding: Espaco.quatro },
  observacao: { minHeight: 88, paddingVertical: Espaco.dois, textAlignVertical: "top" },
  confirmado: { alignItems: "center", gap: Espaco.tres },
  selo: { alignItems: "center", backgroundColor: Cores.marcaSuave, borderRadius: 999, height: 56, justifyContent: "center", width: 56 },
  centro: { textAlign: "center" },
  rodape: { backgroundColor: Cores.superficie, borderTopColor: Cores.borda, borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: Espaco.quatro, paddingTop: Espaco.tres },
});
