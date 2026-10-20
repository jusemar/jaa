import type { CatalogoServicos, ServicoCatalogo } from "@jaa/contratos";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, BackHandler, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { Icone, type NomeIcone } from "@/components/ui/icone";
import { Aviso, Carregando, Cartao, Secao, Selo } from "@/components/ui/superficies";
import { Tela } from "@/components/ui/tela";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";
import { useAreas } from "@/features/navegacao/components/provedor-areas";
import { usePerfilProfissionalDoDono } from "../hooks/use-perfil-profissional-do-dono";
import { ativarPerfilProfissional, buscarCatalogoProfissional, pausarPerfil, salvarPreferencias, tornarPerfilAtivo } from "../lib/api-perfil-profissional";
import {
  ROTULO_SITUACAO,
  SECOES_PROFISSIONAL,
  avisoPendenciasAtividade,
  descricaoArea,
  pendenciasPorSecao,
  resumoEscolhas,
  resumoHorarios,
  secaoComPendencia,
  servicosDoCatalogo,
  type PendenciasAtividade,
  type SecaoProfissional,
} from "../lib/apresentacao-perfil-profissional";
import { EtapaAreas } from "./etapa-areas";
import { EtapaAtividades } from "./etapa-atividades";
import { SecaoPalavrasChave } from "./secao-palavras-chave";
import { EtapaBase } from "./etapa-base";
import { LinhaInterruptor, type PropsEtapa } from "./pecas";

/*
 * ÁREA PROFISSIONAL no app — a mesma da Web, com a mesma API e as mesmas regras: o Perfil Profissional
 * da pessoa organizado pelo que ele responde, uma seção por vez (Visão geral, Atividades, Onde atende,
 * Como encontram você). Regras, bloqueios e lembretes da Agenda são da aba Agenda. O servidor é a
 * autoridade: a tela sempre passa a mostrar o que ele devolveu.
 */
const TOM_SITUACAO = { ativo: "marca", incompleto: "atencao", inativo: "neutro" } as const;

export function TelaPerfilProfissional({ aoVoltar, secaoInicial = "geral" }: { aoVoltar?: (() => void) | undefined; secaoInicial?: SecaoProfissional | undefined }) {
  const { perfil, erroCarga, retorno, setRetorno, pendente, aplicar } = usePerfilProfissionalDoDono();
  const { areas, abrirArea } = useAreas();
  const { ativa } = useIdentidadeAtiva();
  const pessoa = ativa?.tipo === "pessoal" ? { nomeExibicao: ativa.nomeExibicao, nomeUsuario: ativa.nomeUsuario } : null;
  const [catalogo, setCatalogo] = useState<CatalogoServicos | null>(null);
  const [erroCatalogo, setErroCatalogo] = useState<string | null>(null);
  const [secao, setSecao] = useState<SecaoProfissional>(secaoInicial);
  const [atividadesPendentes, setAtividadesPendentes] = useState<PendenciasAtividade | null>(null);
  // Sobe a cada tentativa de sair com alteração não salva: o bloco pendente se destaca e a tela rola até ele.
  const [pedidoRevelar, setPedidoRevelar] = useState(0);
  const rolagem = { lista: useRef<ScrollView>(null), conteudo: useRef<View>(null) };
  const { lista: refLista, conteudo: refConteudo } = rolagem;

  const aoMudarPendencias = useCallback((pendencias: PendenciasAtividade | null) => {
    setAtividadesPendentes(pendencias);
    if (!pendencias) setPedidoRevelar(0);
  }, []);

  // Leva a rolagem até o bloco (um respiro acima dele) e o foco do leitor de tela para a orientação.
  const revelar = useCallback(
    (alvo: View) => {
      const conteudo = refConteudo.current;
      if (!conteudo) return;
      alvo.measureLayout(conteudo, (_x, y) => refLista.current?.scrollTo({ y: Math.max(0, y - Espaco.seis), animated: true }));
      AccessibilityInfo.sendAccessibilityEvent(alvo, "focus");
    },
    [refLista, refConteudo],
  );

  useEffect(() => {
    let ativo = true;
    void buscarCatalogoProfissional().then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) setCatalogo(resposta.dados);
      else setErroCatalogo(resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, []);

  // Aberta por cima de outra tela (`aoVoltar`): o "Voltar" do Android volta para ela, não sai do app.
  useEffect(() => {
    if (!aoVoltar) return;
    const assinatura = BackHandler.addEventListener("hardwareBackPress", () => {
      aoVoltar();
      return true;
    });
    return () => assinatura.remove();
  }, [aoVoltar]);

  const cabecalho = (
    <View style={estilos.cabecalho}>
      {aoVoltar && (
        <Pressable accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={8} onPress={aoVoltar} style={({ pressed }) => [estilos.voltar, pressed && estilos.apagado]}>
          <Icone nome="voltar" tamanho={22} cor="conteudo" />
        </Pressable>
      )}
      <View style={estilos.flex}>
        <Texto variante="titulo" accessibilityRole="header">
          Profissional
        </Texto>
        <Texto variante="pequeno" cor="conteudoSuave">
          O que você faz, onde atende e como encontram você.
        </Texto>
      </View>
      {perfil && <Selo rotulo={ROTULO_SITUACAO[perfil.situacao]} tom={TOM_SITUACAO[perfil.situacao]} />}
    </View>
  );

  const mensagem = retorno && (
    <View accessibilityLiveRegion="polite">
      {retorno.tom === "erro" ? (
        <Aviso tom="erro">{retorno.texto}</Aviso>
      ) : (
        <View style={estilos.sucesso}>
          <Icone nome="check" tamanho={16} cor="marca" />
          <Texto variante="corpoMedio" cor="marca">
            {retorno.texto}
          </Texto>
        </View>
      )}
    </View>
  );

  const erro = erroCarga ?? erroCatalogo;
  if (perfil === undefined || !catalogo) {
    return (
      <Tela>
        {cabecalho}
        {erro ? <Aviso tom="erro">{erro}</Aviso> : <Carregando />}
      </Tela>
    );
  }

  if (perfil === null) {
    return (
      <Tela>
        {cabecalho}
        {mensagem}
        <Cartao style={estilos.convite}>
          <Texto variante="titulo">Ofereça seus serviços pelo Jaaa</Texto>
          <Texto cor="conteudoSuave">Até 3 atividades, com seus serviços, horários de atendimento e onde você atende. Clientes encontram você pela busca e conversam com você aqui mesmo.</Texto>
          <Botao rotulo="Ativar perfil" carregando={pendente !== null} textoCarregando="Ativando…" onPress={() => void aplicar(ativarPerfilProfissional(), { sucesso: "Perfil criado" })} />
        </Cartao>
      </Tela>
    );
  }

  function irPara(destino: SecaoProfissional) {
    if (destino === secao) return;
    // Sair de Atividades com alteração não salva perderia o que foi feito: avisa em vez de sair.
    // Diz ONDE agir: o aviso nomeia o bloco, e a tela leva até ele (nada é salvo nem descartado sozinho).
    if (secao === "atividades" && atividadesPendentes) {
      setRetorno({ tom: "erro", texto: avisoPendenciasAtividade(atividadesPendentes) });
      setPedidoRevelar((atual) => atual + 1);
      return;
    }
    setRetorno(null);
    setSecao(destino);
  }

  const props: PropsEtapa = { perfil, aplicar, pendente };
  const temAgenda = areas.includes("agenda");

  return (
    <Tela rolagem={rolagem}>
      {cabecalho}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" contentContainerStyle={estilos.secoes}>
        {SECOES_PROFISSIONAL.map((item) => {
          const atual = secao === item.id;
          const falta = secaoComPendencia(perfil, item.id);
          return (
            <Pressable
              key={item.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: atual }}
              accessibilityLabel={`${item.rotulo}${falta ? ", falta configurar" : ""}`}
              onPress={() => irPara(item.id)}
              style={({ pressed }) => [estilos.secao, atual && estilos.secaoAtual, pressed && estilos.apagado]}>
              <Texto variante="corpoMedio" cor={atual ? "marca" : "conteudoSuave"} style={atual ? estilos.rotuloAtual : undefined}>
                {item.rotulo}
              </Texto>
              {falta && <View style={estilos.ponto} />}
            </Pressable>
          );
        })}
      </ScrollView>

      {mensagem}

      {secao === "geral" && <VisaoGeral {...props} catalogo={catalogo} pessoa={pessoa} aoIrPara={irPara} />}
      {secao === "atividades" && (
        <EtapaAtividades
          {...props}
          catalogo={catalogo}
          aoMudarPendencias={aoMudarPendencias}
          revelarPendencia={pedidoRevelar}
          aoRevelar={revelar}
          {...(temAgenda ? { aoAbrirRegrasAgenda: () => abrirArea("agenda", { secao: "regras" }) } : {})}
        />
      )}
      {secao === "atendimento" && (
        <>
          <EtapaBase {...props} />
          <EtapaAreas {...props} />
          <Secao titulo="Fora das suas áreas">
            <Cartao style={estilos.cartao}>
              <LinhaInterruptor
                rotulo="Oportunidades de outras regiões"
                descricao="Empresas de fora da sua área podem te chamar."
                ligado={perfil.recebeOportunidadesOutrasRegioes}
                desabilitado={pendente !== null}
                aoMudar={(ligado) => void aplicar(salvarPreferencias(ligado), { sucesso: "Preferência salva", chave: "oportunidades" })}
              />
            </Cartao>
          </Secao>
        </>
      )}
      {secao === "encontrar" && <ComoEncontram {...props} catalogo={catalogo} aoIrPara={irPara} />}
    </Tela>
  );
}

/* ---------- Visão geral ---------- */

/*
 * VISÃO GERAL — só o Perfil Profissional (a mesma da Web): quem é e a situação, o que falta, as partes
 * públicas e a privada (base), e a prévia da busca. A Agenda é outra aba: não tem bloco aqui.
 */
function VisaoGeral({ perfil, aplicar, pendente, catalogo, pessoa, aoIrPara }: PropsEtapa & { catalogo: CatalogoServicos; pessoa: { nomeExibicao: string; nomeUsuario: string } | null; aoIrPara: (secao: SecaoProfissional) => void }) {
  const pendencias = pendenciasPorSecao(perfil);
  const areasAtivas = perfil.areas.filter((area) => area.ativa);
  const doCatalogo = catalogoPorId(catalogo);
  const especialidades = perfil.atividades.flatMap((atividade) => resumoEscolhas(atividade, doCatalogo.get(atividade.atividadeId)));
  const inicial = (pessoa?.nomeExibicao.trim()[0] ?? "?").toUpperCase();

  return (
    <>
      <Cartao style={estilos.identidade}>
        <View style={estilos.avatar}>
          <Texto variante="titulo" cor="marcaSuaveConteudo">
            {inicial}
          </Texto>
        </View>
        <View style={estilos.flex}>
          <Texto variante="subtitulo" numberOfLines={1}>
            {pessoa?.nomeExibicao ?? "Seu perfil profissional"}
          </Texto>
          {pessoa?.nomeUsuario ? (
            <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1}>
              @{pessoa.nomeUsuario}
            </Texto>
          ) : null}
        </View>
        <Selo rotulo={ROTULO_SITUACAO[perfil.situacao]} tom={TOM_SITUACAO[perfil.situacao]} />
      </Cartao>
      {perfil.ativo ? (
        <Botao rotulo="Pausar perfil" aparencia="secundario" carregando={pendente === "situacao"} textoCarregando="Pausando…" disabled={pendente !== null} onPress={() => void aplicar(pausarPerfil(), { sucesso: "Perfil pausado", chave: "situacao" })} />
      ) : (
        <Botao
          rotulo="Ativar perfil"
          carregando={pendente === "situacao"}
          textoCarregando="Ativando…"
          disabled={pendente !== null || perfil.pendencias.length > 0}
          onPress={() => void aplicar(tornarPerfilAtivo(), { sucesso: "Perfil ativo", chave: "situacao" })}
        />
      )}

      {pendencias.length > 0 && (
        <View style={estilos.faltaPouco} accessibilityLabel="O que falta">
          <View style={estilos.situacao}>
            <Icone nome="informacao" tamanho={16} cor="aviso" />
            <Texto variante="corpoForte">Falta pouco para clientes encontrarem você</Texto>
          </View>
          {pendencias.map((item) => (
            <View key={item.pendencia} style={estilos.pendencia}>
              <Texto style={estilos.flex}>{item.rotulo}</Texto>
              <Botao rotulo="Resolver" aparencia="discreto" compacto onPress={() => aoIrPara(item.secao)} />
            </View>
          ))}
        </View>
      )}
      {perfil.situacao === "inativo" && pendencias.length === 0 && <Aviso>Pausado: ninguém encontra você até reativar. Nada do que você configurou se perde.</Aviso>}

      <GrupoDestinos titulo="Onde e como encontram você">
        <LinhaDestino
          titulo="Atividades"
          icone="maleta"
          aviso={perfil.atividades.length === 0}
          resumo={perfil.atividades.length === 0 ? ["Nenhuma ainda"] : perfil.atividades.map((atividade) => `${atividade.nome} · ${atividade.periodos.length === 0 ? "sem horários" : (resumoHorarios(atividade.periodos)[0] ?? "")}`)}
          aoAbrir={() => aoIrPara("atividades")}
        />
        <LinhaDestino titulo="Área de atendimento" icone="local" aviso={areasAtivas.length === 0} resumo={[areasAtivas.length > 0 ? areasAtivas.map(descricaoArea).join(" · ") : "Nenhuma área ligada"]} aoAbrir={() => aoIrPara("atendimento")} />
        <LinhaDestino
          titulo="Como encontram você"
          icone="busca"
          aviso={false}
          resumo={[[especialidades.slice(0, 4).join(" · "), perfil.palavrasChave.length > 0 ? `palavras: ${perfil.palavrasChave.slice(0, 4).join(", ")}${perfil.palavrasChave.length > 4 ? "…" : ""}` : ""].filter(Boolean).join(" · ") || "Pelas suas atividades"]}
          aoAbrir={() => aoIrPara("encontrar")}
        />
      </GrupoDestinos>

      <GrupoDestinos titulo="Privado">
        <LinhaDestino
          titulo="Sua base"
          icone="base"
          aviso={!perfil.base?.coordenadas}
          resumo={[perfil.base ? `${perfil.base.logradouro}, ${perfil.base.numero} · ${perfil.base.coordenadas ? "confirmada no mapa" : "falta confirmar no mapa"}` : "Endereço de referência — só você vê"]}
          aoAbrir={() => aoIrPara("atendimento")}
        />
      </GrupoDestinos>

      {/* Como aparece em público: nunca endereço nem ponto exato — no máximo cidade e UF. */}
      <View style={estilos.previa} accessibilityLabel="Prévia na busca">
        <Texto variante="pequenoMedio">Prévia: como você aparece na busca do Jaaa</Texto>
        {perfil.situacao === "ativo" ? (
          <Cartao style={estilos.identidade}>
            <View style={estilos.avatarPequeno}>
              <Texto variante="corpoForte" cor="marcaSuaveConteudo">
                {inicial}
              </Texto>
            </View>
            <View style={estilos.flex}>
              <Texto variante="corpoForte">{pessoa?.nomeExibicao ?? "Você"}</Texto>
              <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1}>
                {perfil.atividades.map((atividade) => atividade.nome).join(" · ")}
              </Texto>
              {perfil.base && (
                <Texto variante="pequeno" cor="conteudoSuave">
                  {perfil.base.cidade} – {perfil.base.uf}
                </Texto>
              )}
            </View>
          </Cartao>
        ) : (
          <Texto cor="conteudoSuave">{perfil.situacao === "inativo" ? "Perfil pausado: você não aparece na busca." : "Complete o perfil para aparecer na busca."}</Texto>
        )}
        <Texto variante="pequeno" cor="conteudoSuave">
          Seu endereço e o desenho das áreas nunca aparecem para clientes.
        </Texto>
      </View>
    </>
  );
}

function GrupoDestinos({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <View style={estilos.grupo} accessibilityLabel={titulo}>
      <Texto variante="pequenoForte" cor="conteudoSuave">
        {titulo.toUpperCase()}
      </Texto>
      <Cartao style={estilos.listaDestinos}>{children}</Cartao>
    </View>
  );
}

function LinhaDestino({ titulo, icone, resumo, aviso, aoAbrir }: { titulo: string; icone: NomeIcone; resumo: string[]; aviso: boolean; aoAbrir: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${titulo}${aviso ? ", falta configurar" : ""}. ${resumo.join(". ")}`} onPress={aoAbrir} style={({ pressed }) => [estilos.destino, pressed && estilos.apagado]}>
      <View style={[estilos.iconeDestino, aviso && estilos.iconeDestinoAviso]}>
        <Icone nome={icone} tamanho={20} cor={aviso ? "aviso" : "marca"} />
      </View>
      <View style={estilos.flex}>
        <Texto variante="corpoForte">{titulo}</Texto>
        {resumo.map((linha) => (
          <Texto key={linha} variante="pequeno" cor="conteudoSuave" numberOfLines={2}>
            {linha}
          </Texto>
        ))}
      </View>
      <Icone nome="seta" tamanho={18} cor="conteudoSuave" />
    </Pressable>
  );
}

/* ---------- Como encontram você ---------- */

function ComoEncontram({ perfil, aplicar, pendente, catalogo, aoIrPara }: PropsEtapa & { catalogo: CatalogoServicos; aoIrPara: (secao: SecaoProfissional) => void }) {
  const doCatalogo = catalogoPorId(catalogo);
  return (
    <>
      <Aviso>
        Quem procura no Jaaa encontra você pela atividade, pelas especialidades e opções que você marcou, pelos nomes dos seus serviços e pelas suas palavras de busca — sempre dentro de onde você atende e só
        com o perfil ativo.
      </Aviso>
      <Secao titulo="Pelas suas atividades" descricao="Especialidades e opções são marcadas em cada atividade.">
        {perfil.atividades.length === 0 ? (
          <Texto cor="conteudoSuave">Adicione uma atividade para aparecer na busca.</Texto>
        ) : (
          <Cartao style={estilos.cartao}>
            {perfil.atividades.map((atividade) => (
              <View key={atividade.id}>
                <Texto variante="corpoForte">{atividade.nome}</Texto>
                <Texto cor="conteudoSuave">{resumoEscolhas(atividade, doCatalogo.get(atividade.atividadeId)).join(" · ") || "Sem especialidades marcadas"}</Texto>
                {atividade.servicosOferecidos.length > 0 && <Texto cor="conteudoSuave">Serviços: {atividade.servicosOferecidos.map((servico) => servico.nome).join(", ")}</Texto>}
              </View>
            ))}
            <Botao rotulo="Alterar nas atividades" aparencia="discreto" compacto onPress={() => aoIrPara("atividades")} />
          </Cartao>
        )}
      </Secao>
      <SecaoPalavrasChave perfil={perfil} aplicar={aplicar} pendente={pendente} />
    </>
  );
}

function catalogoPorId(catalogo: CatalogoServicos): Map<string, ServicoCatalogo> {
  return new Map(servicosDoCatalogo(catalogo).map((servico) => [servico.id, servico]));
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  apagado: { opacity: 0.6 },
  cabecalho: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  voltar: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  sucesso: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  convite: { alignItems: "flex-start", gap: Espaco.tres, padding: Espaco.cinco },
  secoes: { gap: Espaco.dois },
  secao: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.total, borderWidth: 1, flexDirection: "row", gap: Espaco.um, minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.quatro },
  secaoAtual: { backgroundColor: Cores.marcaSuave, borderColor: Cores.marca },
  rotuloAtual: { fontWeight: "700" },
  ponto: { backgroundColor: Cores.ouro, borderRadius: Raio.total, height: 8, width: 8 },
  cartao: { gap: Espaco.tres, padding: Espaco.quatro },
  situacao: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  pendencia: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  identidade: { alignItems: "center", flexDirection: "row", gap: Espaco.tres, padding: Espaco.quatro },
  avatar: { alignItems: "center", backgroundColor: Cores.marcaSuave, borderRadius: Raio.total, height: 56, justifyContent: "center", width: 56 },
  avatarPequeno: { alignItems: "center", backgroundColor: Cores.marcaSuave, borderRadius: Raio.total, height: 44, justifyContent: "center", width: 44 },
  faltaPouco: { backgroundColor: Cores.ouroSuave, borderColor: Cores.aviso, borderRadius: Raio.bloco, borderWidth: StyleSheet.hairlineWidth, gap: Espaco.dois, padding: Espaco.quatro },
  grupo: { gap: Espaco.dois },
  listaDestinos: { overflow: "hidden" },
  destino: { alignItems: "center", borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: Espaco.tres, minHeight: 64, paddingHorizontal: Espaco.quatro, paddingVertical: Espaco.tres },
  iconeDestino: { alignItems: "center", backgroundColor: Cores.marcaSuave, borderRadius: Raio.compacto, height: 40, justifyContent: "center", width: 40 },
  iconeDestinoAviso: { backgroundColor: Cores.ouroSuave },
  previa: { backgroundColor: Cores.conversaFundo, borderRadius: Raio.bloco, gap: Espaco.dois, padding: Espaco.quatro },
});
