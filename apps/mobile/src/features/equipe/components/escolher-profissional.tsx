import type { IdentidadeVisivel, VinculoProfissional } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AvatarIdentidade } from "@/components/ui/avatar";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Carregando } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { pesquisarNoJaa } from "@/features/contatos/lib/api-contatos";
import { conferirPessoaPeloUsuario } from "../lib/api-equipe";
import { candidatosAoConvite, ROTULO_SITUACAO_NA_EQUIPE, situacaoNaEquipe, TERMO_MINIMO_CONVITE } from "../lib/convite";

/**
 * (Como na Web) QUEM CONVIDAR: sugestões por nome ou @usuario enquanto se digita (a pesquisa de sempre, espera
 * de 300 ms), com foto, nome e @usuario. Só pessoas; quem já tem vínculo em aberto abre o vínculo existente.
 * Digitar o @usuario exato e "Continuar" também vale: a identidade é conferida antes de seguir.
 */
export function EscolherProfissional({
  euIdentidadeId,
  vinculos,
  aoEscolher,
  aoAbrirVinculo,
}: {
  euIdentidadeId: string;
  vinculos: readonly VinculoProfissional[] | null;
  aoEscolher: (pessoa: IdentidadeVisivel) => void;
  aoAbrirVinculo: (vinculoId: string) => void;
}) {
  const [termo, setTermo] = useState("");
  const [resultado, setResultado] = useState<{ termo: string; pessoas: IdentidadeVisivel[] | null; erro: string | null } | null>(null);
  const [conferindo, setConferindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const limpo = termo.trim();
  const valido = limpo.replace(/^@/, "").length >= TERMO_MINIMO_CONVITE;

  useEffect(() => {
    if (!valido) return undefined;
    let ativo = true;
    const espera = setTimeout(() => {
      void pesquisarNoJaa(limpo).then((resposta) => {
        if (!ativo) return;
        setResultado(resposta.ok ? { termo: limpo, pessoas: candidatosAoConvite(resposta.dados, euIdentidadeId), erro: null } : { termo: limpo, pessoas: null, erro: resposta.mensagem });
      });
    }, 300);
    return () => {
      ativo = false;
      clearTimeout(espera);
    };
  }, [limpo, valido, euIdentidadeId]);

  const atual = resultado && resultado.termo === limpo ? resultado : null;

  function escolher(pessoa: IdentidadeVisivel) {
    const situacao = situacaoNaEquipe(vinculos, pessoa.identidadeId);
    if (situacao.tipo !== "livre") aoAbrirVinculo(situacao.vinculoId);
    else aoEscolher(pessoa);
  }

  async function continuarPeloUsuario() {
    const usuario = limpo.replace(/^@/, "").toLowerCase();
    if (usuario.length < 3) return;
    setErro(null);
    setConferindo(true);
    const resposta = await conferirPessoaPeloUsuario(usuario);
    setConferindo(false);
    if (!resposta.ok || resposta.dados.tipo !== "pessoal") {
      setErro("Nenhuma pessoa com este @usuario. Confira ou escolha alguém da lista.");
      return;
    }
    const { identidadeId, nomeExibicao, nomeUsuario, fotoUrl } = resposta.dados;
    escolher({ identidadeId, tipo: "pessoal", nomeExibicao, nomeUsuario, fotoUrl });
  }

  return (
    <View style={estilos.coluna}>
      <CampoTexto
        rotulo="Quem você quer convidar?"
        placeholder="Nome ou @usuario"
        autoCapitalize="none"
        autoCorrect={false}
        value={termo}
        onChangeText={setTermo}
        onSubmitEditing={() => void continuarPeloUsuario()}
        erro={erro}
        {...(!valido ? { dica: `Digite ao menos ${TERMO_MINIMO_CONVITE} letras do nome ou do @usuario.` } : {})}
      />
      {valido && !atual && <Carregando texto="Procurando…" />}
      {atual?.erro && <Texto cor="perigo">{atual.erro}</Texto>}
      {atual?.pessoas && atual.pessoas.length === 0 && (
        <Texto variante="pequeno" cor="conteudoSuave">
          Ninguém encontrado com “{limpo}”. Confira o nome ou peça o @usuario da pessoa.
        </Texto>
      )}
      {atual?.pessoas && atual.pessoas.length > 0 && (
        <View accessibilityLabel="Sugestões de profissionais" style={estilos.lista}>
          {atual.pessoas.map((pessoa, indice) => {
            const situacao = situacaoNaEquipe(vinculos, pessoa.identidadeId);
            return (
              <Pressable
                key={pessoa.identidadeId}
                accessibilityRole="button"
                accessibilityLabel={`${pessoa.nomeExibicao}, @${pessoa.nomeUsuario}${situacao.tipo !== "livre" ? `. ${ROTULO_SITUACAO_NA_EQUIPE[situacao.tipo]}` : ""}`}
                onPress={() => escolher(pessoa)}
                style={({ pressed }) => [estilos.item, indice > 0 && estilos.separado, pressed && estilos.pressionado]}
              >
                <AvatarIdentidade identidade={pessoa} />
                <View style={estilos.flex}>
                  <Texto variante="corpoMedio" numberOfLines={1}>
                    {pessoa.nomeExibicao}
                  </Texto>
                  <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1}>
                    @{pessoa.nomeUsuario}
                  </Texto>
                </View>
                {situacao.tipo !== "livre" && (
                  <Texto variante="pequeno" cor="marca">
                    {ROTULO_SITUACAO_NA_EQUIPE[situacao.tipo]}
                  </Texto>
                )}
              </Pressable>
            );
          })}
        </View>
      )}
      <Botao rotulo="Continuar" aparencia="secundario" carregando={conferindo} textoCarregando="Conferindo…" disabled={limpo.replace(/^@/, "").length < 3} onPress={() => void continuarPeloUsuario()} />
    </View>
  );
}

const estilos = StyleSheet.create({
  coluna: { gap: Espaco.dois },
  flex: { flex: 1, minWidth: 0 },
  lista: { borderColor: Cores.borda, borderRadius: Raio.bloco, borderWidth: 1, overflow: "hidden" },
  item: { alignItems: "center", flexDirection: "row", gap: Espaco.tres, minHeight: ALTURA_TOQUE + 12, paddingHorizontal: Espaco.tres, paddingVertical: Espaco.dois },
  separado: { borderTopColor: Cores.borda, borderTopWidth: StyleSheet.hairlineWidth },
  pressionado: { backgroundColor: Cores.superficieSuave },
});
