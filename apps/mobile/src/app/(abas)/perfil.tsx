import { Redirect, useLocalSearchParams } from "expo-router";
import { TelaDaArea } from "@/features/navegacao/components/tela-da-area";

export default function PerfilScreen() {
  /*
   * `?abrir=agenda` era o atalho "Configurar agenda" (abria o Perfil profissional na etapa Agenda). As
   * regras agora moram na própria Agenda: o endereço antigo continua funcionando e leva até elas.
   */
  const { abrir } = useLocalSearchParams<{ abrir?: string }>();
  if (abrir === "agenda") return <Redirect href={{ pathname: "/agenda", params: { secao: "regras" } }} />;
  return <TelaDaArea area="perfil" />;
}
