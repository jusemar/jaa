import type { Agendamento, EtapaAtendimento } from "@jaa/contratos";
import { StyleSheet, View } from "react-native";
import { Icone } from "@/components/ui/icone";
import { Texto } from "@/components/ui/texto";
import { Cores, Espaco, Raio, type Cor } from "@/constants/theme";
import { ROTULO_ESTADO_ADMIN, TOM_ESTADO, etapaVisivel } from "../lib/apresentacao-atendimento";

const ICONE: Record<EtapaAtendimento, "calendario" | "cliente" | "tocar" | "check" | "fechar" | "informacao"> = {
  agendado: "calendario",
  chegou: "cliente",
  em_atendimento: "tocar",
  concluido: "check",
  cancelado: "fechar",
  nao_compareceu: "informacao",
};

const CORES: Record<(typeof TOM_ESTADO)[EtapaAtendimento], { fundo: Cor; borda: Cor; texto: Cor }> = {
  marca: { fundo: "marcaSuave", borda: "marca", texto: "marcaSuaveConteudo" },
  atencao: { fundo: "ouroSuave", borda: "ouro", texto: "conteudo" },
  ativo: { fundo: "marca", borda: "marca", texto: "marcaConteudo" },
  neutro: { fundo: "superficieSuave", borda: "borda", texto: "conteudo" },
  perigo: { fundo: "perigoSuave", borda: "perigo", texto: "perigo" },
  aviso: { fundo: "ouroSuave", borda: "aviso", texto: "aviso" },
};

/** O ESTADO do atendimento para quem administra (como na Web): texto + ícone + cor, a mesma hierarquia em toda a agenda. */
export function SeloEstado({ agendamento }: { agendamento: Pick<Agendamento, "status" | "operacao"> }) {
  const etapa = etapaVisivel(agendamento);
  const tom = CORES[TOM_ESTADO[etapa]];
  return (
    <View style={[estilos.selo, { backgroundColor: Cores[tom.fundo], borderColor: Cores[tom.borda] }]}>
      <Icone nome={ICONE[etapa]} tamanho={13} cor={tom.texto} />
      <Texto variante="pequenoMedio" cor={tom.texto}>
        {ROTULO_ESTADO_ADMIN[etapa]}
      </Texto>
    </View>
  );
}

const estilos = StyleSheet.create({
  selo: { alignItems: "center", alignSelf: "flex-start", borderRadius: Raio.compacto, borderWidth: 1, flexDirection: "row", gap: Espaco.um, paddingHorizontal: Espaco.dois, paddingVertical: 2 },
});
