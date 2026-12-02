import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Botao } from "@/components/ui/botao";
import { Aviso, Carregando } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { Cores, Espaco } from "@/constants/theme";
import { ServicosDaAgenda } from "@/features/agenda/components/servicos-da-agenda";
import { useAgendaDaIdentidade } from "@/features/agenda/hooks/use-agenda-da-identidade";
import { ativarAgenda } from "@/features/agenda/lib/api-agenda";

/**
 * (Como na Web) SERVIÇOS sem sair da proposta: o MESMO cadastro de Agenda → Serviços, numa tela por cima do
 * convite (que continua montado, com o que já foi preenchido). Aqui muda o preço PADRÃO; o preço combinado
 * com cada profissional fica na proposta. A agenda é a da identidade atuante (empresa ou o profissional).
 */
export function ServicosDaEmpresa({ aoFechar, lado = "empresa" }: { aoFechar: () => void; lado?: "empresa" | "profissional" }) {
  const insets = useSafeAreaInsets();
  const { agenda, erroCarga, retorno, pendente, aplicar } = useAgendaDaIdentidade();
  return (
    <Modal animationType="slide" onRequestClose={aoFechar}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[estilos.conteudo, { paddingTop: insets.top + Espaco.tres, paddingBottom: insets.bottom + Espaco.seis }]}>
        <Texto variante="titulo">{lado === "empresa" ? "Serviços da empresa" : "Seus serviços"}</Texto>
        <Texto variante="pequeno" cor="conteudoSuave">
          O mesmo cadastro de Agenda → Serviços. Aqui ficam o preço e a duração PADRÃO.
        </Texto>
        {agenda === undefined && (erroCarga ? <Aviso tom="erro">{erroCarga}</Aviso> : <Carregando texto="Carregando os serviços…" />)}
        {agenda === null && (
          <View style={estilos.coluna}>
            <Texto variante="pequeno" cor="conteudoSuave">
              Os serviços ficam na Agenda. Ative a Agenda para cadastrar o primeiro serviço.
            </Texto>
            <Botao rotulo="Ativar Agenda" carregando={pendente === "agenda-ativar"} textoCarregando="Ativando…" onPress={() => void aplicar(ativarAgenda(), { sucesso: "Agenda ativada", chave: "agenda-ativar" })} />
          </View>
        )}
        {agenda && <ServicosDaAgenda agenda={agenda} aplicar={aplicar} pendente={pendente} erroAcao={retorno?.tom === "erro" ? retorno.texto : null} />}
        {retorno && <Aviso tom={retorno.tom === "erro" ? "erro" : "informacao"}>{retorno.texto}</Aviso>}
        <Botao rotulo="Voltar à proposta" aparencia="secundario" onPress={aoFechar} />
      </ScrollView>
    </Modal>
  );
}

const estilos = StyleSheet.create({
  conteudo: { backgroundColor: Cores.fundo, gap: Espaco.tres, paddingHorizontal: Espaco.quatro },
  coluna: { gap: Espaco.dois },
});
