import { Alert, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";
import { Aviso } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { Espaco } from "@/constants/theme";
import type { RetornoAcao } from "@/features/profissional/hooks/use-perfil-profissional-do-dono";
import { SecaoBloqueios, SecaoLembretesAgenda, SecaoRegrasAgenda, type PropsAgenda } from "@/features/profissional/components/etapa-agenda";
import { desativarAgenda } from "../lib/api-agenda";

export type ConfiguracaoDaAgenda = "regras" | "bloqueios" | "lembretes";

export const TEXTO_DESATIVAR_AGENDA = "Novos agendamentos deixarão de ficar disponíveis. Seus compromissos e histórico serão mantidos.";

/**
 * REGRAS, BLOQUEIOS e LEMBRETES dentro da aba Agenda (a mesma da Web), todos da agenda da identidade
 * (`/agenda/...`), com ou sem Perfil Profissional. A tela lê a agenda uma vez e passa o estado.
 * "Desativar Agenda" mora no fim das Regras.
 */
export function ConfiguracaoAgenda({
  parte,
  aoIrParaAtividades,
  ...props
}: PropsAgenda & { parte: ConfiguracaoDaAgenda; aoIrParaAtividades?: (() => void) | undefined }) {
  return (
    <>
      {parte === "regras" && (
        <>
          <SecaoRegrasAgenda {...props} aoIrParaAtividades={aoIrParaAtividades} />
          {props.agenda.ativa && (
            <View style={estilos.desativar}>
              <Texto cor="conteudoSuave">Desativar guarda tudo o que já está marcado e configurado; você pode reativar quando quiser.</Texto>
              <Botao
                rotulo="Desativar Agenda"
                aparencia="discreto"
                compacto
                disabled={props.pendente !== null}
                carregando={props.pendente === "agenda-desativar"}
                onPress={() =>
                  Alert.alert("Desativar Agenda?", TEXTO_DESATIVAR_AGENDA, [
                    { text: "Cancelar", style: "cancel" },
                    { text: "Desativar", style: "destructive", onPress: () => void props.aplicar(desativarAgenda(), { sucesso: "Agenda desativada", chave: "agenda-desativar" }) },
                  ])
                }
              />
            </View>
          )}
        </>
      )}
      {parte === "bloqueios" && <SecaoBloqueios {...props} />}
      {parte === "lembretes" && <SecaoLembretesAgenda {...props} />}
    </>
  );
}

/** O resultado da última ação (o app não tem os avisos flutuantes da Web): fica até a próxima. */
export function RetornoDaAcao({ retorno }: { retorno: RetornoAcao }) {
  if (!retorno) return null;
  return (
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
  );
}

const estilos = StyleSheet.create({
  sucesso: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  desativar: { gap: Espaco.dois },
});
