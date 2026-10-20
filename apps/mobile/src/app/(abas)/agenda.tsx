import { useLocalSearchParams } from "expo-router";
import { TelaDaArea } from "@/features/navegacao/components/tela-da-area";

/** Aba AGENDA do profissional: os atendimentos e, em seções, regras, bloqueios e lembretes. `?secao=regras` abre direto nelas. */
export default function AgendaScreen() {
  const { secao } = useLocalSearchParams<{ secao?: string }>();
  return <TelaDaArea area="agenda" secao={secao} />;
}
