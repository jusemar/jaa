import { useLocalSearchParams } from "expo-router";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";
import { TelaPerfil } from "@/features/perfil/components/tela-perfil";

export default function PerfilScreen() {
  const { ativa } = useIdentidadeAtiva();
  // `?abrir=agenda`: atalho "Configurar agenda" da aba Agenda (abre o Perfil profissional na etapa Agenda).
  const { abrir } = useLocalSearchParams<{ abrir?: string }>();
  if (!ativa) return null;
  // `key`: agindo como a empresa, "meu perfil" é o perfil DA EMPRESA.
  return (
    <TelaPerfil
      key={`${ativa.identidadeId}:${abrir ?? ""}`}
      ehEmpresa={ativa.tipo === "empresarial"}
      empresaId={ativa.tipo === "empresarial" ? ativa.empresa.id : undefined}
      abrirProfissionalNaAgenda={abrir === "agenda"}
    />
  );
}
