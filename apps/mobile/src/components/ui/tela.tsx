import type { ReactNode, RefObject } from "react";
import { KeyboardAvoidingView, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { BarraTopo } from "@/components/navegacao/barra-topo";
import { Cores, Espaco } from "@/constants/theme";

/*
 * Moldura das ÁREAS que não são a conversa (Contatos, Entregas, Agenda, Perfil, Pedidos, Produtos,
 * Logística) — como na Web: a barra do topo (avatar "Agindo como", Ajuda, avisos) e uma coluna de conteúdo com respiro, rolável. O espaço no fim deixa o
 * último bloco livre da barra de navegação inferior.
 */
export function Tela({
  atualizando = false,
  aoAtualizar,
  rodape,
  rolagem,
  children,
}: {
  atualizando?: boolean;
  aoAtualizar?: () => void;
  /** Barra de ações presa embaixo, fora da rolagem (ex.: "Salvar produto"). */
  rodape?: ReactNode;
  /** Para levar a rolagem até um bloco (ex.: o que tem alteração não salva): a rolagem e o conteúdo dela. */
  rolagem?: { lista: RefObject<ScrollView | null>; conteudo: RefObject<View | null> };
  children: ReactNode;
}) {
  return (
    <View style={estilos.tela}>
      <BarraTopo />
      <KeyboardAvoidingView behavior="padding" style={estilos.flex}>
        <ScrollView
          ref={rolagem?.lista}
          keyboardShouldPersistTaps="handled"
          refreshControl={aoAtualizar ? <RefreshControl refreshing={atualizando} onRefresh={aoAtualizar} tintColor={Cores.marca} colors={[Cores.marca]} /> : undefined}>
          {/* O conteúdo numa View própria: é a referência para medir onde fica um bloco (`rolagem.conteudo`). */}
          <View ref={rolagem?.conteudo} style={estilos.conteudo}>
            {children}
          </View>
        </ScrollView>
        {rodape}
      </KeyboardAvoidingView>
    </View>
  );
}

const estilos = StyleSheet.create({
  tela: { backgroundColor: Cores.fundo, flex: 1 },
  flex: { flex: 1 },
  conteudo: { gap: Espaco.cinco, paddingBottom: 96, paddingHorizontal: Espaco.quatro, paddingTop: Espaco.quatro },
});
