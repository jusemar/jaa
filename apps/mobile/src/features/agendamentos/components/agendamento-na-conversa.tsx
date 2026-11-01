import { formatarDuracaoMinutos, quandoCardAgendamento, tituloCardAgendamento, valorDoCardAgendamento, type PapelNoAgendamento, type ResumoAgendamentoNaConversa, type StatusAgendamento } from "@jaa/contratos";
import { useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icone } from "@/components/ui/icone";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { Detalhe } from "./area-agendamentos";

/*
 * O AGENDAMENTO DENTRO DA CONVERSA — o mesmo card da Web: status em palavras, serviço, quando e quanto,
 * e uma única ação, "Ver agendamento", que abre o detalhe de sempre (histórico e as ações que o servidor
 * permitir agora) numa folha por cima da conversa. O resumo é sempre o estado ATUAL: o servidor
 * republica o mesmo card quando o agendamento muda.
 */

const TOM: Record<StatusAgendamento, { fundo: string; icone: "marca" | "conteudoSuave" | "aviso"; titulo: "conteudo" | "conteudoSuave" | "aviso" }> = {
  confirmado: { fundo: Cores.marcaSuave, icone: "marca", titulo: "conteudo" },
  cancelado: { fundo: Cores.superficieSuave, icone: "conteudoSuave", titulo: "conteudoSuave" },
  concluido: { fundo: Cores.superficieSuave, icone: "conteudoSuave", titulo: "conteudo" },
  nao_compareceu: { fundo: Cores.superficieSuave, icone: "aviso", titulo: "aviso" },
};

export function AgendamentoNaConversa({
  resumo,
  papel,
  rodape,
  aoPedirAcoes,
}: {
  resumo: ResumoAgendamentoNaConversa;
  papel: PapelNoAgendamento;
  // Horário e estado da mensagem (o mesmo rodapé do balão).
  rodape?: ReactNode;
  aoPedirAcoes?: (() => void) | undefined;
}) {
  const [aberto, setAberto] = useState(false);
  const tom = TOM[resumo.status];
  const titulo = tituloCardAgendamento(resumo.status, resumo.etapa);
  const quando = quandoCardAgendamento(resumo);
  const { principal, detalhe } = valorDoCardAgendamento(resumo);
  const valor = `${principal} · ${formatarDuracaoMinutos(resumo.duracaoMinutos)}`;

  return (
    <View style={estilos.cartao}>
      <Pressable
        accessibilityLabel={`${titulo}. ${resumo.servicoNome}, ${quando}, ${valor}`}
        accessibilityHint={aoPedirAcoes ? "Toque e segure para ver as ações" : undefined}
        onLongPress={aoPedirAcoes}
        delayLongPress={350}
        style={estilos.corpo}
      >
        <View style={estilos.cabecalho}>
          <View style={[estilos.icone, { backgroundColor: tom.fundo }]}>
            <Icone nome="calendario" tamanho={16} cor={tom.icone} />
          </View>
          <Texto variante="corpoForte" cor={tom.titulo} style={estilos.flex}>
            {titulo}
          </Texto>
        </View>
        <View>
          <Texto variante="corpoForte">{resumo.servicoNome}</Texto>
          <Texto cor={resumo.status === "cancelado" ? "conteudoSuave" : "conteudo"} style={resumo.status === "cancelado" ? estilos.riscado : undefined}>
            {quando}
          </Texto>
          <Texto variante="pequeno" cor="conteudoSuave">
            {valor}
          </Texto>
          {detalhe && (
            <Texto variante="pequeno" cor="conteudoSuave">
              {detalhe}
            </Texto>
          )}
        </View>
      </Pressable>
      <View style={estilos.base}>
        <Pressable accessibilityRole="button" onPress={() => setAberto(true)} style={({ pressed }) => [estilos.botao, pressed && estilos.pressionado]}>
          <Texto variante="corpoForte" cor="marca">
            Ver agendamento
          </Texto>
        </Pressable>
        {rodape}
      </View>

      {/* O card se atualiza sozinho (o servidor republica a mensagem): o detalhe não avisa ninguém. */}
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
  corpo: { gap: Espaco.dois },
  cabecalho: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  icone: { alignItems: "center", borderRadius: 999, height: 32, justifyContent: "center", width: 32 },
  riscado: { textDecorationLine: "line-through" },
  base: { alignItems: "flex-end", flexDirection: "row", gap: Espaco.dois, justifyContent: "space-between" },
  botao: { alignItems: "center", borderColor: Cores.borda, borderRadius: 999, borderWidth: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.quatro },
  pressionado: { opacity: 0.7 },
  tela: { backgroundColor: Cores.fundo, flex: 1 },
  barra: { alignItems: "center", backgroundColor: Cores.superficie, borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: Espaco.dois, paddingLeft: Espaco.quatro, paddingRight: Espaco.dois, paddingVertical: Espaco.dois },
  botaoIcone: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  conteudo: { gap: Espaco.tres, padding: Espaco.quatro },
});
