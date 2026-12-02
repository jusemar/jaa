import { NOME_SEGMENTO, ROTULO_CAPACIDADE, type CatalogoTiposEmpresa, type Empresa, type ModalidadePedido, type SegmentoEmpresa, type TipoEmpresa } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Aviso, Carregando, Cartao } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { useDisponibilidadeNomeUsuario } from "../hooks/use-disponibilidade-nome-usuario";
import { criarEmpresa, listarTiposEmpresa } from "../lib/api-empresas";
import { ORIGEM_DO_SITE } from "@/features/perfil/lib/origem-do-site";
import {
  alternarModalidade,
  capacidadesDaEscolha,
  entradaDeCriacao,
  erroDaDescricao,
  itensDoQueVaiUsar,
  MODALIDADES_INICIAIS,
  perguntaHibrida,
  perguntaModalidades,
  type PassoCriacao,
} from "../lib/criacao-empresa";
import { formularioEmpresaPronto } from "../lib/minhas-empresas";

/*
 * CRIAR EMPRESA no app — o mesmo fluxo da Web (segmento → tipo com "O que você vai usar" e a pergunta
 * híbrida → nome, @usuario e endereço), com as mesmas regras (`lib/criacao-empresa.ts`, cópia da Web).
 * O servidor decide de novo tipo e capacidades ao gravar.
 */

const DICA_SEGMENTO: Record<SegmentoEmpresa, string> = {
  alimentacao: "Restaurante, marmitaria, lanches, doces, bebidas…",
  comercio: "Roupas, pet shop, agropecuária, mercado, eletrônicos…",
  servicos: "Salão, barbearia, estética, manicure, oficina…",
};

// Placeholders são modelos fictícios; o preenchimento automático do aparelho não traz nada para cá.
const SEM_PREENCHIMENTO_AUTOMATICO = { autoComplete: "off", importantForAutofill: "no" } as const;

export function FluxoCriarEmpresa({ aoCriada, aoCancelar }: { aoCriada: (empresa: Empresa) => void; aoCancelar: () => void }) {
  const [catalogo, setCatalogo] = useState<CatalogoTiposEmpresa | null>(null);
  const [passo, setPasso] = useState<PassoCriacao>("segmento");
  const [segmento, setSegmento] = useState<SegmentoEmpresa | null>(null);
  const [tipo, setTipo] = useState<TipoEmpresa | null>(null);
  const [descricao, setDescricao] = useState("");
  const [hibrido, setHibrido] = useState(false);
  const [modalidades, setModalidades] = useState<readonly ModalidadePedido[]>(MODALIDADES_INICIAIS);
  const [nome, setNome] = useState("");
  const [nomeUsuario, setNomeUsuario] = useState("");
  // O @usuario é o endereço público (Link do Jaa); a disponibilidade aparece enquanto se digita.
  const disponibilidade = useDisponibilidadeNomeUsuario(nomeUsuario);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    let ativo = true;
    void listarTiposEmpresa().then((resultado) => {
      if (!ativo) return;
      if (resultado.ok) setCatalogo(resultado.dados);
      else setErro(resultado.status === 0 ? "Sem conexão. Tente de novo." : resultado.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, []);

  const tipos = catalogo?.segmentos.find((item) => item.segmento === segmento)?.tipos ?? [];
  const hibrida = tipo ? perguntaHibrida(tipo) : null;
  const erroDescricao = tipo && descricao.trim() !== "" ? erroDaDescricao(tipo, descricao) : null;
  const tipoPronto = tipo !== null && erroDaDescricao(tipo, descricao) === null;
  const dadosProntos = formularioEmpresaPronto({ nome, nomeUsuario }) && disponibilidade.situacao !== "em-uso" && disponibilidade.situacao !== "invalido";
  const dicaUsuario =
    disponibilidade.situacao === "vazio"
      ? "Letras sem acento, números ou _, começando com uma letra."
      : disponibilidade.situacao === "verificando"
        ? "Conferindo…"
        : disponibilidade.situacao === "disponivel"
          ? `@${disponibilidade.nomeUsuario} está disponível.`
          : disponibilidade.situacao === "desconhecido"
            ? "Não foi possível conferir agora; conferimos ao criar."
            : undefined;
  const erroUsuario = disponibilidade.situacao === "em-uso" || disponibilidade.situacao === "invalido" ? disponibilidade.mensagem : null;
  const enderecoDoLink = `${(ORIGEM_DO_SITE ?? "https://jaaa.com.br").replace(/^https?:\/\//, "")}/@${disponibilidade.situacao === "vazio" ? "seu_usuario" : disponibilidade.nomeUsuario}`;

  async function criar() {
    if (!tipo || enviando || !dadosProntos) return;
    setErro(null);
    setEnviando(true);
    try {
      const resultado = await criarEmpresa(entradaDeCriacao({ nome, nomeUsuario }, { tipo, descricao, hibrido, modalidades }));
      if (resultado.ok) aoCriada(resultado.dados);
      else setErro(resultado.status === 0 ? "Sem conexão. Tente de novo." : resultado.mensagem);
    } finally {
      setEnviando(false);
    }
  }

  if (!catalogo) return erro ? <Aviso tom="erro">{erro}</Aviso> : <Carregando texto="Carregando tipos de empresa…" />;

  return (
    <Cartao style={estilos.cartao}>
      {passo === "segmento" && (
        <View style={estilos.bloco}>
          <Texto variante="subtitulo" accessibilityRole="header">
            Qual é o seu negócio?
          </Texto>
          {catalogo.segmentos.map((item) => (
            <Pressable
              key={item.segmento}
              accessibilityRole="button"
              accessibilityLabel={`${item.nome}. ${DICA_SEGMENTO[item.segmento]}`}
              onPress={() => {
                setSegmento(item.segmento);
                setTipo(null);
                setPasso("tipo");
              }}
              style={({ pressed }) => [estilos.opcao, pressed && estilos.pressionada]}>
              <View style={estilos.flex}>
                <Texto variante="corpoForte">{item.nome}</Texto>
                <Texto variante="pequeno" cor="conteudoSuave">
                  {DICA_SEGMENTO[item.segmento]}
                </Texto>
              </View>
              <Icone nome="seta" tamanho={18} />
            </Pressable>
          ))}
          <Botao rotulo="Cancelar" aparencia="discreto" onPress={aoCancelar} />
        </View>
      )}

      {passo === "tipo" && segmento && (
        <View style={estilos.bloco}>
          <Botao rotulo={`← ${NOME_SEGMENTO[segmento]}`} aparencia="discreto" compacto onPress={() => setPasso("segmento")} />
          <Texto variante="subtitulo" accessibilityRole="header">
            Escolha o tipo
          </Texto>
          <View accessibilityRole="radiogroup" style={estilos.grade}>
            {tipos.map((item) => {
              const escolhido = tipo?.id === item.id;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: escolhido }}
                  onPress={() => {
                    setTipo(item);
                    setHibrido(false);
                    setModalidades(MODALIDADES_INICIAIS);
                    setDescricao("");
                  }}
                  style={({ pressed }) => [estilos.tipo, escolhido && estilos.tipoEscolhido, pressed && estilos.pressionada]}>
                  <Texto variante={escolhido ? "corpoForte" : "corpo"} cor={escolhido ? "marca" : "conteudo"}>
                    {item.nome}
                  </Texto>
                </Pressable>
              );
            })}
          </View>

          {tipo && (
            <View style={estilos.bloco}>
              {tipo.exigeDescricao && (
                <CampoTexto rotulo="Qual é a sua atividade?" value={descricao} maxLength={60} placeholder="Ex.: Loja de bicicletas" dica={erroDescricao ?? "Em poucas palavras."} {...SEM_PREENCHIMENTO_AUTOMATICO} onChangeText={setDescricao} />
              )}
              <View accessibilityLabel="O que você vai usar" style={estilos.usar}>
                <Texto variante="corpoForte">O que você vai usar</Texto>
                {itensDoQueVaiUsar(capacidadesDaEscolha(tipo, hibrido, modalidades), tipo.segmento).map((item) => (
                  <View key={item.capacidade} style={estilos.item}>
                    <Icone nome="check" tamanho={18} cor="marca" />
                    <Texto style={estilos.flex}>
                      {item.rotulo}
                      {item.emBreve ? " (em breve)" : ""}
                    </Texto>
                  </View>
                ))}
                {perguntaModalidades(tipo, hibrido) && (
                  <View accessibilityLabel="Como o cliente recebe o pedido?" style={[estilos.hibrida, estilos.modalidades]}>
                    <Texto variante="corpoMedio">Como o cliente recebe o pedido?</Texto>
                    {(["entrega", "retirada"] as const).map((modalidade) => (
                      <View key={modalidade} style={estilos.item}>
                        <Texto style={estilos.flex}>{ROTULO_CAPACIDADE[modalidade]}</Texto>
                        {/* A última ligada não desliga: pedido precisa de ao menos uma forma de chegar ao cliente. */}
                        <Switch
                          value={modalidades.includes(modalidade)}
                          onValueChange={() => setModalidades((atuais) => alternarModalidade(atuais, modalidade))}
                          trackColor={{ true: Cores.marca, false: Cores.borda }}
                          thumbColor={Cores.superficie}
                          accessibilityLabel={ROTULO_CAPACIDADE[modalidade]}
                        />
                      </View>
                    ))}
                  </View>
                )}
                {hibrida && (
                  <View style={[estilos.item, estilos.hibrida]}>
                    <Texto style={estilos.flex}>{hibrida.pergunta}</Texto>
                    <Switch value={hibrido} onValueChange={setHibrido} trackColor={{ true: Cores.marca, false: Cores.borda }} thumbColor={Cores.superficie} accessibilityLabel={hibrida.pergunta} />
                  </View>
                )}
                <Texto variante="pequeno" cor="conteudoSuave">
                  Depois você pode ligar ou desligar recursos em Perfil → Recursos.
                </Texto>
              </View>
              <Botao rotulo="Continuar" disabled={!tipoPronto} onPress={() => setPasso("dados")} />
            </View>
          )}
        </View>
      )}

      {passo === "dados" && tipo && (
        <View style={estilos.bloco}>
          <View style={[estilos.item, estilos.resumo]}>
            <Texto style={estilos.flex} numberOfLines={2}>
              Tipo: {tipo.exigeDescricao ? descricao.trim() : tipo.nome}
            </Texto>
            <Botao rotulo="Alterar" aparencia="discreto" compacto onPress={() => setPasso("tipo")} />
          </View>
          <CampoTexto rotulo="Nome da empresa" value={nome} maxLength={50} placeholder="Nome do seu negócio" {...SEM_PREENCHIMENTO_AUTOMATICO} onChangeText={setNome} dica="Como os clientes veem a empresa nas conversas e na busca." />
          <CampoTexto
            rotulo="@usuario da empresa"
            value={nomeUsuario}
            maxLength={31}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Usuário da empresa"
            {...SEM_PREENCHIMENTO_AUTOMATICO}
            onChangeText={setNomeUsuario}
            {...(dicaUsuario ? { dica: dicaUsuario } : {})}
            erro={erroUsuario}
          />
          {/* O endereço DIGITAL da empresa (Link do Jaa), não o físico. A rota /loja não existe: não há campo para ela. */}
          <View style={estilos.usar}>
            <Texto variante="pequenoForte">Link da empresa no Jaaa</Texto>
            <Texto cor="marca">{enderecoDoLink}</Texto>
            <Texto variante="pequeno" cor="conteudoSuave">
              É o endereço digital da empresa, não o endereço físico. Quem abrir o link conversa com a empresa. Você poderá compartilhá-lo depois de criar.
            </Texto>
          </View>
          <View style={estilos.acoes}>
            <Botao rotulo="Criar empresa" carregando={enviando} textoCarregando="Criando…" disabled={enviando || !dadosProntos} onPress={() => void criar()} />
            <Botao rotulo="Cancelar" aparencia="discreto" disabled={enviando} onPress={aoCancelar} />
          </View>
        </View>
      )}

      {erro && <Aviso tom="erro">{erro}</Aviso>}
    </Cartao>
  );
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  cartao: { gap: Espaco.tres, padding: Espaco.quatro },
  bloco: { gap: Espaco.tres },
  acoes: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  pressionada: { opacity: 0.6 },
  opcao: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.bloco, borderWidth: 1, flexDirection: "row", gap: Espaco.tres, minHeight: ALTURA_TOQUE + 12, padding: Espaco.tres },
  grade: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  tipo: { borderColor: Cores.borda, borderRadius: Raio.bloco, borderWidth: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres, paddingVertical: Espaco.dois },
  tipoEscolhido: { backgroundColor: Cores.marcaSuave, borderColor: Cores.marca },
  usar: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.bloco, gap: Espaco.dois, padding: Espaco.tres },
  item: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  hibrida: { borderTopColor: Cores.borda, borderTopWidth: StyleSheet.hairlineWidth, minHeight: ALTURA_TOQUE, paddingTop: Espaco.dois },
  modalidades: { gap: Espaco.um },
  resumo: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.bloco, paddingHorizontal: Espaco.tres },
});
