import { Redirect, useLocalSearchParams } from "expo-router";
import { useAreas } from "@/features/navegacao/components/provedor-areas";
import { TelaDaArea } from "@/features/navegacao/components/tela-da-area";
import { ehIdArea } from "@/features/navegacao/lib/areas";

/** Uma área que não coube na barra, aberta dentro de "Mais". Área que não é desta identidade → a lista. */
export default function AreaNoMaisScreen() {
  const { area, secao } = useLocalSearchParams<{ area: string; secao?: string }>();
  const { excedentes } = useAreas();
  if (!ehIdArea(area) || !excedentes.includes(area)) return <Redirect href="/mais" />;
  return <TelaDaArea area={area} secao={secao} />;
}
