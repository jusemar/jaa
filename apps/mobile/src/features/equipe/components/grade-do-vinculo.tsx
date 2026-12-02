import type { PeriodoAtendimento } from "@jaa/contratos";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Icone } from "@/components/ui/icone";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { NOME_DIA_CURTO, adicionarPeriodo, alternarDia, mudarPeriodo, removerPeriodo } from "../lib/equipe";

/**
 * A GRADE de um vínculo (dias que atende pela empresa e os períodos de cada um), a mesma do editor de proposta e de
 * "Propor novos horários". Só desenha e devolve a grade mudada; quem usa decide o que fazer com ela.
 */
export function GradeDoVinculo({ periodos, aoMudar }: { periodos: readonly PeriodoAtendimento[]; aoMudar: (periodos: PeriodoAtendimento[]) => void }) {
  return (
    <>
        <View style={estilos.dias}>
        {[1, 2, 3, 4, 5, 6, 7].map((dia) => {
          const ligado = periodos.some((periodo) => periodo.diaSemana === dia);
          return (
            <Pressable key={dia} accessibilityRole="button" accessibilityState={{ selected: ligado }} onPress={() => aoMudar(alternarDia(periodos, dia))} style={[estilos.dia, ligado && estilos.diaLigado]}>
              <Texto variante="pequenoForte" cor={ligado ? "marcaConteudo" : "conteudoSuave"}>
                {NOME_DIA_CURTO[dia]}
              </Texto>
            </Pressable>
          );
        })}
      </View>
      {[1, 2, 3, 4, 5, 6, 7]
        .filter((dia) => periodos.some((periodo) => periodo.diaSemana === dia))
        .map((dia) => (
          <View key={dia} style={estilos.diaGrade}>
            <Texto variante="corpoForte" style={estilos.nomeDia}>
              {NOME_DIA_CURTO[dia]}
            </Texto>
            <View style={estilos.flex}>
              {periodos.map((periodo, indice) =>
                periodo.diaSemana !== dia ? null : (
                  <View key={indice} style={estilos.linha}>
                    <TextInput accessibilityLabel={`Início ${NOME_DIA_CURTO[dia]}`} value={periodo.inicio} maxLength={5} keyboardType="numbers-and-punctuation" onChangeText={(texto) => aoMudar(mudarPeriodo(periodos, indice, "inicio", texto))} style={[estilos.entrada, estilos.hora]} />
                    <Texto cor="conteudoSuave">–</Texto>
                    <TextInput accessibilityLabel={`Fim ${NOME_DIA_CURTO[dia]}`} value={periodo.fim} maxLength={5} keyboardType="numbers-and-punctuation" onChangeText={(texto) => aoMudar(mudarPeriodo(periodos, indice, "fim", texto))} style={[estilos.entrada, estilos.hora]} />
                    <Pressable accessibilityRole="button" accessibilityLabel="Remover horário" onPress={() => aoMudar(removerPeriodo(periodos, indice))} style={estilos.icone}>
                      <Icone nome="lixeira" tamanho={18} />
                    </Pressable>
                  </View>
                ),
              )}
              <Pressable accessibilityRole="button" onPress={() => aoMudar(adicionarPeriodo(periodos, dia))} style={estilos.maisHorario}>
                <Icone nome="mais" tamanho={16} cor="marca" />
                <Texto variante="pequenoMedio" cor="marca">
                  Horário
                </Texto>
              </Pressable>
            </View>
          </View>
        ))}
    </>
  );
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  linha: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  entrada: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, color: Cores.conteudo, minHeight: ALTURA_TOQUE, minWidth: 96, paddingHorizontal: Espaco.dois },
  hora: { minWidth: 72, textAlign: "center" },
  dias: { flexDirection: "row", gap: Espaco.um },
  dia: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, flex: 1, justifyContent: "center", minHeight: ALTURA_TOQUE },
  diaLigado: { backgroundColor: Cores.marca, borderColor: Cores.marca },
  diaGrade: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.compacto, flexDirection: "row", gap: Espaco.dois, padding: Espaco.dois },
  nomeDia: { paddingTop: Espaco.tres, width: 36 },
  icone: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  maisHorario: { alignItems: "center", flexDirection: "row", gap: Espaco.um, minHeight: ALTURA_TOQUE },
});
