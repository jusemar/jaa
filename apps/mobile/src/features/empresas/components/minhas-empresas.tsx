import { AVISO_LIMITE_DE_EMPRESAS, podeCriarEmpresa, type Empresa } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";
import { Aviso, Carregando, Cartao, EstadoVazio } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco } from "@/constants/theme";
import { useContextoConta } from "@/features/conta/components/provedor-contexto-conta";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";
import { listarMinhasEmpresas, obterEmpresa } from "../lib/api-empresas";
import { ROTULO_PAPEL, ROTULO_STATUS_EMPRESA } from "../lib/minhas-empresas";
import { FluxoCriarEmpresa } from "./fluxo-criar-empresa";

/*
 * "MINHAS EMPRESAS" — criar e abrir as empresas desta CONTA, como na Web. A administração de cada
 * empresa acontece quando a pessoa passa a AGIR COMO ela (seletor do topo; aqui há o atalho). Nada de
 * autorização no app: a lista, o papel e o que se pode abrir vêm do servidor.
 */
export function MinhasEmpresas() {
  const { recarregar: recarregarContexto } = useContextoConta();
  const { operaveis, selecionar } = useIdentidadeAtiva();
  const [empresas, setEmpresas] = useState<Empresa[] | null>(null);
  const [aberta, setAberta] = useState<Empresa | null>(null);
  const [criando, setCriando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Só depois de a lista chegar: antes disso não se sabe se a conta já criou a dela.
  const podeCriar = empresas !== null && podeCriarEmpresa(empresas);
  // Já criou a dela: o botão continua à vista, DESATIVADO, com o motivo ao lado (a API recusaria).
  const limiteAtingido = empresas !== null && !podeCriar;

  async function carregar() {
    const resultado = await listarMinhasEmpresas();
    if (resultado.ok) setEmpresas(resultado.dados.empresas);
    else setErro(resultado.mensagem);
  }

  useEffect(() => {
    let ativo = true;
    void listarMinhasEmpresas().then((resultado) => {
      if (!ativo) return;
      if (resultado.ok) setEmpresas(resultado.dados.empresas);
      else setErro(resultado.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, []);

  async function abrir(empresa: Empresa) {
    if (aberta?.id === empresa.id) {
      setAberta(null);
      return;
    }
    // Sempre relê do servidor: a lista local não é autorização.
    const resultado = await obterEmpresa(empresa.id);
    if (!resultado.ok) {
      setErro(resultado.mensagem);
      setAberta(null);
      return;
    }
    setErro(null);
    setAberta(resultado.dados);
  }

  // Empresa NOVA começa em branco (o fluxo é montado de novo): nada do que foi digitado antes volta.
  function abrirFormulario() {
    if (!podeCriar) return;
    setErro(null);
    setCriando(true);
  }

  async function aoCriada(empresa: Empresa) {
    setCriando(false);
    setAberta(empresa);
    await carregar();
    // A empresa nova passa a aparecer no seletor "Agindo como".
    await recarregarContexto();
  }

  return (
    <View style={estilos.bloco}>
      {!(podeCriar && criando) && <Botao rotulo="Criar empresa" aparencia="secundario" disabled={!podeCriar} onPress={abrirFormulario} />}
      {limiteAtingido && (
        <Texto variante="pequeno" cor="conteudoSuave" accessibilityLiveRegion="polite">
          {AVISO_LIMITE_DE_EMPRESAS}
        </Texto>
      )}

      {podeCriar && criando && <FluxoCriarEmpresa aoCriada={(empresa) => void aoCriada(empresa)} aoCancelar={() => setCriando(false)} />}

      {empresas === null && !erro && <Carregando />}
      {empresas?.length === 0 && !criando && <EstadoVazio titulo="Nenhuma empresa" descricao="Crie uma empresa para vender pelo Jaaa." />}


      {empresas && empresas.length > 0 && (
        <Cartao>
          {empresas.map((empresa, indice) => {
            const detalhe = aberta?.id === empresa.id ? aberta : null;
            const operavel = operaveis.some((identidade) => identidade.identidadeId === empresa.identidadeId);
            return (
              <View key={empresa.id} style={indice > 0 && estilos.separada}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: detalhe !== null }} accessibilityLabel={`${empresa.nome}, @${empresa.nomeUsuario}`} onPress={() => void abrir(empresa)} style={({ pressed }) => [estilos.item, pressed && estilos.apagado]}>
                  <Icone nome="loja" tamanho={22} cor="conteudo" />
                  <View style={estilos.flex}>
                    <Texto variante="corpoMedio" numberOfLines={1}>
                      {empresa.nome}
                    </Texto>
                    <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1}>
                      @{empresa.nomeUsuario}
                    </Texto>
                  </View>
                  <Icone nome="expandir" tamanho={18} />
                </Pressable>
                {detalhe && (
                  <View accessibilityLabel="Empresa aberta" style={estilos.detalhe}>
                    <Linha rotulo="Tipo" valor={detalhe.tipo ? (detalhe.tipoDescricao ?? detalhe.tipo.nome) : "Não escolhido"} />
                    <Linha rotulo="Seu papel" valor={ROTULO_PAPEL[detalhe.papel] ?? detalhe.papel} />
                    <Linha rotulo="Status" valor={ROTULO_STATUS_EMPRESA[detalhe.status] ?? detalhe.status} />
                    <Linha rotulo="Loja (futura)" valor={`/loja/${detalhe.slug}`} />
                    {/* Só oferece o que o servidor disse que esta conta pode operar. */}
                    {operavel && <Botao rotulo="Agir como esta empresa" aparencia="realce" onPress={() => void selecionar(detalhe.identidadeId)} />}
                    <Texto variante="pequeno" cor="conteudoSuave">
                      Agindo como a empresa você conversa com os clientes, conduz os pedidos, administra os produtos e a logística e edita o perfil e os horários dela.
                    </Texto>
                  </View>
                )}
              </View>
            );
          })}
        </Cartao>
      )}

      {erro && <Aviso tom="erro">{erro}</Aviso>}
    </View>
  );
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <View style={estilos.linha}>
      <Texto variante="pequeno" cor="conteudoSuave" style={estilos.rotulo}>
        {rotulo}
      </Texto>
      <Texto style={estilos.flex}>{valor}</Texto>
    </View>
  );
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  apagado: { opacity: 0.6 },
  bloco: { gap: Espaco.tres },
  separada: { borderTopColor: Cores.borda, borderTopWidth: StyleSheet.hairlineWidth },
  item: { alignItems: "center", flexDirection: "row", gap: Espaco.tres, minHeight: ALTURA_TOQUE + 12, paddingHorizontal: Espaco.quatro },
  detalhe: { backgroundColor: Cores.superficieSuave, gap: Espaco.dois, padding: Espaco.quatro },
  linha: { flexDirection: "row", gap: Espaco.tres },
  rotulo: { width: 96 },
});
