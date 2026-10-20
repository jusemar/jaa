import { StyleSheet, View } from "react-native";
import { Icone } from "@/components/ui/icone";
import { Aviso, Carregando, EstadoVazio } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { Espaco } from "@/constants/theme";
import { usePerfilProfissionalDoDono } from "@/features/profissional/hooks/use-perfil-profissional-do-dono";
import { SecaoBloqueios, SecaoLembretesAgenda, SecaoRegrasAgenda } from "@/features/profissional/components/etapa-agenda";

export type ConfiguracaoDaAgenda = "regras" | "bloqueios" | "lembretes";

/**
 * REGRAS, BLOQUEIOS e LEMBRETES dentro da aba Agenda (a mesma da Web). A Agenda ainda pertence ao
 * Perfil Profissional no servidor (`/profissional/perfil/agenda*`): a configuração lê e altera o MESMO
 * perfil que a aba Profissional, pelo mesmo hook — só o lugar na tela mudou.
 */
export function ConfiguracaoAgenda({ parte, aoAbrirProfissional }: { parte: ConfiguracaoDaAgenda; aoAbrirProfissional?: (() => void) | undefined }) {
  const { perfil, erroCarga, retorno, pendente, aplicar } = usePerfilProfissionalDoDono();

  if (perfil === undefined) return erroCarga ? <Aviso tom="erro">{erroCarga}</Aviso> : <Carregando />;
  if (perfil === null) return <EstadoVazio titulo="Sem Perfil Profissional" descricao="A Agenda usa as atividades e os horários do seu Perfil Profissional." />;

  const props = { perfil, aplicar, pendente };
  return (
    <>
      {retorno && (
        <View accessibilityLiveRegion="polite">
          {retorno.tom === "erro" ? (
            <Aviso tom="erro">{retorno.texto}</Aviso>
          ) : (
            <View style={estilos.sucesso}>
              <Icone nome="check" tamanho={16} cor="marca" />
              <Texto variante="corpoMedio" cor="marca">
                {retorno.texto}
              </Texto>
            </View>
          )}
        </View>
      )}
      {parte === "regras" && <SecaoRegrasAgenda {...props} aoIrParaAtividades={aoAbrirProfissional} />}
      {parte === "bloqueios" && <SecaoBloqueios {...props} />}
      {parte === "lembretes" && <SecaoLembretesAgenda {...props} />}
    </>
  );
}

const estilos = StyleSheet.create({
  sucesso: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
});
