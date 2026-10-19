import { LIMITES_PALAVRAS_CHAVE } from "@jaa/contratos";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Secao } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco } from "@/constants/theme";
import { salvarPalavrasChave } from "../lib/api-perfil-profissional";
import { adicionarPalavra } from "../lib/oferta-profissional";
import type { PropsEtapa } from "./pecas";

/**
 * "PALAVRAS PELAS QUAIS PODEM ME ENCONTRAR" — a mesma seção da Web: termos livres do perfil (até 10)
 * para o que o catálogo não prevê. Adicionar e remover salvam na hora a lista inteira.
 */
export function SecaoPalavrasChave({ perfil, aplicar, pendente }: PropsEtapa) {
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const palavras = perfil.palavrasChave;
  const cheia = palavras.length >= LIMITES_PALAVRAS_CHAVE.maximoPorPerfil;

  async function adicionar() {
    const resultado = adicionarPalavra(palavras, texto);
    if (!resultado.ok) {
      setErro(resultado.erro);
      return;
    }
    setErro(null);
    if (await aplicar(salvarPalavrasChave(resultado.palavras), { chave: "palavras-chave" })) setTexto("");
  }

  return (
    <Secao titulo="Palavras pelas quais podem me encontrar" descricao={`${palavras.length} de ${LIMITES_PALAVRAS_CHAVE.maximoPorPerfil}`}>
      <Texto cor="conteudoSuave">O que você resolve e a lista de atividades não diz. Exemplo: chuveiro, tomada, ventilador de teto.</Texto>

      {palavras.length > 0 && (
        <View style={estilos.chips}>
          {palavras.map((palavra, indice) => (
            <View key={palavra} style={estilos.chip}>
              <Texto>{palavra}</Texto>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remover ${palavra}`}
                disabled={pendente !== null}
                hitSlop={4}
                onPress={() => void aplicar(salvarPalavrasChave(palavras.filter((_, outro) => outro !== indice)), { chave: "palavras-chave" })}
                style={estilos.remover}
              >
                <Icone nome="fechar" tamanho={16} />
              </Pressable>
            </View>
          ))}
        </View>
      )}

      {cheia ? (
        <Texto cor="conteudoSuave">Você chegou ao máximo de {LIMITES_PALAVRAS_CHAVE.maximoPorPerfil} palavras. Remova uma para incluir outra.</Texto>
      ) : (
        <>
          <CampoTexto
            rotulo="Nova palavra ou expressão"
            placeholder="Ex.: troca de disjuntor"
            value={texto}
            maxLength={LIMITES_PALAVRAS_CHAVE.tamanhoMaximo + 10}
            returnKeyType="done"
            onSubmitEditing={() => void adicionar()}
            onChangeText={(valor) => {
              setTexto(valor);
              setErro(null);
            }}
            erro={erro}
          />
          <Botao rotulo="Adicionar" aparencia="secundario" compacto carregando={pendente === "palavras-chave"} textoCarregando="Salvando…" disabled={pendente !== null || texto.trim() === ""} onPress={() => void adicionar()} />
        </>
      )}
    </Secao>
  );
}

const estilos = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  chip: { alignItems: "center", backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: 999, borderWidth: 1, flexDirection: "row", minHeight: ALTURA_TOQUE, paddingLeft: Espaco.tres },
  remover: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: 40 },
});
