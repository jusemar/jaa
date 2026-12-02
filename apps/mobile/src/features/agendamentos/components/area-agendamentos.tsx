import { formatarDuracaoMinutos, type Agendamento, type DetalheAgendamento, type DisponibilidadeServico, type PapelNoAgendamento } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { Aviso, Cartao, EstadoVazio, Secao, Selo } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Calendario, FluxoAgendar } from "@/features/agendar/components/fluxo-agendar";
import { MinhasFilas } from "@/features/atendimentos/components/ferramentas-do-dia";
import { OperacaoDoAtendimento } from "@/features/atendimentos/components/operacao-do-atendimento";
import { FluxoAgendarEquipe } from "@/features/equipe/components/fluxo-agendar-equipe";
import { chaveDoMes, mesesDoCalendario, type DiasComHorario } from "@/features/agendar/lib/fluxo-agendar";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { diasParaReagendar, horariosParaReagendar, listarAgendamentos, mudarAgendamento, obterAgendamento, reagendar, type AcaoDeMudanca } from "../lib/api-agendamentos";
import { ROTULO_ACAO, ROTULO_STATUS_AGENDAMENTO, TOM_STATUS, descreverEvento, outraParte, quandoAgendamento, textoCancelamento, textoPrazoAlteracao } from "../lib/apresentacao-agendamentos";
import { formatarTelefoneClienteExterno } from "@jaa/contratos";

type Situacao = "proximos" | "anteriores";

/**
 * AGENDAMENTOS de um LADO — as mesmas regras da Web: Próximos e Anteriores; tocar abre o detalhe NO
 * PRÓPRIO item (histórico e só as ações que o servidor permite agora). Confirmações pelo `Alert`, como
 * no resto do app; reagendar = o MESMO calendário do agendar (dias com horário) → horários livres → confirmar.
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
      if (!resposta.ok) return setErro(resposta.mensagem);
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
    <Secao titulo={titulo} descricao={descricao}>
      {papel === "cliente" && <MinhasFilas />}
      <View style={estilos.abas} accessibilityRole="tablist">
        {(
          [
            ["proximos", "Próximos"],
            ["anteriores", "Anteriores"],
          ] as const
        ).map(([valor, rotulo]) => (
          <Pressable
            key={valor}
            accessibilityRole="tab"
            accessibilityState={{ selected: situacao === valor }}
            onPress={() => {
              setItens(null);
              setAbertoId(null);
              setSituacao(valor);
            }}
            style={[estilos.aba, situacao === valor && estilos.abaAtual]}
          >
            <Texto variante="corpoMedio" cor={situacao === valor ? "marca" : "conteudoSuave"}>
              {rotulo}
            </Texto>
          </Pressable>
        ))}
      </View>

      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!erro && itens === null && <ActivityIndicator color={Cores.marca} />}
      {itens?.length === 0 && (
        <EstadoVazio
          titulo={situacao === "proximos" ? "Nenhum agendamento próximo" : "Nada por aqui ainda"}
          descricao={situacao === "proximos" ? "Quando houver um horário marcado, ele aparece aqui." : "Agendamentos passados, cancelados ou concluídos aparecem aqui."}
        />
      )}
      {itens?.map((agendamento) => (
        <Cartao key={agendamento.id} style={estilos.cartao}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: abertoId === agendamento.id }} onPress={() => setAbertoId(abertoId === agendamento.id ? null : agendamento.id)} style={estilos.resumo}>
            <View style={estilos.flex}>
              <Texto variante="corpoForte">{agendamento.servico.nome}</Texto>
              <Texto>{quandoAgendamento(agendamento)}</Texto>
              <Texto cor="conteudoSuave" numberOfLines={1}>
                {papel === "cliente" ? "com " : ""}
                {outraParte(agendamento).nomeExibicao}
              </Texto>
            </View>
            <Selo rotulo={ROTULO_STATUS_AGENDAMENTO[agendamento.status]} tom={TOM_STATUS[agendamento.status]} />
          </Pressable>
          {abertoId === agendamento.id && <Detalhe papel={papel} agendamentoId={agendamento.id} aoMudar={() => void carregar(situacao, 0)} />}
        </Cartao>
      ))}
      {temMais && <Botao rotulo="Ver mais" aparencia="secundario" compacto onPress={() => void carregar(situacao, pagina + 1)} />}
    </Secao>
  );
}

const TITULO_CONFIRMACAO: Record<AcaoDeMudanca, string> = {
  cancelar: "Cancelar este agendamento?",
  concluir: "Marcar como concluído?",
  "nao-compareceu": "Marcar que o cliente não compareceu?",
};

export function Detalhe({ papel, agendamentoId, aoMudar }: { papel: PapelNoAgendamento; agendamentoId: string; aoMudar: () => void }) {
  const [detalhe, setDetalhe] = useState<DetalheAgendamento | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [reagendando, setReagendando] = useState(false);
  const [retorno, setRetorno] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState("");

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
  }, [papel, agendamentoId]);

  function adotar(novo: DetalheAgendamento) {
    setDetalhe(novo);
    setReagendando(false);
    aoMudar();
  }

  function aplicar(acao: AcaoDeMudanca, comMotivo?: string) {
    setOcupado(true);
    void mudarAgendamento(papel, agendamentoId, acao, comMotivo ? { motivo: comMotivo } : undefined).then((resposta) => {
      setOcupado(false);
      if (resposta.ok) adotar(resposta.dados);
      else Alert.alert("Não foi possível concluir", resposta.mensagem);
    });
  }

  function confirmar(acao: AcaoDeMudanca) {
    if (!detalhe) return;
    const { agendamento } = detalhe;
    Alert.alert(TITULO_CONFIRMACAO[acao], `${agendamento.servico.nome} · ${quandoAgendamento(agendamento)}.${acao === "cancelar" ? " O horário fica livre para outras pessoas." : ""}`, [
      { text: "Voltar", style: "cancel" },
      {
        text: acao === "cancelar" ? "Cancelar agendamento" : "Confirmar",
        style: acao === "cancelar" ? "destructive" : "default",
        onPress: () => aplicar(acao),
      },
    ]);
  }

  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!detalhe) return <ActivityIndicator color={Cores.marca} />;
  const { agendamento } = detalhe;
  const historico = detalhe.historicoOperacional ?? detalhe.historico;
  const outra = outraParte(agendamento);

  if (reagendando) return <Reagendar papel={papel} agendamento={agendamento} aoReagendar={adotar} aoVoltar={() => setReagendando(false)} />;

  return (
    <View style={estilos.detalhe}>
      {textoCancelamento(agendamento) && <Texto cor="conteudoSuave">{textoCancelamento(agendamento)}</Texto>}
      {/* Cliente sem conta no Jaaa: sem @usuario; o telefone (se houver) só para quem administra. */}
      <Linha
        rotulo={papel === "cliente" ? "Profissional" : "Cliente"}
        valor={
          agendamento.clienteExterno && papel !== "cliente"
            ? `${outra.nomeExibicao} · sem conta no Jaaa${agendamento.clienteExterno.telefone ? ` · ${formatarTelefoneClienteExterno(agendamento.clienteExterno.telefone)}` : ""}`
            : `${outra.nomeExibicao} · @${outra.nomeUsuario}`
        }
      />
      <Linha rotulo="Serviço" valor={`${agendamento.servico.nome} · ${agendamento.atividade.nome}`} />
      <Linha rotulo="Valor" valor={`${formatarPrecoCentavos(agendamento.servico.precoCentavos)} · ${formatarDuracaoMinutos(agendamento.servico.duracaoMinutos)}`} />
      {agendamento.observacao && <Linha rotulo="Observação" valor={agendamento.observacao} />}

      <OperacaoDoAtendimento papel={papel} agendamento={agendamento} adotar={adotar} concluir={(formaPagamento) => mudarAgendamento(papel, agendamentoId, "concluir", formaPagamento ? { formaPagamento } : undefined)} aoAgendarRetorno={() => setRetorno(true)} />

      {textoPrazoAlteracao(agendamento) && <Texto variante="pequeno" cor="conteudoSuave">{textoPrazoAlteracao(agendamento)}</Texto>}

      {agendamento.acoes.length > 0 && (
        <View style={estilos.acoes}>
          {agendamento.acoes.includes("reagendar") && <Botao rotulo={ROTULO_ACAO.reagendar} aparencia="secundario" compacto disabled={ocupado} onPress={() => setReagendando(true)} />}
          {/* Concluir direto (sem iniciar) segue valendo; em atendimento, a ação principal já é essa. */}
          {agendamento.acoes.includes("concluir") && agendamento.operacao?.etapa !== "em_atendimento" && <Botao rotulo={ROTULO_ACAO.concluir} aparencia="secundario" compacto disabled={ocupado} onPress={() => aplicar("concluir")} />}
          {agendamento.acoes.includes("nao_compareceu") && <Botao rotulo={ROTULO_ACAO.nao_compareceu} aparencia="secundario" compacto disabled={ocupado} onPress={() => confirmar("nao-compareceu")} />}
          {agendamento.acoes.includes("cancelar") && <Botao rotulo={ROTULO_ACAO.cancelar} aparencia="perigo" compacto disabled={ocupado} onPress={() => setCancelando(true)} />}
        </View>
      )}

      {cancelando && (
        <View style={estilos.detalhe}>
          <Texto>O horário fica livre para outras pessoas.</Texto>
          <CampoTexto rotulo="Motivo (opcional)" maxLength={200} value={motivo} onChangeText={setMotivo} />
          <Botao rotulo="Cancelar agendamento" aparencia="perigo" carregando={ocupado} onPress={() => aplicar("cancelar", motivo.trim() || undefined)} />
          <Botao rotulo="Voltar" aparencia="discreto" onPress={() => setCancelando(false)} />
        </View>
      )}

      {retorno && <AgendarRetorno agendamento={agendamento} papel={papel} aoFechar={() => setRetorno(false)} />}

      <Texto variante="corpoForte">Histórico</Texto>
      <View style={estilos.historico}>
        {historico.map((evento, indice) => {
          const linha = descreverEvento(evento, agendamento.fusoHorario);
          return (
            <View key={indice}>
              <Texto>{linha.titulo}</Texto>
              <Texto variante="pequeno" cor="conteudoSuave">
                {linha.quando}
              </Texto>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** "AGENDAR RETORNO": um atendimento NOVO, já com cliente, profissional e serviço; o original continua concluído. */
function AgendarRetorno({ agendamento, papel, aoFechar }: { agendamento: Agendamento; papel: PapelNoAgendamento; aoFechar: () => void }) {
  const dados = agendamento.operacao?.retorno;
  const cliente = { identidadeId: agendamento.cliente.identidadeId, nomeExibicao: agendamento.cliente.nomeExibicao, nomeUsuario: agendamento.cliente.nomeUsuario };
  if (papel === "empresa" && agendamento.empresa && dados?.empresaId) {
    return <FluxoAgendarEquipe empresaIdentidadeId={agendamento.empresa.identidadeId} quem={{ quem: "empresa", empresaId: dados.empresaId }} euIdentidadeId={agendamento.empresa.identidadeId} retorno={{ cliente, ofertaId: dados.ofertaId, retornoDeId: agendamento.id }} aoFechar={aoFechar} />;
  }
  return <FluxoAgendar profissional={agendamento.profissional} cliente={cliente} retorno={{ servicoId: dados?.servicoId ?? null, retornoDeId: agendamento.id }} aoFechar={aoFechar} />;
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <View>
      <Texto variante="pequeno" cor="conteudoSuave">
        {rotulo}
      </Texto>
      <Texto>{valor}</Texto>
    </View>
  );
}

function Reagendar({ papel, agendamento, aoReagendar, aoVoltar }: { papel: PapelNoAgendamento; agendamento: Agendamento; aoReagendar: (detalhe: DetalheAgendamento) => void; aoVoltar: () => void }) {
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
    <View style={estilos.detalhe}>
      <Texto variante="corpoForte">Reagendar</Texto>
      <Texto cor="conteudoSuave">
        Agora: {quandoAgendamento(agendamento)}. O serviço continua o mesmo ({formatarDuracaoMinutos(agendamento.servico.duracaoMinutos)}, {formatarPrecoCentavos(agendamento.servico.precoCentavos)}).
      </Texto>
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
        !erro && (
          <View style={estilos.carregando} accessibilityLiveRegion="polite">
            <ActivityIndicator color={Cores.marca} />
            <Texto cor="conteudoSuave">Verificando os dias com horário…</Texto>
          </View>
        )
      )}
      {data && !disponibilidade && !erro && (
        <View style={estilos.carregando} accessibilityLiveRegion="polite">
          <ActivityIndicator color={Cores.marca} />
          <Texto cor="conteudoSuave">Carregando horários…</Texto>
        </View>
      )}
      {data && disponibilidade && horarios.length === 0 && <Texto cor="conteudoSuave">Nenhum horário livre nesta data. Escolha outra.</Texto>}
      {horarios.length > 0 && (
        <View style={estilos.horarios} accessibilityRole="radiogroup" accessibilityLabel="Horários livres">
          {horarios.map((horario) => (
            <Pressable
              key={horario.inicio}
              accessibilityRole="radio"
              accessibilityState={{ checked: escolhido === horario.inicio }}
              onPress={() => setEscolhido(horario.inicio)}
              style={[estilos.horario, escolhido === horario.inicio && estilos.horarioEscolhido]}
            >
              <Texto variante="corpoMedio" cor={escolhido === horario.inicio ? "marca" : "conteudo"}>
                {horario.hora}
              </Texto>
            </Pressable>
          ))}
        </View>
      )}
      <View style={estilos.acoes}>
        <Botao rotulo="Confirmar novo horário" carregando={ocupado} textoCarregando="Reagendando…" disabled={!escolhido || ocupado} onPress={() => void confirmar()} />
        <Botao rotulo="Voltar" aparencia="discreto" disabled={ocupado} onPress={aoVoltar} />
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  carregando: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  flex: { flex: 1, minWidth: 0 },
  abas: { flexDirection: "row", gap: Espaco.dois },
  aba: { alignItems: "center", borderColor: Cores.borda, borderRadius: 999, borderWidth: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.quatro },
  abaAtual: { backgroundColor: Cores.marcaSuave, borderColor: Cores.marca },
  cartao: { gap: Espaco.tres, padding: Espaco.quatro },
  resumo: { alignItems: "flex-start", flexDirection: "row", gap: Espaco.tres },
  detalhe: { borderTopColor: Cores.borda, borderTopWidth: StyleSheet.hairlineWidth, gap: Espaco.tres, paddingTop: Espaco.tres },
  acoes: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  historico: { borderLeftColor: Cores.borda, borderLeftWidth: 2, gap: Espaco.dois, paddingLeft: Espaco.tres },
  horarios: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  horario: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, minWidth: 72, paddingHorizontal: Espaco.tres },
  horarioEscolhido: { backgroundColor: Cores.marcaSuave, borderColor: Cores.marca },
});
