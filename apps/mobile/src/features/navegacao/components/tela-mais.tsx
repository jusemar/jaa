import { Pressable, StyleSheet, View } from "react-native";
import { Icone, type NomeIcone } from "@/components/ui/icone";
import { Cartao, EstadoVazio } from "@/components/ui/superficies";
import { Tela } from "@/components/ui/tela";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco } from "@/constants/theme";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";
import { DESCRICAO_DA_AREA, rotuloDaArea, type IdArea } from "../lib/areas";
import { useAreas } from "./provedor-areas";

export const ICONE_DA_AREA: Record<IdArea, NomeIcone> = {
  conversas: "conversa",
  contatos: "pessoas",
  entregas: "entrega",
  profissional: "maleta",
  agenda: "calendario",
  vinculos: "loja",
  perfil: "perfil",
  pedidos: "pedidos",
  produtos: "etiqueta",
  logistica: "local",
  equipe: "pessoas",
};

/** "MAIS": as áreas que não couberam na barra inferior. Nenhuma some — só muda de lugar. */
export function TelaMais() {
  const { excedentes, abrirArea } = useAreas();
  const { ativa } = useIdentidadeAtiva();
  return (
    <Tela>
      <Texto variante="titulo" accessibilityRole="header">
        Mais
      </Texto>
      {excedentes.length === 0 ? (
        <EstadoVazio titulo="Tudo à mão" descricao="Todas as suas áreas estão na barra de baixo." />
      ) : (
        <Cartao style={estilos.lista}>
          {excedentes.map((area, indice) => (
            <Pressable
              key={area}
              accessibilityRole="button"
              accessibilityLabel={`${rotuloDaArea(area, ativa)}. ${DESCRICAO_DA_AREA[area]}`}
              onPress={() => abrirArea(area)}
              style={({ pressed }) => [estilos.item, indice > 0 && estilos.separador, pressed && estilos.pressionado]}>
              <Icone nome={ICONE_DA_AREA[area]} tamanho={22} cor="marca" />
              <View style={estilos.flex}>
                <Texto variante="corpoForte">{rotuloDaArea(area, ativa)}</Texto>
                <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={2}>
                  {DESCRICAO_DA_AREA[area]}
                </Texto>
              </View>
              <Icone nome="seta" tamanho={18} cor="conteudoSuave" />
            </Pressable>
          ))}
        </Cartao>
      )}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  lista: { paddingHorizontal: Espaco.quatro, paddingVertical: Espaco.um },
  item: { alignItems: "center", flexDirection: "row", gap: Espaco.tres, minHeight: ALTURA_TOQUE + Espaco.quatro, paddingVertical: Espaco.dois },
  separador: { borderTopColor: Cores.borda, borderTopWidth: StyleSheet.hairlineWidth },
  pressionado: { opacity: 0.6 },
});
