import { NOME_MODELO_VINCULO, ROTULO_STATUS_PROPOSTA, formatarDuracaoMinutos, type DetalheVinculo, type PropostaVinculo, type ServicoParaProposta, type VinculoProfissional } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Aviso, Carregando, Cartao, EstadoVazio, Selo } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { Cores, Espaco, Raio } from "@/constants/theme";
import { frasesDasCondicoes } from "@/features/financeiro/lib/financeiro";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { encerrarVinculo, obterVinculo, proporCondicoes, responderProposta, servicosParaProposta, type LadoDaTela } from "../lib/api-equipe";
import { TITULO_GRUPO, grupoDoVinculo, outraParteDoVinculo, rascunhoInicial, resumoDasCondicoes, situacaoDoVinculo, textoDaGrade, type GrupoVinculo } from "../lib/equipe";
import { EditorProposta } from "./editor-proposta";

const quando = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

/** Os vínculos em três grupos, com de quem é a vez em destaque (a mesma lista da Web). */
export function ListaVinculos({ itens, vazio, aoAbrir }: { itens: readonly VinculoProfissional[]; vazio: { titulo: string; descricao: string }; aoAbrir: (vinculoId: string) => void }) {
  if (itens.length === 0) return <EstadoVazio titulo={vazio.titulo} descricao={vazio.descricao} />;
  const grupos = (["negociacao", "ativos", "finalizados"] as GrupoVinculo[]).map((grupo) => ({ grupo, itens: itens.filter((vinculo) => grupoDoVinculo(vinculo) === grupo) })).filter((grupo) => grupo.itens.length > 0);
  return (
    <View style={estilos.coluna}>
      {grupos.map(({ grupo, itens: doGrupo }) => (
        <View key={grupo} style={estilos.bloco}>
          <Texto variante="miniForte" cor="conteudoSuave">
            {`${TITULO_GRUPO[grupo]} (${doGrupo.length})`.toUpperCase()}
          </Texto>
          {doGrupo.map((vinculo) => {
            const outro = outraParteDoVinculo(vinculo);
            const situacao = situacaoDoVinculo(vinculo);
            const condicoes = vinculo.pendente ?? vinculo.vigente;
            return (
              <Pressable key={vinculo.id} accessibilityRole="button" onPress={() => aoAbrir(vinculo.id)} style={({ pressed }) => pressed && estilos.pressionado}>
                <Cartao style={estilos.itemLista}>
                  <View style={estilos.flex}>
                    <Texto variante="corpoForte">{outro.nomeExibicao}</Texto>
                    <Texto variante="pequeno" cor="conteudoSuave">
                      @{outro.nomeUsuario}
                    </Texto>
                    {condicoes && (
                      <Texto variante="pequeno" cor="conteudoSuave">
                        {resumoDasCondicoes(condicoes)}
                      </Texto>
                    )}
                  </View>
                  <Selo rotulo={situacao.texto} tom={situacao.suaVez ? "atencao" : vinculo.status === "ativo" ? "marca" : "neutro"} />
                </Cartao>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function CondicoesDaProposta({ proposta, titulo }: { proposta: PropostaVinculo; titulo: string }) {
  return (
    <Cartao style={estilos.bloco}>
      <Texto variante="corpoForte">{titulo}</Texto>
      <Texto variante="pequeno" cor="conteudoSuave">
        Versão {proposta.versao} · {NOME_MODELO_VINCULO[proposta.modelo]}
      </Texto>
      {proposta.servicos.map((servico) => (
        <View key={servico.id} style={estilos.linhaServico}>
          <Texto style={estilos.flex}>
            {servico.nome}
            <Texto variante="pequeno" cor="conteudoSuave">{` · ${servico.origem === "empresa" ? "da empresa" : "do profissional"}`}</Texto>
          </Texto>
          <Texto variante="pequeno" cor="conteudoSuave">
            {formatarPrecoCentavos(servico.precoCentavos)} · {formatarDuracaoMinutos(servico.duracaoMinutos)}
          </Texto>
        </View>
      ))}
      <Texto variante="pequeno">Horários: {textoDaGrade(proposta.periodos)}</Texto>
      {proposta.financeiro &&
        frasesDasCondicoes(proposta.financeiro, proposta.servicos).map((frase) => (
          <Texto key={frase} variante="pequeno">
            {frase}
          </Texto>
        ))}
      {proposta.mensagem && (
        <Texto variante="pequeno" style={estilos.mensagem}>
          “{proposta.mensagem}”
        </Texto>
      )}
    </Cartao>
  );
}

/**
 * UM VÍNCULO, de qualquer lado (a mesma tela da Web): situação, condições em vigor, a proposta na mesa com
 * as respostas que o servidor permite, histórico de versões e encerramento.
 */
export function DetalheVinculoTela({ lado, vinculoId, aoVoltar, aoMudar }: { lado: LadoDaTela; vinculoId: string; aoVoltar: () => void; aoMudar: () => void }) {
  const [detalhe, setDetalhe] = useState<DetalheVinculo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [servicos, setServicos] = useState<ServicoParaProposta[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [encerrando, setEncerrando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);

  const buscar = useCallback(() => obterVinculo(lado, vinculoId), [lado, vinculoId]);
  const adotar = useCallback(
    (resposta: Awaited<ReturnType<typeof buscar>>) => {
      if (resposta.ok) {
        setDetalhe(resposta.dados);
        setErro(null);
      } else setErro(resposta.mensagem);
    },
    [],
  );
  const carregar = useCallback(async () => adotar(await buscar()), [buscar, adotar]);

  useEffect(() => {
    let ativo = true;
    void buscar().then((resposta) => {
      if (ativo) adotar(resposta);
    });
    return () => {
      ativo = false;
    };
  }, [buscar, adotar]);

  async function abrirEditor() {
    setErroAcao(null);
    setEditando(true);
    if (servicos) return;
    const resposta = await servicosParaProposta(lado, { vinculoId });
    if (resposta.ok) setServicos(resposta.dados.servicos);
    else setErroAcao(resposta.mensagem);
  }

  async function executar(acao: () => ReturnType<typeof obterVinculo>, sucesso: string) {
    setOcupado(true);
    setErroAcao(null);
    const resposta = await acao();
    setOcupado(false);
    if (!resposta.ok) {
      setErroAcao(resposta.mensagem);
      if (resposta.codigo === "PROPOSTA_DESATUALIZADA") void carregar();
      return;
    }
    setDetalhe(resposta.dados);
    setEditando(false);
    setEncerrando(false);
    setAviso(sucesso);
    aoMudar();
  }

  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!detalhe) return <Carregando texto="Carregando vínculo…" />;
  const { vinculo, propostas } = detalhe;
  const outro = outraParteDoVinculo(vinculo);
  const situacao = situacaoDoVinculo(vinculo);
  const pode = (acao: (typeof vinculo.acoes)[number]) => vinculo.acoes.includes(acao);
  const pendente = vinculo.pendente;
  const daOutraParte = Boolean(pendente && pendente.autor !== vinculo.lado);

  return (
    <View style={estilos.coluna}>
      <Botao rotulo="‹ Voltar" aparencia="discreto" compacto onPress={aoVoltar} />
      <View style={estilos.bloco}>
        <Texto variante="titulo">{outro.nomeExibicao}</Texto>
        <Texto variante="pequeno" cor="conteudoSuave">
          @{outro.nomeUsuario}
        </Texto>
        <View style={estilos.linha}>
          <Selo rotulo={situacao.texto} tom={situacao.suaVez ? "atencao" : vinculo.status === "ativo" ? "marca" : "neutro"} />
          {vinculo.ativadoEm && (
            <Texto variante="pequeno" cor="conteudoSuave">
              Ativo desde {quando(vinculo.ativadoEm)}
            </Texto>
          )}
          {vinculo.finalizadoEm && (
            <Texto variante="pequeno" cor="conteudoSuave">
              Finalizado em {quando(vinculo.finalizadoEm)}
            </Texto>
          )}
        </View>
        {vinculo.motivo && (
          <Texto variante="pequeno" cor="conteudoSuave">
            Motivo: {vinculo.motivo}
          </Texto>
        )}
      </View>

      {aviso && <Aviso>{aviso}</Aviso>}
      {erroAcao && !editando && <Aviso tom="erro">{erroAcao}</Aviso>}
      {vinculo.vigente && <CondicoesDaProposta proposta={vinculo.vigente} titulo={vinculo.status === "ativo" ? "Condições em vigor" : "Últimas condições"} />}

      {pendente && !editando && (
        <View style={estilos.bloco}>
          <CondicoesDaProposta proposta={pendente} titulo={daOutraParte ? "Proposta para você responder" : "Sua proposta (aguardando resposta)"} />
          {vinculo.status === "ativo" && (
            <Texto variante="pequeno" cor="conteudoSuave">
              Enquanto esta proposta não for aceita, valem as condições em vigor.
            </Texto>
          )}
          <View style={estilos.linha}>
            {pode("aceitar") && <Botao rotulo="Aceitar" carregando={ocupado} onPress={() => void executar(() => responderProposta(lado, vinculo.id, "aceitar", pendente.id), "Proposta aceita. As condições já valem.")} />}
            {pode("aceitar") && <Botao rotulo="Contrapropor" aparencia="secundario" onPress={() => void abrirEditor()} />}
            {pode("recusar") && <Botao rotulo="Recusar" aparencia="discreto" disabled={ocupado} onPress={() => void executar(() => responderProposta(lado, vinculo.id, "recusar", pendente.id), "Proposta recusada.")} />}
            {pode("retirar") && <Botao rotulo="Retirar proposta" aparencia="discreto" disabled={ocupado} onPress={() => void executar(() => responderProposta(lado, vinculo.id, "retirar", pendente.id), "Proposta retirada.")} />}
          </View>
        </View>
      )}

      {editando && (
        <Cartao>
          {servicos ? (
            <EditorProposta
              servicos={servicos}
              modelosPermitidos={vinculo.modelosPermitidos}
              inicial={rascunhoInicial(pendente ?? vinculo.vigente, vinculo.modelosPermitidos)}
              textoEnviar={daOutraParte ? "Enviar contraproposta" : "Enviar proposta"}
              enviando={ocupado}
              erro={erroAcao}
              aoEnviar={(condicoes) => void executar(() => proporCondicoes(lado, vinculo.id, { ...condicoes, emRespostaA: pendente?.id ?? null }), "Proposta enviada. Aguardando resposta.")}
              aoCancelar={() => setEditando(false)}
            />
          ) : erroAcao ? (
            <Aviso tom="erro">{erroAcao}</Aviso>
          ) : (
            <Carregando texto="Carregando serviços…" />
          )}
        </Cartao>
      )}

      {!editando && !encerrando && (pode("propor") || pode("encerrar")) && (
        <View style={estilos.linha}>
          {pode("propor") && !daOutraParte && <Botao rotulo={pendente ? "Alterar minha proposta" : "Propor novas condições"} aparencia="secundario" onPress={() => void abrirEditor()} />}
          {pode("encerrar") && <Botao rotulo={vinculo.status === "ativo" ? "Encerrar vínculo" : "Encerrar negociação"} aparencia="perigo" onPress={() => setEncerrando(true)} />}
        </View>
      )}

      {encerrando && (
        <Cartao style={estilos.bloco}>
          <Texto variante="corpoForte">{vinculo.status === "ativo" ? "Encerrar vínculo?" : "Encerrar negociação?"}</Texto>
          <Texto variante="pequeno" cor="conteudoSuave">
            {vinculo.status === "ativo" ? "Ninguém mais agenda por este vínculo. Os atendimentos já marcados continuam — decidam o que fazer com eles. O histórico fica guardado." : "A negociação termina sem acordo. O histórico fica guardado."}
          </Texto>
          <CampoTexto rotulo="Motivo (opcional)" value={motivo} maxLength={200} onChangeText={setMotivo} />
          {erroAcao && <Aviso tom="erro">{erroAcao}</Aviso>}
          <View style={estilos.linha}>
            <Botao rotulo="Cancelar" aparencia="secundario" onPress={() => setEncerrando(false)} />
            <Botao
              rotulo="Encerrar"
              aparencia="perigo"
              carregando={ocupado}
              onPress={() =>
                Alert.alert("Encerrar?", "Esta ação não pode ser desfeita.", [
                  { text: "Voltar", style: "cancel" },
                  { text: "Encerrar", style: "destructive", onPress: () => void executar(() => encerrarVinculo(lado, vinculo.id, motivo), "Encerrado.") },
                ])
              }
            />
          </View>
        </Cartao>
      )}

      <View style={estilos.bloco}>
        <Texto variante="corpoForte">Histórico de propostas</Texto>
        {propostas.map((proposta) => (
          <View key={proposta.id} style={estilos.historico}>
            <Texto variante="pequeno">
              v{proposta.versao} · {proposta.autor === "empresa" ? "Empresa" : "Profissional"} · {NOME_MODELO_VINCULO[proposta.modelo]}
            </Texto>
            <Texto variante="pequeno" cor="conteudoSuave">
              {ROTULO_STATUS_PROPOSTA[proposta.status]} · {quando(proposta.criadoEm)}
            </Texto>
          </View>
        ))}
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  coluna: { gap: Espaco.quatro },
  bloco: { gap: Espaco.dois },
  flex: { flex: 1, minWidth: 0 },
  linha: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  itemLista: { alignItems: "flex-start", flexDirection: "row", gap: Espaco.tres },
  linhaServico: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  mensagem: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.compacto, padding: Espaco.dois },
  historico: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.compacto, gap: Espaco.meio, padding: Espaco.dois },
  pressionado: { opacity: 0.7 },
});
