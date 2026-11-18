import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Texto } from "@/components/ui/texto";
import { ALTURA_BARRA_TOPO, Cores, Espaco } from "@/constants/theme";
import { SeletorIdentidade } from "@/features/identidades/components/seletor-identidade";
import { SinoAvisos } from "@/features/notificacoes/components/sino-avisos";
import { BotaoAjuda } from "@/features/suporte/components/suporte";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";

/*
 * BARRA DO TOPO de todas as áreas do app (via `Tela` e a lista de Conversas): à esquerda, o avatar da
 * identidade atuante (toque = trocar); à direita, Ajuda e avisos. Some quando uma conversa toma a tela.
 *
 * A linha tem altura FIXA (`ALTURA_BARRA_TOPO`) e só ícones de tamanho fixo: o nome da identidade (que
 * fica no seletor) e o tamanho da fonte do sistema não mudam a barra. "Sair" mora no fim do Perfil.
 * Margens: o avatar alinha com a margem do conteúdo (`quatro`) e os ícones da direita, cujo alvo de
 * toque já tem respiro próprio, com a mesma margem visual.
 */
export function BarraTopo() {
  const { top } = useSafeAreaInsets();
  const { operaveis, ativa, erro, selecionar } = useIdentidadeAtiva();

  return (
    <View style={[estilos.barra, { paddingTop: top }]}>
      <View style={estilos.linha}>
        <SeletorIdentidade operaveis={operaveis} ativa={ativa} aoSelecionar={(identidadeId) => void selecionar(identidadeId)} />
        <View style={estilos.acoes}>
          {/* Ajuda (Suporte oficial) — não para o próprio Suporte, agindo como ele. */}
          {!(ativa?.tipo === "empresarial" && ativa.oficial) && <BotaoAjuda />}
          <SinoAvisos />
        </View>
      </View>
      {erro && (
        <Texto variante="pequeno" cor="perigo" accessibilityRole="alert" style={estilos.erro}>
          {erro}
        </Texto>
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  barra: { backgroundColor: Cores.superficie, borderBottomColor: Cores.borda, borderBottomWidth: 1 },
  // `tres` + o respiro `um` do gatilho = margem `quatro` do conteúdo; à direita, o alvo de 44 do ícone faz o resto.
  linha: { alignItems: "center", flexDirection: "row", height: ALTURA_BARRA_TOPO, justifyContent: "space-between", paddingLeft: Espaco.tres, paddingRight: Espaco.um },
  acoes: { alignItems: "center", flexDirection: "row" },
  erro: { paddingBottom: Espaco.dois, paddingHorizontal: Espaco.quatro },
});
