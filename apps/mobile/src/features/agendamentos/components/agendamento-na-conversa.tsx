import { detalhesDoCardAgendamento, modeloCardAgendamento, type LinhaDetalheCard, type PapelNoAgendamento, type ResumoAgendamentoNaConversa, type TomCardAgendamento } from "@jaa/contratos";
import { useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icone, type NomeIcone } from "@/components/ui/icone";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio, type Cor } from "@/constants/theme";
import { obterAgendamento } from "../lib/api-agendamentos";
import { Detalhe } from "./area-agendamentos";

/*
 * CARD INTELIGENTE DE AGENDAMENTO, o mesmo da Web (`modeloCardAgendamento` / `detalhesDoCardAgendamento` em
 * @jaa/contratos): situação, contraparte, serviço, data, hora, duração e valor à vista; "Mais detalhes" expande no
 * próprio card (lido da rota do agendamento, que respeita o lado de quem vê) e "Abrir agendamento" abre ESTE
 * agendamento. Expandir só lê: nada muda no agendamento. O resumo é sempre o estado atual (o servidor republica).
 */

const TOM: Record<TomCardAgendamento, { fundo: string; icone: Cor; titulo: Cor; simbolo: NomeIcone }> = {
  confirmado: { fundo: Cores.selecionadoFundo, icone: "marcaForte", titulo: "conteudo", simbolo: "calendario" },
  andamento: { fundo: Cores.selecionadoFundo, icone: "marcaForte", titulo: "conteudo", simbolo: "calendario" },
  concluido: { fundo: Cores.selecionadoFundo, icone: "marcaForte", titulo: "conteudo", simbolo: "check" },
  cancelado: { fundo: Cores.superficieSuave, icone: "conteudoSuave", titulo: "conteudoSuave", simbolo: "fechar" },
  falta: { fundo: Cores.superficieSuave, icone: "aviso", titulo: "aviso", simbolo: "informacao" },
};

type Detalhes = { estado: "fechado" } | { estado: "carregando" } | { estado: "erro"; mensagem: string } | { estado: "aberto"; linhas: LinhaDetalheCard[] };

export function AgendamentoNaConversa({
  resumo,
  papel,
  contraparte,
  rodape,
  aoPedirAcoes,
}: {
  resumo: ResumoAgendamentoNaConversa;
  papel: PapelNoAgendamento;
  // A outra parte da conversa (a empresa para o cliente, o cliente para a empresa/profissional).
  contraparte: string;
  // Horário e estado da mensagem (o mesmo rodapé do balão).
  rodape?: ReactNode;
  aoPedirAcoes?: (() => void) | undefined;
}) {
  const [aberto, setAberto] = useState(false);
  const [detalhes, setDetalhes] = useState<Detalhes>({ estado: "fechado" });
  const modelo = modeloCardAgendamento(resumo);
  const tom = TOM[modelo.tom];
  const expandido = detalhes.estado !== "fechado";

  async function alternar() {
    if (expandido) return setDetalhes({ estado: "fechado" });
    setDetalhes({ estado: "carregando" });
    const resposta = await obterAgendamento(papel, resumo.id);
    const lado = papel === "cliente" || papel === "empresa" ? papel : "profissional";
    setDetalhes(resposta.ok ? { estado: "aberto", linhas: detalhesDoCardAgendamento(resposta.dados.agendamento, lado, contraparte) } : { estado: "erro", mensagem: resposta.mensagem });
  }

  return (
    <View style={estilos.cartao}>
      <Pressable
        accessibilityLabel={`${modelo.titulo}, ${contraparte}. ${modelo.servico}, ${modelo.diaDaSemana} ${modelo.data} às ${modelo.hora}, ${modelo.duracao}. ${modelo.valor.rotulo} ${modelo.valor.valor}`}
        accessibilityHint={aoPedirAcoes ? "Toque e segure para ver as ações" : undefined}
        onLongPress={aoPedirAcoes}
        delayLongPress={350}
      >
        <View style={estilos.cabecalho}>
          <View style={[estilos.icone, { backgroundColor: tom.fundo }]}>
            <Icone nome={tom.simbolo} tamanho={16} cor={tom.icone} />
          </View>
          <View style={estilos.flex}>
            <Texto variante="corpoForte" cor={tom.titulo}>
              {modelo.titulo}
            </Texto>
            <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1}>
              {contraparte}
            </Texto>
          </View>
          {modelo.tom === "confirmado" && <Icone nome="check" tamanho={16} cor="marcaForte" />}
        </View>
        <View style={estilos.corpo}>
          <Texto variante="subtitulo">{modelo.servico}</Texto>
          <View style={estilos.colunas}>
            <View style={estilos.coluna}>
              <Icone nome="calendario" tamanho={16} cor="conteudoSuave" />
              <View style={estilos.flex}>
                <Texto variante="corpoForte" cor={modelo.riscado ? "conteudoSuave" : "conteudo"} style={modelo.riscado ? estilos.riscado : undefined}>
                  {modelo.data}
                </Texto>
                <Texto variante="pequeno" cor="conteudoSuave">
                  {modelo.diaDaSemana}
                </Texto>
              </View>
            </View>
            <View style={estilos.coluna}>
              <Icone nome="relogio" tamanho={16} cor="conteudoSuave" />
              <View style={estilos.flex}>
                <Texto variante="corpoForte" cor={modelo.riscado ? "conteudoSuave" : "conteudo"} style={modelo.riscado ? estilos.riscado : undefined}>
                  {modelo.hora}
                </Texto>
                <Texto variante="pequeno" cor="conteudoSuave">
                  {modelo.duracao}
                </Texto>
              </View>
            </View>
          </View>
          <View style={estilos.valor}>
            <View style={estilos.linhaValor}>
              <Texto cor="conteudoSuave">{modelo.valor.rotulo}</Texto>
              <Texto variante="corpoForte">{modelo.valor.valor}</Texto>
            </View>
            {modelo.valor.detalhe && (
              <Texto variante="pequeno" cor="conteudoSuave">
                {modelo.valor.detalhe}
              </Texto>
            )}
          </View>
        </View>
      </Pressable>

      {expandido && (
        <View style={estilos.detalhes}>
          {detalhes.estado === "carregando" && <Texto cor="conteudoSuave">Carregando detalhes…</Texto>}
          {detalhes.estado === "erro" && <Texto cor="perigo">{detalhes.mensagem}</Texto>}
          {detalhes.estado === "aberto" && (
            <>
              {detalhes.linhas.length === 0 && <Texto cor="conteudoSuave">Sem outras informações.</Texto>}
              {detalhes.linhas.map((linha) => (
                <View key={linha.rotulo} style={estilos.linhaValor}>
                  <Texto cor="conteudoSuave">{linha.rotulo}</Texto>
                  <Texto style={estilos.valorDetalhe}>{linha.valor}</Texto>
                </View>
              ))}
              <Pressable accessibilityRole="button" onPress={() => setAberto(true)} hitSlop={8}>
                <Texto variante="pequenoForte" cor="marcaForte">
                  Abrir agendamento
                </Texto>
              </Pressable>
            </>
          )}
        </View>
      )}

      <Pressable accessibilityRole="button" accessibilityState={{ expanded: expandido }} onPress={() => void alternar()} style={({ pressed }) => [estilos.botao, pressed && estilos.pressionado]}>
        <Texto variante="corpoMedio">{expandido ? "Menos detalhes" : "Mais detalhes"}</Texto>
        <Icone nome={expandido ? "recolher" : "expandir"} tamanho={16} cor="conteudoSuave" />
      </Pressable>
      {rodape && <View style={estilos.rodape}>{rodape}</View>}

      {aberto && <ModalAgendamento papel={papel} agendamentoId={resumo.id} aoFechar={() => setAberto(false)} />}
    </View>
  );
}

/** O detalhe de sempre (histórico e ações do servidor) numa folha por cima da tela: card e avisos. */
export function ModalAgendamento({ papel, agendamentoId, aoFechar }: { papel: PapelNoAgendamento; agendamentoId: string; aoFechar: () => void }) {
  const { top } = useSafeAreaInsets();
  return (
    <Modal visible animationType="slide" onRequestClose={aoFechar} statusBarTranslucent>
      <View style={[estilos.tela, { paddingTop: top }]}>
        <View style={estilos.barra}>
          <Texto variante="subtitulo" numberOfLines={1} style={estilos.flex}>
            Agendamento
          </Texto>
          <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={aoFechar} hitSlop={6} style={estilos.botaoIcone}>
            <Icone nome="fechar" tamanho={22} cor="conteudo" />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={estilos.conteudo}>
          <Detalhe papel={papel} agendamentoId={agendamentoId} aoMudar={() => undefined} />
        </ScrollView>
      </View>
    </Modal>
  );
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  cartao: {
    backgroundColor: Cores.superficie,
    borderColor: Cores.borda,
    borderRadius: Raio.bloco,
    borderWidth: 1,
    elevation: 1,
    gap: Espaco.tres,
    padding: Espaco.tres,
    shadowColor: "#232C2D",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.07,
    shadowRadius: 2,
  },
  cabecalho: { alignItems: "center", borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: Espaco.dois, paddingBottom: Espaco.dois },
  icone: { alignItems: "center", borderRadius: 999, height: 32, justifyContent: "center", width: 32 },
  corpo: { gap: Espaco.tres, paddingTop: Espaco.tres },
  colunas: { flexDirection: "row", gap: Espaco.tres },
  coluna: { alignItems: "flex-start", flex: 1, flexDirection: "row", gap: Espaco.dois, minWidth: 0 },
  riscado: { textDecorationLine: "line-through" },
  valor: { borderTopColor: Cores.borda, borderTopWidth: StyleSheet.hairlineWidth, gap: 2, paddingTop: Espaco.dois },
  linhaValor: { alignItems: "baseline", flexDirection: "row", gap: Espaco.tres, justifyContent: "space-between" },
  valorDetalhe: { flexShrink: 1, textAlign: "right" },
  detalhes: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.compacto, gap: Espaco.dois, padding: Espaco.tres },
  botao: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, flexDirection: "row", gap: Espaco.um, justifyContent: "center", minHeight: ALTURA_TOQUE },
  rodape: { alignItems: "flex-end" },
  pressionado: { opacity: 0.7 },
  tela: { backgroundColor: Cores.fundo, flex: 1 },
  barra: { alignItems: "center", backgroundColor: Cores.superficie, borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: Espaco.dois, paddingLeft: Espaco.quatro, paddingRight: Espaco.dois, paddingVertical: Espaco.dois },
  botaoIcone: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  conteudo: { gap: Espaco.tres, padding: Espaco.quatro },
});
