import { RASCUNHO_ATIVIDADE_NAO_ENCONTRADA, type AtividadeSugerida, type ServicoCatalogo } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Cartao } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { useFalarComSuporte } from "@/features/suporte/components/suporte";
import { pesquisarAtividades } from "../lib/api-perfil-profissional";
import {
  ESPERA_PESQUISA_ATIVIDADE_MS,
  TEXTO_ATIVIDADE_NAO_ENCONTRADA,
  detalheDaSugestao,
  devePesquisarAtividade,
  mensagemPesquisaAtividade,
  sugestoesEscolhiveis,
  type SituacaoPesquisaAtividade,
} from "../lib/pesquisa-atividade";

/**
 * ESCOLHER A ATIVIDADE pesquisando: digita-se e o servidor devolve até 5 do catálogo oficial do Jaaa
 * (nome, sinônimos, sem acento). Nada de lista gigante nem de texto livre: faltou a atividade, o
 * Suporte abre com o rascunho pronto — quem envia é a pessoa.
 */
export function PesquisaAtividade({
  catalogo,
  pendente,
  aoEscolher,
  aoCancelar,
}: {
  catalogo: ReadonlyMap<string, ServicoCatalogo>;
  pendente: string | null;
  aoEscolher: (servico: ServicoCatalogo) => void;
  aoCancelar: () => void;
}) {
  const falarComSuporte = useFalarComSuporte();
  const [texto, setTexto] = useState("");
  const [sugestoes, setSugestoes] = useState<AtividadeSugerida[]>([]);
  const [situacao, setSituacao] = useState<SituacaoPesquisaAtividade>("ocioso");

  useEffect(() => {
    if (!devePesquisarAtividade(texto)) return;
    let ativo = true;
    const temporizador = setTimeout(() => {
      setSituacao("buscando");
      void pesquisarAtividades(texto.trim()).then((resposta) => {
        if (!ativo) return;
        setSugestoes(resposta.ok ? resposta.dados : []);
        setSituacao(resposta.ok ? "pronto" : "erro");
      });
    }, ESPERA_PESQUISA_ATIVIDADE_MS);
    return () => {
      ativo = false;
      clearTimeout(temporizador);
    };
  }, [texto]);

  // Com menos de 2 letras não há sugestão (nem a de uma pesquisa anterior).
  const visiveis = devePesquisarAtividade(texto) ? sugestoesEscolhiveis(sugestoes, catalogo) : [];
  const mensagem = mensagemPesquisaAtividade(texto, situacao, visiveis.length);

  return (
    <Cartao style={estilos.cartao}>
      <CampoTexto
        rotulo="Qual é a sua atividade?"
        value={texto}
        placeholder="Pesquisar atividade"
        autoFocus
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        maxLength={80}
        onChangeText={setTexto}
        {...(mensagem ? { dica: mensagem } : {})}
      />

      {visiveis.length > 0 && (
        <View accessibilityRole="list" accessibilityLabel="Atividades encontradas" style={estilos.lista}>
          {visiveis.map(({ sugestao, servico }, indice) => {
            const adicionando = pendente === `adicionar-${servico.id}`;
            const detalhe = detalheDaSugestao(sugestao);
            return (
              <Pressable
                key={sugestao.id}
                accessibilityRole="button"
                accessibilityLabel={`${sugestao.nome}, ${detalhe}`}
                accessibilityState={{ disabled: pendente !== null, busy: adicionando }}
                disabled={pendente !== null}
                onPress={() => aoEscolher(servico)}
                style={({ pressed }) => [estilos.item, indice > 0 && estilos.itemComDivisa, (pressed || (pendente !== null && !adicionando)) && estilos.apagado]}
              >
                <View style={estilos.flex}>
                  <Texto variante="corpoMedio">{sugestao.nome}</Texto>
                  <Texto variante="pequeno" cor="conteudoSuave">
                    {adicionando ? "Adicionando…" : detalhe}
                  </Texto>
                </View>
                <Icone nome="mais" tamanho={20} cor="marca" />
              </Pressable>
            );
          })}
        </View>
      )}

      <View style={estilos.acoes}>
        <Botao rotulo="Cancelar" aparencia="discreto" disabled={pendente !== null} onPress={aoCancelar} />
      </View>
      {/* O catálogo é do Jaaa (não é campo livre): faltou a atividade, o Suporte ajuda. */}
      <Pressable accessibilityRole="button" onPress={() => void falarComSuporte(RASCUNHO_ATIVIDADE_NAO_ENCONTRADA)} hitSlop={6} style={estilos.linkSuporte}>
        <Texto variante="pequeno" cor="conteudoSuave" style={estilos.sublinhado}>
          {TEXTO_ATIVIDADE_NAO_ENCONTRADA}
        </Texto>
      </Pressable>
    </Cartao>
  );
}

const estilos = StyleSheet.create({
  cartao: { gap: Espaco.tres, padding: Espaco.quatro },
  flex: { flex: 1, gap: Espaco.um, minWidth: 0 },
  lista: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, overflow: "hidden" },
  item: { alignItems: "center", flexDirection: "row", gap: Espaco.tres, minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres, paddingVertical: Espaco.dois },
  itemComDivisa: { borderTopColor: Cores.borda, borderTopWidth: StyleSheet.hairlineWidth },
  apagado: { opacity: 0.5 },
  acoes: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  linkSuporte: { alignSelf: "flex-start", justifyContent: "center", minHeight: ALTURA_TOQUE },
  sublinhado: { textDecorationLine: "underline" },
});
