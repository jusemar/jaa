import { useRouter, type Href } from "expo-router";
import { Pressable, StyleSheet } from "react-native";
import { Icone } from "@/components/ui/icone";
import { Texto } from "@/components/ui/texto";
import { Cores, Espaco, Raio } from "@/constants/theme";

/**
 * PESQUISAR NO JAA — a porta de entrada: tocar abre a pesquisa em tela cheia (`/busca`), a busca única de
 * pessoas, empresas, profissionais, serviços e produtos.
 */
export function PesquisaJaa() {
  const router = useRouter();
  return (
    <Pressable accessibilityRole="search" accessibilityLabel="Pesquisar no Jaaa" onPress={() => router.push("/busca" as Href)} style={estilos.campo}>
      <Icone nome="busca" tamanho={16} />
      <Texto variante="pequeno" cor="conteudoSuave">
        Pesquisar no Jaaa
      </Texto>
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  campo: {
    alignItems: "center",
    backgroundColor: Cores.superficie,
    borderColor: Cores.borda,
    borderRadius: Raio.compacto,
    borderWidth: 1,
    flexDirection: "row",
    gap: Espaco.dois,
    minHeight: 44,
    paddingHorizontal: Espaco.tres,
  },
});
