import { Stack } from "expo-router";
import { Cores } from "@/constants/theme";

/*
 * "MAIS": as áreas que não couberam na barra inferior. Uma pilha própria — a lista e, por cima, a área
 * escolhida —, então o "voltar" do Android e tocar de novo em "Mais" voltam à lista.
 */
export default function LayoutMais() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Cores.fundo } }} />;
}
