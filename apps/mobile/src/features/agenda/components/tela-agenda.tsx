import { somarDias, type AgendaDoDia, type ResumoMesAgenda } from "@jaa/contratos";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Aviso, Cartao, EstadoVazio, Selo } from "@/components/ui/superficies";
import { Tela } from "@/components/ui/tela";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { AreaAgendamentos, Detalhe } from "@/features/agendamentos/components/area-agendamentos";
import { FluxoAgendar } from "@/features/agendar/components/fluxo-agendar";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";
import { ROTULO_STATUS_AGENDAMENTO, TOM_STATUS } from "@/features/agendamentos/lib/apresentacao-agendamentos";
import { rotuloMes, semanasDoMes } from "@/features/agendar/lib/fluxo-agendar";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { adicionarBloqueioAgenda, removerBloqueioAgenda } from "@/features/profissional/lib/api-perfil-profissional";
import { mascararHora } from "@/features/profissional/lib/apresentacao-perfil-profissional";
import { useAreas } from "@/features/navegacao/components/provedor-areas";
import { buscarAgendaDoDia, buscarResumoDoMes } from "../lib/api-agenda";
import { ConfiguracaoAgenda, type ConfiguracaoDaAgenda } from "./configuracao-agenda";
import { arrumarDia, linhaServico, mesDe, mesVizinho, textoBloqueio, tituloDoDia, type BloqueioDoDia } from "../lib/apresentacao-agenda";
import { CartaoAvisosNoCelular } from "@/features/push/components/avisos-no-celular";

type Modo = "dia" | "proximos" | "mes";

export type SecaoAgenda = "agenda" | ConfiguracaoDaAgenda;

// Navegação INTERNA da aba: a operação (Agenda) e a configuração dela, uma de cada vez (como na Web).
export const SECOES_AGENDA: readonly { id: SecaoAgenda; rotulo: string }[] = [
  { id: "agenda", rotulo: "Agenda" },
  { id: "regras", rotulo: "Regras" },
  { id: "bloqueios", rotulo: "Bloqueios" },
  { id: "lembretes", rotulo: "Lembretes" },
];

/**
 * AGENDA no app — reservas e compromissos, separados do Perfil Profissional (a mesma da Web):
 * - Agenda: a operação, pensada para leitura rápida e toque: abre em HOJE, com os atendimentos em ordem
 *   e os bloqueios no meio deles. Tocar num atendimento abre o detalhe (histórico e as ações que o
 *   servidor permite) no próprio cartão;
 * - Regras, Bloqueios e Lembretes: como a agenda recebe reservas (`ConfiguracaoAgenda`).
 * Serviços e horários de atendimento continuam em cada atividade (aba Profissional).
 */
export function TelaAgenda({ secaoInicial = "agenda" }: { secaoInicial?: SecaoAgenda | undefined }) {
  const { ativa } = useIdentidadeAtiva();
  const { abrirArea } = useAreas();
  const [secao, setSecao] = useState<SecaoAgenda>(secaoInicial);
  const [modo, setModo] = useState<Modo>("dia");
  const [data, setData] = useState<string | null>(null);
  // "+ Agendar": o profissional agenda um cliente (combinou direto com ele). Depois, o dia é relido.
  const [agendando, setAgendando] = useState(false);
  const [versao, setVersao] = useState(0);

  return (
    <Tela>
      <View style={estilos.cabecalho}>
        <View style={estilos.flex}>
          <Texto variante="titulo">Agenda</Texto>
          <Texto cor="conteudoSuave">Seus atendimentos e como você recebe reservas. Serviços e horários de atendimento ficam em cada atividade.</Texto>
        </View>
      </View>
      <View style={estilos.acoes}>
        <Botao rotulo="+ Agendar" compacto onPress={() => setAgendando(true)} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" contentContainerStyle={estilos.secoes}>
        {SECOES_AGENDA.map((item) => (
          <Pressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected: secao === item.id }} onPress={() => setSecao(item.id)} style={[estilos.secao, secao === item.id && estilos.secaoAtual]}>
            <Texto variante={secao === item.id ? "corpoForte" : "corpoMedio"} cor={secao === item.id ? "conteudo" : "conteudoSuave"}>
              {item.rotulo}
            </Texto>
          </Pressable>
        ))}
      </ScrollView>
      {secao !== "agenda" && <ConfiguracaoAgenda parte={secao} aoAbrirProfissional={() => abrirArea("profissional", { secao: "atividades" })} />}
      {/* Quem tem agenda quer saber de agendamentos com o app fechado: o lugar certo para oferecer. */}
      <CartaoAvisosNoCelular />
      {agendando && ativa?.tipo === "pessoal" && (
        <FluxoAgendar
          profissional={{ identidadeId: ativa.identidadeId, nomeExibicao: ativa.nomeExibicao, nomeUsuario: ativa.nomeUsuario }}
          cliente="escolher"
          aoAgendar={() => setVersao((atual) => atual + 1)}
          aoFechar={() => setAgendando(false)}
        />
      )}

      {secao === "agenda" && (
      <View style={estilos.modos} accessibilityRole="tablist">
        {(
          [
            ["dia", "Dia"],
            ["proximos", "Próximos"],
            ["mes", "Mês"],
          ] as const
        ).map(([valor, rotulo]) => (
          <Pressable key={valor} accessibilityRole="tab" accessibilityState={{ selected: modo === valor }} onPress={() => setModo(valor)} style={[estilos.modo, modo === valor && estilos.modoAtual]}>
            <Texto variante="corpoMedio" cor={modo === valor ? "marca" : "conteudoSuave"}>
              {rotulo}
            </Texto>
          </Pressable>
        ))}
      </View>
      )}

      {secao === "agenda" && modo === "dia" && <VisaoDoDia key={versao} data={data} aoMudarData={setData} aoVerProximos={() => setModo("proximos")} />}
      {secao === "agenda" && modo === "proximos" && <AreaAgendamentos papel="profissional" titulo="Próximos atendimentos" descricao="Em Anteriores, os que já passaram ou foram cancelados." />}
      {secao === "agenda" && modo === "mes" && (
        <VisaoDoMes
          dataInicial={data}
          aoAbrirDia={(dia) => {
            setData(dia);
            setModo("dia");
          }}
        />
      )}
    </Tela>
  );
}

function VisaoDoDia({ data, aoMudarData, aoVerProximos }: { data: string | null; aoMudarData: (data: string) => void; aoVerProximos: () => void }) {
  const [agenda, setAgenda] = useState<AgendaDoDia | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const [bloqueando, setBloqueando] = useState(false);

  const carregar = useCallback(async () => {
    const resposta = await buscarAgendaDoDia(data ?? undefined);
    if (!resposta.ok) return setErro(resposta.mensagem);
    setErro(null);
    setAgenda(resposta.dados);
  }, [data]);

  // Ao voltar para a aba (ex.: depois de configurar), o dia é relido.
  useFocusEffect(
    useCallback(() => {
      void Promise.resolve().then(carregar);
    }, [carregar]),
  );

  function remover(bloqueio: BloqueioDoDia) {
    Alert.alert("Remover bloqueio?", textoBloqueio(bloqueio), [
      { text: "Voltar", style: "cancel" },
      {
        text: "Remover",
        style: "destructive",
        onPress: () =>
          void removerBloqueioAgenda(bloqueio.id).then((resposta) => {
            if (resposta.ok) void carregar();
            else Alert.alert("Não foi possível remover", resposta.mensagem);
          }),
      },
    ]);
  }

  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!agenda || (data && agenda.data !== data)) return <ActivityIndicator color={Cores.marca} />;

  const { diaInteiro, itens } = arrumarDia(agenda);
  const ehHoje = agenda.data === agenda.hoje;
  const titulo = tituloDoDia(agenda.data, agenda.hoje);

  return (
    <View style={estilos.bloco}>
      <View style={estilos.navegacaoDia}>
        <Pressable accessibilityRole="button" accessibilityLabel="Dia anterior" onPress={() => aoMudarData(somarDias(agenda.data, -1))} hitSlop={6} style={estilos.botaoIcone}>
          <Icone nome="voltar" tamanho={22} cor="conteudo" />
        </Pressable>
        <Texto variante="subtitulo" style={estilos.tituloDia}>
          {titulo.charAt(0).toUpperCase() + titulo.slice(1)}
        </Texto>
        <Pressable accessibilityRole="button" accessibilityLabel="Próximo dia" onPress={() => aoMudarData(somarDias(agenda.data, 1))} hitSlop={6} style={estilos.botaoIcone}>
          <Icone nome="seta" tamanho={22} cor="conteudo" />
        </Pressable>
      </View>
      <View style={estilos.acoes}>
        {!ehHoje && <Botao rotulo="Voltar para hoje" aparencia="discreto" compacto onPress={() => aoMudarData(agenda.hoje)} />}
        {!bloqueando && <Botao rotulo="Bloquear horário" aparencia="secundario" compacto onPress={() => setBloqueando(true)} />}
      </View>

      {bloqueando && <FormularioBloqueio data={agenda.data} aoFechar={() => setBloqueando(false)} aoBloquear={() => void carregar()} />}

      {diaInteiro.map((bloqueio) => (
        <Pressable key={bloqueio.id} accessibilityRole="button" accessibilityLabel={`${textoBloqueio(bloqueio)}. Tocar para remover.`} onPress={() => remover(bloqueio)} style={estilos.faixaBloqueio}>
          <Texto variante="corpoMedio" cor="aviso" style={estilos.flex}>
            {textoBloqueio(bloqueio)}
          </Texto>
          <Icone nome="lixeira" tamanho={18} />
        </Pressable>
      ))}

      {agenda.agendamentos.length === 0 && diaInteiro.length === 0 && (
        <EstadoVazio
          titulo={ehHoje ? "Nenhum agendamento para hoje" : "Nenhum agendamento neste dia"}
          descricao="Quando um cliente marcar, o horário aparece aqui."
          // O dia seguinte já está na seta "›" logo acima: aqui, só o caminho para o que vem.
          acao={<Botao rotulo="Ver próximos atendimentos" aparencia="secundario" compacto onPress={aoVerProximos} />}
        />
      )}

      {itens.map((item) =>
        item.tipo === "agendamento" ? (
          <Cartao key={item.agendamento.id} style={[estilos.cartao, item.agendamento.status === "cancelado" && estilos.apagado]}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: abertoId === item.agendamento.id }}
              onPress={() => setAbertoId(abertoId === item.agendamento.id ? null : item.agendamento.id)}
              style={estilos.linhaAgendamento}
            >
              <Texto variante="subtitulo" style={estilos.hora}>
                {item.agendamento.hora}
              </Texto>
              <View style={estilos.flex}>
                <Texto variante="corpoForte" numberOfLines={1}>
                  {item.agendamento.cliente.nomeExibicao}
                </Texto>
                <Texto variante="pequeno" cor="conteudoSuave">
                  {linhaServico(item.agendamento, formatarPrecoCentavos)}
                </Texto>
              </View>
              <Selo rotulo={ROTULO_STATUS_AGENDAMENTO[item.agendamento.status]} tom={TOM_STATUS[item.agendamento.status]} />
            </Pressable>
            {abertoId === item.agendamento.id && <Detalhe papel="profissional" agendamentoId={item.agendamento.id} aoMudar={() => void carregar()} />}
          </Cartao>
        ) : (
          <Pressable key={item.bloqueio.id} accessibilityRole="button" accessibilityLabel={`${textoBloqueio(item.bloqueio)}, ${item.bloqueio.horaInicio} a ${item.bloqueio.horaFim}. Tocar para remover.`} onPress={() => remover(item.bloqueio)} style={estilos.linhaBloqueio}>
            <Texto variante="corpoForte" cor="conteudoSuave" style={estilos.hora}>
              {item.bloqueio.horaInicio}
            </Texto>
            <View style={estilos.flex}>
              <Texto variante="corpoMedio">{textoBloqueio(item.bloqueio)}</Texto>
              <Texto variante="pequeno" cor="conteudoSuave">
                {item.bloqueio.horaInicio}–{item.bloqueio.horaFim}
              </Texto>
            </View>
            <Icone nome="lixeira" tamanho={18} />
          </Pressable>
        ),
      )}
    </View>
  );
}

/** Bloqueio rápido NESTE dia (dia inteiro ou um horário). Férias e períodos longos: Configurar agenda. */
function FormularioBloqueio({ data, aoFechar, aoBloquear }: { data: string; aoFechar: () => void; aoBloquear: () => void }) {
  const [diaInteiro, setDiaInteiro] = useState(false);
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function bloquear() {
    if (!diaInteiro && (inicio.length !== 5 || fim.length !== 5)) return setErro("Informe o início e o fim do horário (HH:MM).");
    setEnviando(true);
    const resposta = await adicionarBloqueioAgenda({ dataInicio: data, ...(diaInteiro ? {} : { horaInicio: inicio, horaFim: fim }), ...(motivo.trim() ? { motivo } : {}) });
    setEnviando(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    aoBloquear();
    aoFechar();
  }

  return (
    <Cartao style={estilos.cartao}>
      <View style={estilos.acoes} accessibilityRole="radiogroup" accessibilityLabel="O que bloquear">
        {(
          [
            [false, "Só um horário"],
            [true, "Dia inteiro"],
          ] as const
        ).map(([valor, rotulo]) => (
          <Pressable key={rotulo} accessibilityRole="radio" accessibilityState={{ checked: diaInteiro === valor }} onPress={() => setDiaInteiro(valor)} style={[estilos.modo, diaInteiro === valor && estilos.modoAtual]}>
            <Texto variante="corpoMedio" cor={diaInteiro === valor ? "marca" : "conteudoSuave"}>
              {rotulo}
            </Texto>
          </Pressable>
        ))}
      </View>
      {!diaInteiro && (
        <View style={estilos.dupla}>
          <View style={estilos.flex}>
            <CampoTexto rotulo="Das" placeholder="14:00" keyboardType="number-pad" maxLength={5} value={inicio} onChangeText={(texto) => setInicio(mascararHora(texto))} />
          </View>
          <View style={estilos.flex}>
            <CampoTexto rotulo="Até" placeholder="16:00" keyboardType="number-pad" maxLength={5} value={fim} onChangeText={(texto) => setFim(mascararHora(texto))} />
          </View>
        </View>
      )}
      <CampoTexto rotulo="Motivo (opcional, só você vê)" placeholder="Ex.: compromisso" maxLength={80} value={motivo} onChangeText={setMotivo} />
      {erro && (
        <Texto variante="pequeno" cor="perigo" accessibilityRole="alert">
          {erro}
        </Texto>
      )}
      <View style={estilos.acoes}>
        <Botao rotulo="Bloquear" carregando={enviando} textoCarregando="Salvando…" disabled={enviando} onPress={() => void bloquear()} />
        <Botao rotulo="Cancelar" aparencia="discreto" disabled={enviando} onPress={aoFechar} />
      </View>
    </Cartao>
  );
}

function VisaoDoMes({ dataInicial, aoAbrirDia }: { dataInicial: string | null; aoAbrirDia: (data: string) => void }) {
  const [mes, setMes] = useState<string | null>(dataInicial ? mesDe(dataInicial) : null);
  const [resumo, setResumo] = useState<ResumoMesAgenda | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    void (async () => {
      // Sem mês escolhido: o mês de HOJE no fuso do profissional (o servidor sabe qual é).
      let alvo = mes;
      if (!alvo) {
        const hoje = await buscarAgendaDoDia();
        if (!hoje.ok) {
          if (ativo) setErro(hoje.mensagem);
          return;
        }
        alvo = mesDe(hoje.dados.hoje);
      }
      const resposta = await buscarResumoDoMes(alvo);
      if (!ativo) return;
      if (resposta.ok) {
        setErro(null);
        setResumo(resposta.dados);
        if (!mes) setMes(alvo);
      } else setErro(resposta.mensagem);
    })();
    return () => {
      ativo = false;
    };
  }, [mes]);

  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!resumo || (mes && resumo.mes !== mes)) return <ActivityIndicator color={Cores.marca} />;
  const porDia = new Map(resumo.dias.map((dia) => [dia.data, dia]));
  const [ano, numero] = [Number(resumo.mes.slice(0, 4)), Number(resumo.mes.slice(5, 7))];

  return (
    <View style={estilos.bloco}>
      <View style={estilos.navegacaoDia}>
        <Pressable accessibilityRole="button" accessibilityLabel="Mês anterior" onPress={() => setMes(mesVizinho(resumo.mes, -1))} hitSlop={6} style={estilos.botaoIcone}>
          <Icone nome="voltar" tamanho={22} cor="conteudo" />
        </Pressable>
        <Texto variante="subtitulo" style={estilos.tituloDia}>
          {rotuloMes({ ano, mes: numero })}
        </Texto>
        <Pressable accessibilityRole="button" accessibilityLabel="Próximo mês" onPress={() => setMes(mesVizinho(resumo.mes, 1))} hitSlop={6} style={estilos.botaoIcone}>
          <Icone nome="seta" tamanho={22} cor="conteudo" />
        </Pressable>
      </View>
      <View style={estilos.semana}>
        {["D", "S", "T", "Q", "Q", "S", "S"].map((letra, posicao) => (
          <Texto key={posicao} variante="pequeno" cor="conteudoSuave" style={estilos.celulaCabecalho}>
            {letra}
          </Texto>
        ))}
      </View>
      {semanasDoMes({ ano, mes: numero }).map((semana, linha) => (
        <View key={linha} style={estilos.semana}>
          {semana.map((data, posicao) => {
            if (!data) return <View key={posicao} style={estilos.celula} />;
            const dia = porDia.get(data);
            const quantos = dia?.agendamentos ?? 0;
            const bloqueado = dia?.bloqueio === "dia";
            return (
              <Pressable
                key={data}
                accessibilityRole="button"
                accessibilityLabel={`${Number(data.slice(8, 10))}${quantos > 0 ? `, ${quantos} ${quantos === 1 ? "atendimento" : "atendimentos"}` : ""}${bloqueado ? ", bloqueado" : dia?.bloqueio === "parcial" ? ", com bloqueio" : ""}`}
                onPress={() => aoAbrirDia(data)}
                style={[estilos.celula, estilos.diaMes, data === resumo.hoje && estilos.hoje, bloqueado && estilos.diaBloqueado]}
              >
                <Texto variante={quantos > 0 ? "corpoForte" : "corpo"} cor={bloqueado ? "conteudoSuave" : "conteudo"} style={bloqueado ? estilos.riscado : undefined}>
                  {Number(data.slice(8, 10))}
                </Texto>
                {quantos > 0 ? (
                  <View style={estilos.contagem}>
                    <Texto variante="miniForte" cor="marcaConteudo">
                      {quantos}
                    </Texto>
                  </View>
                ) : dia?.bloqueio === "parcial" ? (
                  <View style={estilos.pontoBloqueio} />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ))}
      <Texto variante="pequeno" cor="conteudoSuave">
        Número = atendimentos marcados. Riscado = dia bloqueado; ponto = bloqueio de horário. Toque num dia para ver.
      </Texto>
    </View>
  );
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  cabecalho: { flexDirection: "row", gap: Espaco.dois },
  modos: { flexDirection: "row", gap: Espaco.dois },
  // Seções da aba (Agenda · Regras · Bloqueios · Lembretes): sublinhado, para não competir com os modos Dia/Próximos/Mês.
  secoes: { borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth },
  secao: { borderBottomColor: "transparent", borderBottomWidth: 2, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres },
  secaoAtual: { borderBottomColor: Cores.marca },
  modo: { alignItems: "center", borderColor: Cores.borda, borderRadius: 999, borderWidth: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.quatro },
  modoAtual: { backgroundColor: Cores.marcaSuave, borderColor: Cores.marca },
  bloco: { gap: Espaco.tres },
  navegacaoDia: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  tituloDia: { flex: 1, textAlign: "center" },
  botaoIcone: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  acoes: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  faixaBloqueio: { alignItems: "center", backgroundColor: Cores.superficie, borderColor: Cores.aviso, borderRadius: Raio.compacto, borderWidth: 1, flexDirection: "row", gap: Espaco.dois, minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres },
  cartao: { gap: Espaco.tres, padding: Espaco.tres },
  apagado: { opacity: 0.6 },
  linhaAgendamento: { alignItems: "center", flexDirection: "row", gap: Espaco.tres },
  hora: { width: 56 },
  linhaBloqueio: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.compacto, borderStyle: "dashed", borderWidth: 1, flexDirection: "row", gap: Espaco.tres, minHeight: ALTURA_TOQUE, padding: Espaco.tres },
  dupla: { flexDirection: "row", gap: Espaco.tres },
  semana: { flexDirection: "row" },
  celulaCabecalho: { flex: 1, textAlign: "center" },
  celula: { flex: 1 },
  diaMes: { alignItems: "center", borderColor: "transparent", borderRadius: Raio.compacto, borderWidth: 1, gap: 2, justifyContent: "center", minHeight: 52 },
  hoje: { borderColor: Cores.marca },
  diaBloqueado: { backgroundColor: Cores.superficie },
  riscado: { textDecorationLine: "line-through" },
  contagem: { alignItems: "center", backgroundColor: Cores.marca, borderRadius: 999, minWidth: 18, paddingHorizontal: 4 },
  pontoBloqueio: { backgroundColor: Cores.aviso, borderRadius: 3, height: 6, width: 6 },
});
