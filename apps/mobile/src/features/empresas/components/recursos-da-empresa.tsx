import {
  NOME_SEGMENTO,
  descricaoCapacidade,
  organizarRecursos,
  rotuloCapacidade,
  type CapacidadeEmpresa,
  type CatalogoTiposEmpresa,
  type Empresa,
  type SegmentoEmpresa,
} from "@jaa/contratos";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Aviso, Carregando, Cartao, Secao } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { useContextoConta } from "@/features/conta/components/provedor-contexto-conta";
import { alterarCapacidadeEmpresa, definirTipoEmpresa, listarTiposEmpresa, obterEmpresa } from "../lib/api-empresas";
import { erroDaDescricao } from "../lib/criacao-empresa";

/*
 * RECURSOS DA EMPRESA (Perfil da empresa → Recursos) — a mesma tela da Web: o tipo principal e o que
 * a empresa usa. Ligar traz o que o recurso exige; desligar é recusado pelo servidor se outro recurso
 * depende dele ou se está em uso (a mensagem dele aparece aqui). Trocar o tipo nunca desliga nada.
 * Cada mudança relê o contexto da conta, para a barra de abas acompanhar.
 */
/*
 * (Como na Web) Conforme o TIPO: primeiro o que o segmento usa e o que já está ligado; o resto em "Outros
 * recursos", recolhido mas disponível. Textos do segmento, e "Onde configurar" para Serviços e Equipe.
 */
export function RecursosDaEmpresa({ empresaId }: { empresaId: string }) {
  const { recarregar } = useContextoConta();
  const router = useRouter();
  const [mostrarOutros, setMostrarOutros] = useState(false);
  const [empresa, setEmpresa] = useState<Empresa | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [recado, setRecado] = useState<string | null>(null);
  const [pendente, setPendente] = useState<CapacidadeEmpresa | "tipo" | null>(null);
  const [trocandoTipo, setTrocandoTipo] = useState(false);

  useEffect(() => {
    let ativo = true;
    void obterEmpresa(empresaId).then((resultado) => {
      if (!ativo) return;
      if (resultado.ok) setEmpresa(resultado.dados);
      else setErro(resultado.status === 0 ? "Sem conexão. Tente de novo." : resultado.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [empresaId]);

  async function concluir(resultado: Awaited<ReturnType<typeof obterEmpresa>>, sucesso: string) {
    setPendente(null);
    if (!resultado.ok) {
      setRecado(null);
      setErro(resultado.status === 0 ? "Sem conexão. Tente de novo." : resultado.mensagem);
      return false;
    }
    setErro(null);
    setEmpresa(resultado.dados);
    setRecado(sucesso);
    await recarregar();
    return true;
  }

  if (!empresa) return erro ? <Aviso tom="erro">{erro}</Aviso> : <Carregando />;

  const segmento = empresa.tipo?.segmento ?? null;
  const { principais, outros } = organizarRecursos(empresa.capacidades, segmento);
  const linha = (capacidade: CapacidadeEmpresa, indice: number) => {
    const ligado = empresa.capacidades.includes(capacidade);
    const rotulo = rotuloCapacidade(capacidade, segmento);
    return (
      <View key={capacidade} style={[estilos.blocoRecurso, indice > 0 && estilos.separado]}>
        <View style={estilos.recurso}>
          <View style={estilos.flex}>
            <Texto variante="corpoMedio">{rotulo}</Texto>
            <Texto variante="pequeno" cor="conteudoSuave">
              {descricaoCapacidade(capacidade, segmento)}
            </Texto>
          </View>
          <Switch
            value={ligado}
            disabled={pendente !== null}
            onValueChange={(ativa) => {
              setPendente(capacidade);
              void alterarCapacidadeEmpresa(empresaId, capacidade, ativa).then((resultado) => concluir(resultado, `${rotulo}: ${ativa ? "ligado" : "desligado"}.`));
            }}
            trackColor={{ true: Cores.marca, false: Cores.borda }}
            thumbColor={Cores.superficie}
            accessibilityLabel={rotulo}
          />
        </View>
        {ligado && capacidade === "agenda" && (
          <View style={estilos.onde}>
            <Texto variante="pequenoForte">Onde configurar</Texto>
            <Texto variante="pequeno" cor="conteudoSuave">Ativar a agenda, regras e bloqueios: aba Agenda.</Texto>
            <Texto variante="pequeno" cor="conteudoSuave">Cadastrar, editar, desativar ou remover serviços (preço e duração): Agenda → Serviços.</Texto>
            <Texto variante="pequeno" cor="conteudoSuave">Usar os serviços com profissionais: Equipe → Profissionais (cada vínculo pode ter preço próprio).</Texto>
            <Botao rotulo="Abrir Agenda" aparencia="secundario" compacto onPress={() => router.navigate("/agenda")} />
          </View>
        )}
        {ligado && capacidade === "equipe" && (
          <View style={estilos.onde}>
            <Texto variante="pequenoForte">Onde configurar</Texto>
            <Texto variante="pequeno" cor="conteudoSuave">Convidar profissionais e negociar condições: Equipe → Profissionais.</Texto>
            <Texto variante="pequeno" cor="conteudoSuave">Agenda de todos, fila e comissões: Equipe → Agenda da equipe, Fila e Financeiro.</Texto>
            <Botao rotulo="Abrir Equipe" aparencia="secundario" compacto onPress={() => router.navigate("/equipe")} />
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={estilos.bloco}>
      <Secao titulo="Tipo da empresa" descricao="O tipo sugere os recursos. Trocar o tipo nunca desliga um recurso que você já usa.">
        <Cartao style={estilos.cartao}>
          {trocandoTipo ? (
            <TrocarTipo
              empresa={empresa}
              salvando={pendente === "tipo"}
              aoCancelar={() => setTrocandoTipo(false)}
              aoSalvar={async (tipoEmpresaId, tipoDescricao) => {
                setPendente("tipo");
                const ok = await concluir(await definirTipoEmpresa(empresaId, { tipoEmpresaId, ...(tipoDescricao ? { tipoDescricao } : {}) }), "Tipo salvo.");
                if (ok) setTrocandoTipo(false);
              }}
            />
          ) : (
            <View style={estilos.linha}>
              <Texto style={estilos.flex} cor={empresa.tipo ? "conteudo" : "conteudoSuave"}>
                {empresa.tipo ? `${empresa.tipoDescricao ?? empresa.tipo.nome} · ${NOME_SEGMENTO[empresa.tipo.segmento]}` : "Você ainda não escolheu o tipo da sua empresa."}
              </Texto>
              <Botao rotulo={empresa.tipo ? "Trocar" : "Escolher"} aparencia="secundario" compacto onPress={() => setTrocandoTipo(true)} />
            </View>
          )}
        </Cartao>
      </Secao>

      <Secao titulo="Recursos" descricao={segmento ? `Os recursos mais usados em ${NOME_SEGMENTO[segmento]} aparecem primeiro. Desligar não apaga nada: só fecha a área.` : "O que aparece nas abas da empresa. Desligar não apaga nada: só fecha a área."}>
        <Cartao>{principais.map(linha)}</Cartao>
        {outros.length > 0 && (
          <>
            <Botao rotulo={mostrarOutros ? "Esconder outros recursos" : `Outros recursos (${outros.length})`} aparencia="discreto" onPress={() => setMostrarOutros((atual) => !atual)} />
            {mostrarOutros && <Cartao>{outros.map(linha)}</Cartao>}
          </>
        )}
      </Secao>

      {recado && (
        <Texto cor="marca" accessibilityLiveRegion="polite">
          {recado}
        </Texto>
      )}
      {erro && <Aviso tom="erro">{erro}</Aviso>}
    </View>
  );
}

function TrocarTipo({
  empresa,
  salvando,
  aoCancelar,
  aoSalvar,
}: {
  empresa: Empresa;
  salvando: boolean;
  aoCancelar: () => void;
  aoSalvar: (tipoEmpresaId: string, tipoDescricao: string | null) => Promise<void>;
}) {
  const [catalogo, setCatalogo] = useState<CatalogoTiposEmpresa | null>(null);
  const [segmento, setSegmento] = useState<SegmentoEmpresa>(empresa.tipo?.segmento ?? "alimentacao");
  const [tipoId, setTipoId] = useState(empresa.tipo?.id ?? "");
  const [descricao, setDescricao] = useState(empresa.tipoDescricao ?? "");

  useEffect(() => {
    let ativo = true;
    void listarTiposEmpresa().then((resultado) => ativo && resultado.ok && setCatalogo(resultado.dados));
    return () => {
      ativo = false;
    };
  }, []);

  if (!catalogo) return <Carregando />;
  const tipos = catalogo.segmentos.find((item) => item.segmento === segmento)?.tipos ?? [];
  const tipo = tipos.find((item) => item.id === tipoId) ?? null;
  const erroDescricao = tipo && descricao.trim() !== "" ? erroDaDescricao(tipo, descricao) : null;
  const pronto = tipo !== null && erroDaDescricao(tipo, descricao) === null;

  return (
    <View style={estilos.bloco}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Segmento" style={estilos.grade}>
        {catalogo.segmentos.map((item) => (
          <Chip
            key={item.segmento}
            rotulo={item.nome}
            escolhido={segmento === item.segmento}
            aoEscolher={() => {
              setSegmento(item.segmento);
              setTipoId("");
            }}
          />
        ))}
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel="Tipo" style={estilos.grade}>
        {tipos.map((item) => (
          <Chip key={item.id} rotulo={item.nome} escolhido={tipoId === item.id} aoEscolher={() => setTipoId(item.id)} />
        ))}
      </View>
      {tipo?.exigeDescricao && <CampoTexto rotulo="Qual é a sua atividade?" value={descricao} maxLength={60} dica={erroDescricao ?? "Em poucas palavras."} onChangeText={setDescricao} />}
      {tipo && (
        <Texto variante="pequeno" cor="conteudoSuave">
          Recursos do tipo que você ainda não usa serão ligados. Nenhum recurso será desligado.
        </Texto>
      )}
      <View style={estilos.acoes}>
        <Botao rotulo="Salvar tipo" carregando={salvando} textoCarregando="Salvando…" disabled={!pronto || salvando} onPress={() => tipo && void aoSalvar(tipo.id, tipo.exigeDescricao ? descricao : null)} />
        <Botao rotulo="Cancelar" aparencia="discreto" disabled={salvando} onPress={aoCancelar} />
      </View>
    </View>
  );
}

function Chip({ rotulo, escolhido, aoEscolher }: { rotulo: string; escolhido: boolean; aoEscolher: () => void }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: escolhido }} onPress={aoEscolher} style={({ pressed }) => [estilos.chip, escolhido && estilos.chipEscolhido, pressed && estilos.pressionado]}>
      <Texto variante={escolhido ? "corpoForte" : "corpo"} cor={escolhido ? "marca" : "conteudo"}>
        {rotulo}
      </Texto>
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  bloco: { gap: Espaco.tres },
  cartao: { gap: Espaco.tres, padding: Espaco.quatro },
  linha: { alignItems: "center", flexDirection: "row", gap: Espaco.tres },
  blocoRecurso: { gap: Espaco.dois, paddingBottom: Espaco.dois },
  onde: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.bloco, gap: Espaco.um, marginHorizontal: Espaco.quatro, padding: Espaco.tres },
  recurso: { alignItems: "center", flexDirection: "row", gap: Espaco.tres, minHeight: ALTURA_TOQUE + 12, paddingHorizontal: Espaco.quatro, paddingVertical: Espaco.dois },
  separado: { borderTopColor: Cores.borda, borderTopWidth: StyleSheet.hairlineWidth },
  grade: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  chip: { borderColor: Cores.borda, borderRadius: Raio.bloco, borderWidth: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres },
  chipEscolhido: { backgroundColor: Cores.marcaSuave, borderColor: Cores.marca },
  pressionado: { opacity: 0.6 },
  acoes: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
});
