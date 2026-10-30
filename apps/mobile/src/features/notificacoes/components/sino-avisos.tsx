import { TEXTO_RETENCAO_NOTIFICACOES, type Notificacao } from "@jaa/contratos";
import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icone } from "@/components/ui/icone";
import { EstadoVazio } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco } from "@/constants/theme";
import { ModalAgendamento } from "@/features/agendamentos/components/agendamento-na-conversa";
import { formatarDataHoraCompleta } from "@/features/conversas/lib/horarios";
import { rotuloContador } from "../lib/estado-notificacoes";
import { useNotificacoes } from "./provedor-notificacoes";

/**
 * AVISOS DO JAAA — o sino da barra do topo, com o número de não lidos, e a lista. Abrir a lista marca
 * tudo como lido; tocar num aviso abre o detalhe do agendamento do lado de quem recebeu, com as ações
 * que o servidor permitir. Avisos nunca aparecem como mensagem de alguém na conversa. Avisos RECENTES:
 * o servidor guarda as 20 mais novas por até 30 dias (sem paginação); a política fica no rodapé.
 */
export function SinoAvisos() {
  const router = useRouter();
  const avisos = useNotificacoes();
  const { top } = useSafeAreaInsets();
  const [aberta, setAberta] = useState(false);
  // O que era novidade QUANDO a lista abriu (abrir marca tudo como lido, mas o destaque fica nesta vez).
  const [novos, setNovos] = useState<ReadonlySet<string>>(new Set());
  const [agendamento, setAgendamento] = useState<Notificacao["agendamento"] | null>(null);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={avisos.naoLidas > 0 ? `Avisos, ${avisos.naoLidas} ${avisos.naoLidas === 1 ? "não lido" : "não lidos"}` : "Avisos"}
        onPress={() => {
          setNovos(new Set(avisos.itens.filter((aviso) => !aviso.lida).map((aviso) => aviso.id)));
          setAberta(true);
          avisos.marcarTodasLidas();
        }}
        hitSlop={4}
        style={estilos.sino}
      >
        <Icone nome="sino" tamanho={22} cor="conteudoSuave" />
        {avisos.naoLidas > 0 && (
          <View style={estilos.contador}>
            <Texto variante="miniForte" style={estilos.textoContador}>
              {rotuloContador(avisos.naoLidas)}
            </Texto>
          </View>
        )}
      </Pressable>

      {aberta && (
        <Modal visible animationType="slide" onRequestClose={() => setAberta(false)} statusBarTranslucent>
          <View style={[estilos.tela, { paddingTop: top }]}>
            <View style={estilos.barra}>
              <Texto variante="subtitulo" style={estilos.flex}>
                Avisos
              </Texto>
              <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={() => setAberta(false)} hitSlop={6} style={estilos.botaoIcone}>
                <Icone nome="fechar" tamanho={22} cor="conteudo" />
              </Pressable>
            </View>
            <FlatList
              data={avisos.itens}
              keyExtractor={(aviso) => aviso.id}
              contentContainerStyle={estilos.lista}
              ListEmptyComponent={<EstadoVazio titulo="Nenhum aviso por aqui" descricao="Avisos de agendamentos (novos, reagendados, cancelados e lembretes) aparecem aqui." />}
              ItemSeparatorComponent={() => <View style={estilos.separador} />}
              ListFooterComponent={
                <Texto variante="pequeno" cor="conteudoSuave" style={estilos.politica}>
                  {TEXTO_RETENCAO_NOTIFICACOES}
                </Texto>
              }
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${item.titulo}. ${item.texto}`}
                  onPress={() => {
                    setAberta(false);
                    // Aviso de vínculo: a área do lado de quem recebeu (Equipe da empresa ou Empresas da pessoa).
                    if (item.vinculo) router.navigate(item.vinculo.lado === "empresa" ? "/equipe" : "/vinculos");
                    // Chamada da fila: o aviso já diz tudo; a fila aparece em Seus agendamentos.
                    else if (item.fila) router.navigate("/perfil");
                    else setAgendamento(item.agendamento);
                  }}
                  style={({ pressed }) => [estilos.aviso, pressed && estilos.pressionado]}
                >
                  <View style={estilos.tituloAviso}>
                    {novos.has(item.id) && <View accessibilityLabel="Novo" style={estilos.ponto} />}
                    <Texto variante="corpoForte">{item.titulo}</Texto>
                  </View>
                  <Texto>{item.texto}</Texto>
                  <Texto variante="pequeno" cor="conteudoSuave">
                    {formatarDataHoraCompleta(item.criadoEm)}
                  </Texto>
                </Pressable>
              )}
            />
          </View>
        </Modal>
      )}

      {agendamento && <ModalAgendamento papel={agendamento.papel} agendamentoId={agendamento.id} aoFechar={() => setAgendamento(null)} />}
    </>
  );
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  sino: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  contador: { alignItems: "center", backgroundColor: Cores.perigo, borderColor: Cores.superficie, borderRadius: 999, borderWidth: 2, justifyContent: "center", minWidth: 20, paddingHorizontal: 4, position: "absolute", right: 2, top: 4 },
  textoContador: { color: "#FFFFFF" },
  tela: { backgroundColor: Cores.fundo, flex: 1 },
  barra: { alignItems: "center", backgroundColor: Cores.superficie, borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: Espaco.dois, paddingLeft: Espaco.quatro, paddingRight: Espaco.dois, paddingVertical: Espaco.dois },
  botaoIcone: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  lista: { padding: Espaco.quatro },
  separador: { backgroundColor: Cores.borda, height: StyleSheet.hairlineWidth },
  aviso: { gap: 2, paddingVertical: Espaco.tres },
  pressionado: { opacity: 0.7 },
  tituloAviso: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  ponto: { backgroundColor: Cores.marca, borderRadius: 4, height: 8, width: 8 },
  politica: { borderTopColor: Cores.borda, borderTopWidth: StyleSheet.hairlineWidth, marginTop: Espaco.tres, paddingTop: Espaco.tres, textAlign: "center" },
});
