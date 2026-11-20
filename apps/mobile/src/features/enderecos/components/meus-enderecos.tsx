import { formatarCep, formatarEnderecoResumido, rotuloEndereco, type Coordenadas, type EnderecoCliente } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Botao } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";
import { Aviso, Carregando, Cartao, EstadoVazio, Secao, Selo } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco } from "@/constants/theme";
import {
  arquivarEndereco,
  atualizarEndereco,
  confirmarLocalizacao,
  criarEndereco,
  definirEnderecoPrincipal,
  listarEnderecos,
  obterSugestaoLocalizacao,
} from "../lib/api-enderecos";
import type { DadosDoEndereco } from "../lib/formulario-endereco";
import { TEXTO_EXCLUIR_ENDERECO, TEXTO_SITUACAO_PONTO, ordenarParaExibir, precisaConfirmarNoMapa, situacaoDoPonto } from "../lib/meus-enderecos";
import { ConfirmarPontoDoEndereco } from "./confirmar-ponto-do-endereco";
import { FormularioEndereco } from "./formulario-endereco";

/*
 * PERFIL PESSOAL → MEUS ENDEREÇOS (paridade com a Web): a mesma agenda `/enderecos` do carrinho e da
 * busca, gerenciada fora do pedido. Só para a identidade PESSOAL — bases de empresa e de profissional
 * ficam nas telas delas. O ponto só muda por confirmação no mapa; o texto nunca é corrigido pelo mapa.
 */

/** Entrada no Perfil: abre a tela própria (tela cheia; o Voltar do Android fecha). */
export function EntradaMeusEnderecos() {
  const [aberta, setAberta] = useState(false);
  return (
    <Secao titulo="Meus endereços" descricao="Casa, trabalho e outros lugares onde você recebe pedidos.">
      <Botao rotulo="Gerenciar meus endereços" aparencia="secundario" compacto onPress={() => setAberta(true)} />
      {aberta && <TelaMeusEnderecos aoFechar={() => setAberta(false)} />}
    </Secao>
  );
}

type Etapa = { modo: "lista" } | { modo: "novo" } | { modo: "editar"; endereco: EnderecoCliente } | { modo: "mapa"; endereco: EnderecoCliente; sugestao: Coordenadas | null; pontoSalvo?: boolean };

function TelaMeusEnderecos({ aoFechar }: { aoFechar: () => void }) {
  const margens = useSafeAreaInsets();
  const [enderecos, setEnderecos] = useState<EnderecoCliente[] | null>(null);
  const [etapa, setEtapa] = useState<Etapa>({ modo: "lista" });
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [ocupadoCom, setOcupadoCom] = useState<string | null>(null);

  const recarregar = useCallback(async () => {
    const resultado = await listarEnderecos();
    if (resultado.ok) {
      setEnderecos(resultado.dados.enderecos);
      setErro(null);
    } else {
      setErro(resultado.mensagem);
      setEnderecos((atuais) => atuais ?? []);
    }
  }, []);

  useEffect(() => {
    let ativo = true;
    void listarEnderecos().then((resultado) => {
      if (!ativo) return;
      if (resultado.ok) setEnderecos(resultado.dados.enderecos);
      else {
        setErro(resultado.mensagem);
        setEnderecos([]);
      }
    });
    return () => {
      ativo = false;
    };
  }, []);

  // Voltar: das etapas internas para a lista; da lista, fecha a tela.
  const voltar = () => {
    if (etapa.modo === "lista") aoFechar();
    else {
      setErro(null);
      setEtapa({ modo: "lista" });
    }
  };

  async function abrirMapa(endereco: EnderecoCliente) {
    setErro(null);
    if (endereco.latitude !== null && endereco.longitude !== null) {
      setEtapa({ modo: "mapa", endereco, sugestao: { latitude: endereco.latitude, longitude: endereco.longitude }, pontoSalvo: true });
      return;
    }
    const palpite = await obterSugestaoLocalizacao(endereco.id);
    setEtapa({ modo: "mapa", endereco, sugestao: palpite.ok ? palpite.dados.coordenadas : null });
  }

  async function salvarTexto(dados: DadosDoEndereco) {
    setErro(null);
    setEnviando(true);
    try {
      const resultado = etapa.modo === "editar" ? await atualizarEndereco(etapa.endereco.id, dados) : await criarEndereco(dados);
      if (!resultado.ok) {
        setErro(resultado.mensagem);
        return;
      }
      await recarregar();
      if (precisaConfirmarNoMapa(resultado.dados)) await abrirMapa(resultado.dados);
      else setEtapa({ modo: "lista" });
    } finally {
      setEnviando(false);
    }
  }

  async function confirmarPonto(coordenadas: Coordenadas) {
    if (etapa.modo !== "mapa") return;
    setErro(null);
    setEnviando(true);
    try {
      const resultado = await confirmarLocalizacao(etapa.endereco.id, coordenadas);
      if (!resultado.ok) {
        setErro(resultado.mensagem);
        return;
      }
      await recarregar();
      setEtapa({ modo: "lista" });
    } finally {
      setEnviando(false);
    }
  }

  async function tornarPrincipal(endereco: EnderecoCliente) {
    setErro(null);
    setOcupadoCom(endereco.id);
    const resultado = await definirEnderecoPrincipal(endereco.id);
    setOcupadoCom(null);
    if (!resultado.ok) {
      setErro(resultado.mensagem);
      return;
    }
    await recarregar();
  }

  // Exclusão com confirmação nativa; a lista só muda depois do servidor confirmar.
  function pedirExclusao(endereco: EnderecoCliente) {
    Alert.alert(`Excluir "${rotuloEndereco(endereco)}"?`, TEXTO_EXCLUIR_ENDERECO, [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Excluir",
        style: "destructive",
        onPress: () => {
          setOcupadoCom(endereco.id);
          void arquivarEndereco(endereco.id).then(async (resultado) => {
            setOcupadoCom(null);
            if (!resultado.ok) {
              setErro(resultado.status === 0 ? "Sem conexão. Tente de novo." : resultado.mensagem);
              return;
            }
            await recarregar();
          });
        },
      },
    ]);
  }

  const titulo = etapa.modo === "novo" ? "Novo endereço" : etapa.modo === "editar" ? "Editar endereço" : etapa.modo === "mapa" ? "Ponto no mapa" : "Meus endereços";

  return (
    <Modal animationType="slide" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={voltar}>
      <View style={estilos.tela}>
        <View style={[estilos.topo, { paddingTop: margens.top + Espaco.dois }]}>
          <Pressable accessibilityRole="button" accessibilityLabel={etapa.modo === "lista" ? "Voltar ao perfil" : "Voltar para meus endereços"} hitSlop={8} onPress={voltar} style={({ pressed }) => [estilos.voltar, pressed && estilos.apagado]}>
            <Icone nome="voltar" tamanho={22} cor="conteudo" />
          </Pressable>
          <Texto variante="corpoForte" numberOfLines={1} style={estilos.flex}>
            {titulo}
          </Texto>
        </View>
        <KeyboardAvoidingView behavior="padding" style={estilos.flex}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[estilos.conteudo, { paddingBottom: margens.bottom + Espaco.seis }]}>
            {etapa.modo === "mapa" ? (
              <ConfirmarPontoDoEndereco endereco={etapa.endereco} sugestao={etapa.sugestao} conferirAoAbrir={etapa.pontoSalvo === true} enviando={enviando} erro={erro} aoConfirmar={(coordenadas) => void confirmarPonto(coordenadas)} aoCancelar={voltar} />
            ) : etapa.modo === "novo" || etapa.modo === "editar" ? (
              <>
                <Texto variante="pequeno" cor="conteudoSuave">
                  Mudar rua, número, bairro, CEP ou complemento pede para confirmar o ponto no mapa de novo.
                </Texto>
                <FormularioEndereco {...(etapa.modo === "editar" ? { endereco: etapa.endereco } : {})} enviando={enviando} aoSalvar={(dados) => void salvarTexto(dados)} aoCancelar={voltar} />
                {erro && <Aviso tom="erro">{erro}</Aviso>}
              </>
            ) : (
              <>
                <Texto variante="pequeno" cor="conteudoSuave">
                  O principal é sugerido primeiro no carrinho e na busca.
                </Texto>
                <Botao rotulo="Adicionar endereço" onPress={() => setEtapa({ modo: "novo" })} />
                {erro && <Aviso tom="erro">{erro}</Aviso>}
                {enderecos === null ? (
                  <Carregando texto="Carregando seus endereços…" />
                ) : enderecos.length === 0 ? (
                  <EstadoVazio titulo="Nenhum endereço salvo" descricao="Cadastre um endereço para pedir sem preencher tudo de novo e para buscar perto dele." />
                ) : (
                  ordenarParaExibir(enderecos).map((endereco) => {
                    const situacao = situacaoDoPonto(endereco);
                    const ocupado = ocupadoCom === endereco.id;
                    return (
                      <Cartao key={endereco.id} style={estilos.cartao}>
                        <View style={estilos.linha}>
                          <Texto variante="corpoForte" style={estilos.flex}>
                            {endereco.apelido ?? rotuloEndereco(endereco)}
                          </Texto>
                          {endereco.principal && <Selo rotulo="Principal" tom="marca" />}
                        </View>
                        <Selo rotulo={TEXTO_SITUACAO_PONTO[situacao]} tom={situacao === "confirmado" ? "neutro" : "atencao"} />
                        <Texto variante="pequeno" cor="conteudoSuave">
                          {formatarEnderecoResumido(endereco)}
                        </Texto>
                        <Texto variante="pequeno" cor="conteudoSuave">
                          {endereco.bairro}, {endereco.cidade}/{endereco.uf} · CEP {formatarCep(endereco.cep)}
                        </Texto>
                        <View style={estilos.acoes}>
                          <Botao rotulo={situacao === "pendente" ? "Confirmar no mapa" : "Ajustar no mapa"} aparencia={situacao === "pendente" ? "principal" : "secundario"} compacto disabled={ocupado} onPress={() => void abrirMapa(endereco)} />
                          <Botao rotulo="Editar" aparencia="secundario" compacto disabled={ocupado} onPress={() => setEtapa({ modo: "editar", endereco })} />
                          {!endereco.principal && <Botao rotulo="Tornar principal" aparencia="secundario" compacto carregando={ocupado} textoCarregando="Salvando…" onPress={() => void tornarPrincipal(endereco)} />}
                          <Botao rotulo="Excluir" aparencia="secundario" compacto disabled={ocupado} onPress={() => pedirExclusao(endereco)} />
                        </View>
                      </Cartao>
                    );
                  })
                )}
              </>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const estilos = StyleSheet.create({
  tela: { backgroundColor: Cores.fundo, flex: 1 },
  topo: { alignItems: "center", backgroundColor: Cores.superficie, borderBottomColor: Cores.borda, borderBottomWidth: 1, flexDirection: "row", gap: Espaco.dois, paddingBottom: Espaco.dois, paddingHorizontal: Espaco.tres },
  voltar: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  apagado: { opacity: 0.5 },
  flex: { flex: 1 },
  conteudo: { gap: Espaco.tres, paddingHorizontal: Espaco.quatro, paddingTop: Espaco.quatro },
  cartao: { gap: Espaco.dois },
  linha: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  acoes: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
});
