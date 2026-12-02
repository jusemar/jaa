import type { DataLocal } from "@jaa/contratos";
import { useCallback, useRef, useState } from "react";
import { FlatList, Pressable, TextInput, View, type ViewToken } from "react-native";
import { AvatarIdentidade } from "@/components/ui/avatar";
import { Icone } from "@/components/ui/icone";
import { Texto } from "@/components/ui/texto";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import {
  PROFISSIONAIS_PARA_PESQUISA,
  QUALQUER,
  diaDaSemana,
  filtrarCards,
  horariosPorPeriodo,
  iniciosDosMeses,
  numeroDoDia,
  periodosAbertos,
  abreviacaoDoMes,
  mesDeReferencia,
  textoDoPreco,
  type CardDoCarrossel,
  type EscolhaProfissional,
  type HorarioParaContratar,
  type OpcaoAtendimento,
  type Periodo,
} from "../../lib/contratar-servico";
import { estilos } from "./estilos";
import { Indicador } from "./partes";

/** Carrossel numa linha só (desliza com o dedo, o próximo card fica à vista); "Qualquer profissional" primeiro. */
export function CarrosselDeProfissionais({ cards, escolhido, aoEscolher }: { cards: readonly CardDoCarrossel[]; escolhido: EscolhaProfissional | null; aoEscolher: (chave: EscolhaProfissional) => void }) {
  const [termo, setTermo] = useState("");
  const visiveis = filtrarCards(cards, termo);
  return (
    <View style={estilos.etapa}>
      {cards.length > PROFISSIONAIS_PARA_PESQUISA && <TextInput accessibilityLabel="Procurar profissional pelo nome" placeholder="Procurar profissional pelo nome" placeholderTextColor="#A2AAAB" value={termo} onChangeText={setTermo} style={estilos.campo} />}
      <FlatList
        horizontal
        accessibilityRole="radiogroup"
        data={visiveis}
        keyExtractor={(card) => card.chave}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={estilos.trilho}
        renderItem={({ item: card }) => {
          const ativo = card.chave === escolhido;
          const opcao = card.chave === QUALQUER ? null : (card as OpcaoAtendimento);
          return (
            <Pressable accessibilityRole="radio" accessibilityState={{ checked: ativo }} accessibilityLabel={`${card.nome}, ${textoDoPreco(card.precoCentavos, card.aPartirDe)}`} onPress={() => aoEscolher(card.chave)} style={[estilos.cardProfissional, ativo && estilos.ativo]}>
              <View style={estilos.indicadorCanto}>
                <Indicador ativo={ativo} />
              </View>
              {opcao ? (
                <AvatarIdentidade identidade={{ identidadeId: opcao.identidadeId, nomeExibicao: opcao.nome, tipo: "pessoal" }} fotoUrl={opcao.fotoUrl} />
              ) : (
                <View style={estilos.avatarQualquer}>
                  <Icone nome="pessoas" cor="conteudoSuave" />
                </View>
              )}
              <Texto variante="pequenoForte" numberOfLines={2} style={estilos.centro}>
                {card.nome}
              </Texto>
              {/* Linha mantida mesmo vazia ("Qualquer profissional" não tem papel): todos os cards com a mesma altura. */}
              <Texto variante="mini" cor="conteudoSuave" numberOfLines={1}>
                {card.papel || " "}
              </Texto>
              {card.aPartirDe && (
                <Texto variante="mini" cor="conteudoSuave">
                  A partir de
                </Texto>
              )}
              <Texto variante="pequenoForte">{formatarPrecoCentavos(card.precoCentavos)}</Texto>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const LARGURA_DIA = 56;
const LARGURA_VIRADA = 24;
const ESPACO = 8;
type ItemDaFaixa = { tipo: "dia"; data: DataLocal } | { tipo: "virada"; data: DataLocal };

/**
 * Faixa de dias, como na Web: em destaque o mês e o ano da data ESCOLHIDA (sem escolha, o do primeiro dia à vista);
 * cada mês novo começa com a marca dele ("DEZ"); as setas pulam de mês. Dias sem horário ficam desabilitados — menos
 * HOJE quando só cabe a fila (`diaSoParaFila`): tocável, tracejado, para o cliente dizer "quero hoje".
 */
export function FaixaDeDias({ dias, comHorario, selecionado, diaSoParaFila = null, aoEscolher }: { dias: readonly DataLocal[]; comHorario: ReadonlySet<DataLocal> | "erro" | null; selecionado: DataLocal | null; diaSoParaFila?: DataLocal | null; aoEscolher: (dia: DataLocal) => void }) {
  const lista = useRef<FlatList<ItemDaFaixa>>(null);
  const [primeiroAVista, setPrimeiroAVista] = useState<DataLocal | null>(null);
  const disponivel = (dia: DataLocal) => comHorario === "erro" || (comHorario !== null && comHorario.has(dia));
  const inicios = iniciosDosMeses(dias);
  const itens: ItemDaFaixa[] = dias.flatMap((data, indice) => (indice > 0 && inicios.includes(data) ? [{ tipo: "virada" as const, data }, { tipo: "dia" as const, data }] : [{ tipo: "dia" as const, data }]));
  const larguras = itens.map((item) => (item.tipo === "dia" ? LARGURA_DIA : LARGURA_VIRADA) + ESPACO);
  const deslocamentos = larguras.map((_, indice) => larguras.slice(0, indice).reduce((soma, largura) => soma + largura, 0));
  const primeiro = primeiroAVista ?? dias[0] ?? "";
  const indiceMes = Math.max(0, inicios.filter((inicio) => inicio <= primeiro).length - 1);
  const aoMudarVisiveis = useCallback(({ viewableItems }: { viewableItems: ViewToken<ItemDaFaixa>[] }) => {
    const datas = viewableItems.filter((item) => item.item.tipo === "dia").map((item) => item.item.data).sort();
    if (datas[0]) setPrimeiroAVista(datas[0]);
  }, []);
  const irAoMes = (indice: number) => {
    const alvo = inicios[indice];
    const posicao = itens.findIndex((item) => item.tipo === "dia" && item.data === alvo);
    if (posicao >= 0) lista.current?.scrollToIndex({ index: Math.max(0, posicao - (indice > 0 ? 1 : 0)), animated: true });
  };
  return (
    <View style={estilos.etapa}>
      <View style={estilos.entre}>
        <Pressable accessibilityRole="button" accessibilityLabel="Mês anterior" disabled={indiceMes === 0} onPress={() => irAoMes(indiceMes - 1)} style={[estilos.seta, indiceMes === 0 && estilos.desabilitado]}>
          <Icone nome="voltar" tamanho={18} cor="conteudoSuave" />
        </Pressable>
        <Texto variante="corpoForte" accessibilityLiveRegion="polite">
          {primeiro ? mesDeReferencia(selecionado, primeiro) : ""}
        </Texto>
        <Pressable accessibilityRole="button" accessibilityLabel="Próximo mês" disabled={indiceMes >= inicios.length - 1} onPress={() => irAoMes(indiceMes + 1)} style={[estilos.seta, indiceMes >= inicios.length - 1 && estilos.desabilitado]}>
          <Icone nome="seta" tamanho={18} cor="conteudoSuave" />
        </Pressable>
      </View>
      {comHorario === null && (
        <Texto variante="pequeno" cor="conteudoSuave">
          Verificando os dias com horário…
        </Texto>
      )}
      <FlatList
        ref={lista}
        horizontal
        accessibilityRole="radiogroup"
        data={itens}
        keyExtractor={(item) => `${item.tipo}-${item.data}`}
        getItemLayout={(_, index) => ({ length: larguras[index] ?? 0, offset: deslocamentos[index] ?? 0, index })}
        onViewableItemsChanged={aoMudarVisiveis}
        viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={estilos.trilho}
        renderItem={({ item }) => {
          if (item.tipo === "virada") {
            return (
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={estilos.virada}>
                <Texto variante="miniForte" cor="conteudoSuave">
                  {abreviacaoDoMes(item.data).toUpperCase()}
                </Texto>
              </View>
            );
          }
          const dia = item.data;
          const ativo = dia === selecionado;
          const livre = disponivel(dia);
          const soFila = !livre && dia === diaSoParaFila;
          const cor = ativo ? "marcaConteudo" : livre ? "conteudo" : "conteudoSuave";
          return (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: ativo, disabled: !livre && !soFila }}
              accessibilityLabel={`${diaDaSemana(dia)}, ${numeroDoDia(dia)} de ${mesDeReferencia(dia, dia)}${soFila ? ", hoje, sem horário: fila de espera" : livre ? "" : ", sem horário"}`}
              disabled={!livre && !soFila}
              onPress={() => aoEscolher(dia)}
              style={[estilos.dia, ativo ? estilos.marcado : soFila ? estilos.diaSoFila : !livre && estilos.diaSemHorario]}>
              <Texto variante="mini" cor={cor}>
                {diaDaSemana(dia)}
              </Texto>
              <Texto variante="subtitulo" cor={cor}>
                {numeroDoDia(dia)}
              </Texto>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

/** Horários em Manhã / Tarde / Noite (só os que têm horário), que expandem e recolhem; a seleção nunca some. */
export function HorariosPorPeriodo({ horarios, escolhido, escolha, aoEscolher }: { horarios: readonly HorarioParaContratar[]; escolhido: HorarioParaContratar | null; escolha: EscolhaProfissional | null; aoEscolher: (inicio: string) => void }) {
  const grupos = horariosPorPeriodo(horarios);
  const padrao = periodosAbertos(grupos, escolhido?.hora ?? null);
  const [alternados, setAlternados] = useState<Partial<Record<Periodo, boolean>>>({});
  return (
    <View style={estilos.etapa}>
      {grupos.map(({ periodo, rotulo, horarios: doPeriodo }) => {
        const aberto = alternados[periodo] ?? padrao.has(periodo);
        const temEscolhido = doPeriodo.some((item) => item.inicio === escolhido?.inicio);
        return (
          <View key={periodo} style={estilos.etapa}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: aberto }} onPress={() => setAlternados((atual) => ({ ...atual, [periodo]: !aberto }))} style={estilos.periodo}>
              <Texto variante="corpoForte">
                {rotulo}{" "}
                <Texto variante="pequeno" cor="conteudoSuave">
                  {doPeriodo.length} {doPeriodo.length === 1 ? "horário" : "horários"}
                  {!aberto && temEscolhido && escolhido ? ` · ${escolhido.hora} escolhido` : ""}
                </Texto>
              </Texto>
              <View style={estilos.linha}>
                <Texto variante="pequenoMedio" cor="conteudoSuave">
                  {aberto ? "Recolher" : "Expandir"}
                </Texto>
                <Icone nome={aberto ? "recolher" : "expandir"} tamanho={16} cor="conteudoSuave" />
              </View>
            </Pressable>
            {aberto && (
              <View accessibilityRole="radiogroup" style={estilos.horarios}>
                {doPeriodo.map((item) => {
                  const ativo = item.inicio === escolhido?.inicio;
                  return (
                    <Pressable key={item.inicio} accessibilityRole="radio" accessibilityState={{ checked: ativo }} accessibilityLabel={escolha === QUALQUER ? `${item.hora} com ${item.opcao.nome}` : item.hora} onPress={() => aoEscolher(item.inicio)} style={[estilos.horario, ativo && estilos.marcado]}>
                      <Texto variante="corpoForte" cor={ativo ? "marcaConteudo" : "conteudo"}>
                        {item.hora}
                      </Texto>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
