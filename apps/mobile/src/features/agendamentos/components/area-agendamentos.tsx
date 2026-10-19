import { formatarDuracaoMinutos, type Agendamento, type DetalheAgendamento, type DisponibilidadeServico, type PapelNoAgendamento } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Aviso, Cartao, EstadoVazio, Secao, Selo } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { dataDoCampo, dataParaCampo, mascararData } from "@/features/pedidos/lib/paginacao-pedidos";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { horariosParaReagendar, listarAgendamentos, mudarAgendamento, obterAgendamento, reagendar, type AcaoDeMudanca } from "../lib/api-agendamentos";
import { ROTULO_ACAO, ROTULO_STATUS_AGENDAMENTO, TOM_STATUS, descreverEvento, outraParte, quandoAgendamento, textoCancelamento, textoPrazoAlteracao } from "../lib/apresentacao-agendamentos";

type Situacao = "proximos" | "anteriores";

/**
 * AGENDAMENTOS de um LADO — as mesmas regras da Web: Próximos e Anteriores; tocar abre o detalhe NO
 * PRÓPRIO item (histórico e só as ações que o servidor permite agora). Confirmações pelo `Alert`, como
 * no resto do app; reagendar = nova data (DD/MM/AAAA) → horários livres → confirmar.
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

  function confirmar(acao: AcaoDeMudanca) {
    if (!detalhe) return;
    const { agendamento } = detalhe;
    Alert.alert(TITULO_CONFIRMACAO[acao], `${agendamento.servico.nome} · ${quandoAgendamento(agendamento)}.${acao === "cancelar" ? " O horário fica livre para outras pessoas." : ""}`, [
      { text: "Voltar", style: "cancel" },
      {
        text: acao === "cancelar" ? "Cancelar agendamento" : "Confirmar",
        style: acao === "cancelar" ? "destructive" : "default",
        onPress: () => {
          setOcupado(true);
          void mudarAgendamento(papel, agendamentoId, acao).then((resposta) => {
            setOcupado(false);
            if (resposta.ok) adotar(resposta.dados);
            else Alert.alert("Não foi possível concluir", resposta.mensagem);
          });
        },
      },
    ]);
  }

  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!detalhe) return <ActivityIndicator color={Cores.marca} />;
  const { agendamento, historico } = detalhe;
  const outra = outraParte(agendamento);

  if (reagendando) return <Reagendar papel={papel} agendamento={agendamento} aoReagendar={adotar} aoVoltar={() => setReagendando(false)} />;

  return (
    <View style={estilos.detalhe}>
      {textoCancelamento(agendamento) && <Texto cor="conteudoSuave">{textoCancelamento(agendamento)}</Texto>}
      <Linha rotulo={papel === "cliente" ? "Profissional" : "Cliente"} valor={`${outra.nomeExibicao} · @${outra.nomeUsuario}`} />
      <Linha rotulo="Serviço" valor={`${agendamento.servico.nome} · ${agendamento.atividade.nome}`} />
      <Linha rotulo="Valor" valor={`${formatarPrecoCentavos(agendamento.servico.precoCentavos)} · ${formatarDuracaoMinutos(agendamento.servico.duracaoMinutos)}`} />
      {agendamento.observacao && <Linha rotulo="Observação" valor={agendamento.observacao} />}

      {textoPrazoAlteracao(agendamento) && <Texto variante="pequeno" cor="conteudoSuave">{textoPrazoAlteracao(agendamento)}</Texto>}

      {agendamento.acoes.length > 0 && (
        <View style={estilos.acoes}>
          {agendamento.acoes.includes("reagendar") && <Botao rotulo={ROTULO_ACAO.reagendar} aparencia="secundario" compacto disabled={ocupado} onPress={() => setReagendando(true)} />}
          {agendamento.acoes.includes("concluir") && <Botao rotulo={ROTULO_ACAO.concluir} aparencia="secundario" compacto disabled={ocupado} onPress={() => confirmar("concluir")} />}
          {agendamento.acoes.includes("nao_compareceu") && <Botao rotulo={ROTULO_ACAO.nao_compareceu} aparencia="secundario" compacto disabled={ocupado} onPress={() => confirmar("nao-compareceu")} />}
          {agendamento.acoes.includes("cancelar") && <Botao rotulo={ROTULO_ACAO.cancelar} aparencia="perigo" compacto disabled={ocupado} onPress={() => confirmar("cancelar")} />}
        </View>
      )}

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
  const [campoData, setCampoData] = useState(dataParaCampo(agendamento.data));
  const [disponibilidade, setDisponibilidade] = useState<DisponibilidadeServico | null>(null);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const data = dataDoCampo(campoData);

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
    if (!escolhido) return;
    setOcupado(true);
    const resposta = await reagendar(papel, agendamento.id, escolhido);
    setOcupado(false);
    if (resposta.ok) return aoReagendar(resposta.dados);
    setErro(resposta.mensagem);
    // O horário pode ter sido ocupado nesse meio-tempo: a lista é relida.
    if (data) {
      const nova = await horariosParaReagendar(papel, agendamento.id, data);
      if (nova.ok) setDisponibilidade(nova.dados);
    }
    setEscolhido(null);
  }

  const horarios = (disponibilidade?.horarios ?? []).filter((horario) => horario.inicio !== agendamento.inicio);

  return (
    <View style={estilos.detalhe}>
      <Texto variante="corpoForte">Reagendar</Texto>
      <Texto cor="conteudoSuave">
        Agora: {quandoAgendamento(agendamento)}. O serviço continua o mesmo ({formatarDuracaoMinutos(agendamento.servico.duracaoMinutos)}, {formatarPrecoCentavos(agendamento.servico.precoCentavos)}).
      </Texto>
      <CampoTexto rotulo="Nova data" placeholder="DD/MM/AAAA" keyboardType="number-pad" maxLength={10} value={campoData} onChangeText={(texto) => setCampoData(mascararData(texto))} />
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {data !== "" && disponibilidade && horarios.length === 0 && <Texto cor="conteudoSuave">Nenhum horário livre nesta data. Escolha outra.</Texto>}
      {data !== "" && horarios.length > 0 && (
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
