import { useLocalSearchParams } from "expo-router";
import { TelaDaArea } from "@/features/navegacao/components/tela-da-area";

/** Aba PROFISSIONAL: o Perfil Profissional da pessoa (atividades, onde atende, como encontram). `?secao=` abre uma seção. */
export default function ProfissionalScreen() {
  const { secao } = useLocalSearchParams<{ secao?: string }>();
  return <TelaDaArea area="profissional" secao={secao} />;
}
