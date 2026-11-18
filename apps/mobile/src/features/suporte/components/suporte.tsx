import { useCallback } from "react";
import { Alert, Pressable, StyleSheet } from "react-native";
import { Icone } from "@/components/ui/icone";
import { Selo, SeloEmpresa } from "@/components/ui/superficies";
import { ALTURA_TOQUE } from "@/constants/theme";
import { useAbrirConversa } from "@/features/conversas/hooks/use-abrir-conversa";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";
import { buscarSuporte, ehSuporte, useSuporte } from "../lib/suporte";

/** O selo ao lado do nome: "Suporte oficial" (nunca "Empresa", nunca loja); empresa comum, "Empresa". */
export function SeloIdentidade({ identidade }: { identidade: { tipo: "pessoal" | "empresarial"; identidadeId: string } }) {
  const suporte = useSuporte();
  if (ehSuporte(suporte, identidade.identidadeId)) return <Selo rotulo="Suporte oficial" tom="marca" />;
  return identidade.tipo === "empresarial" ? <SeloEmpresa /> : null;
}

/**
 * "Falar com o Suporte": o servidor diz quem é e a conversa é a de sempre, na identidade atuante.
 * `rascunho` só PREENCHE o campo de mensagem — quem envia é a pessoa.
 */
export function useFalarComSuporte() {
  const { ativa } = useIdentidadeAtiva();
  const { abrirCom } = useAbrirConversa(ativa?.identidadeId ?? "");
  return useCallback(
    async (rascunho?: string) => {
      const suporte = await buscarSuporte();
      if (!suporte) {
        Alert.alert("Suporte indisponível", "Tente de novo em instantes.");
        return;
      }
      await abrirCom(suporte.nomeUsuario, rascunho);
    },
    [abrirCom],
  );
}

/** AJUDA na barra do topo: o caminho curto para o Suporte oficial do Jaaa. */
export function BotaoAjuda() {
  const falarComSuporte = useFalarComSuporte();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Ajuda"
      hitSlop={4}
      style={estilos.botao}
      onPress={() =>
        Alert.alert("Ajuda", "Dúvida, problema ou sugestão? Converse com a equipe do Jaaa pelo próprio Jaaa.", [
          { text: "Falar com o Suporte", onPress: () => void falarComSuporte() },
          { text: "Voltar", style: "cancel" },
        ])
      }
    >
      <Icone nome="ajuda" tamanho={22} cor="conteudoSuave" />
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  botao: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
});
