import { NOME_MODELO_VINCULO, ROTULO_STATUS_PROPOSTA, formatarDuracaoMinutos, percentuaisDaRegra, previsaoPorServico, rotuloRegraComissao, type CondicoesFinanceiras, type DetalheVinculo, type PropostaVinculo, type ServicoParaProposta, type VinculoProfissional } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { AvatarIdentidade } from "@/components/ui/avatar";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Aviso, Carregando, Cartao, EstadoVazio, Selo } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { Cores, Espaco, Raio } from "@/constants/theme";
import { frasesDasCondicoes } from "@/features/financeiro/lib/financeiro";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { encerrarVinculo, obterVinculo, proporCondicoes, responderProposta, servicosParaProposta, type LadoDaTela } from "../lib/api-equipe";
import {
  TITULO_GRUPO,
  alteracoesDaProposta,
  avisoDaMinhaProposta,
  erroDaGrade,
  grupoDoVinculo,
  linhasDaGrade,
  outraParteDoVinculo,
  propostaSoDeHorarios,
  rascunhoInicial,
  resumoDasCondicoes,
  situacaoDoVinculo,
  type AlteracoesDaProposta,
  type GrupoVinculo,
} from "../lib/equipe";
import { GradeDoVinculo } from "./grade-do-vinculo";
import { EditorProposta } from "./editor-proposta";
import { ServicosDaEmpresa } from "./servicos-da-empresa";
import { useAvisosDaEquipe } from "../hooks/use-avisos-da-equipe";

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
                  {/* A foto que quem vê pode ver (decidida no servidor); sem foto, as iniciais. */}
                  <AvatarIdentidade identidade={{ identidadeId: outro.identidadeId, nomeExibicao: outro.nomeExibicao, tipo: vinculo.lado === "empresa" ? "pessoal" : "empresarial" }} fotoUrl={outro.fotoUrl ?? null} />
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

function CondicoesDaProposta({ proposta, titulo, financeiroHerdado = null, aoProporHorarios }: { proposta: PropostaVinculo; titulo: string; financeiroHerdado?: CondicoesFinanceiras | null; aoProporHorarios?: (() => void) | undefined }) {
  // Proposta sem condições financeiras HERDA as que estão em vigor (regra do vínculo): a previsão usa essas.
  const financeiro = proposta.financeiro ?? financeiroHerdado;
  const linhas = previsaoPorServico(proposta.servicos, financeiro);
  const unica = linhas && financeiro && linhas.every((linha) => !linha.excecao) ? percentuaisDaRegra(financeiro.comissao) : null;
  return (
    <Cartao style={estilos.bloco}>
      <Texto variante="corpoForte">{titulo}</Texto>
      <Texto variante="pequeno" cor="conteudoSuave">
        Versão {proposta.versao} · {NOME_MODELO_VINCULO[proposta.modelo]}
      </Texto>
      {proposta.servicos.map((servico, indice) => {
        const linha = linhas?.[indice];
        return (
          <View key={servico.id} style={estilos.blocoServico}>
            <View style={estilos.linhaServico}>
              <Texto style={estilos.flex}>
                {servico.nome}
                <Texto variante="pequeno" cor="conteudoSuave">{` · ${servico.origem === "empresa" ? "da empresa" : "do profissional"}`}</Texto>
              </Texto>
              <Texto variante="pequeno" cor="conteudoSuave">
                {formatarPrecoCentavos(servico.precoCentavos)} · {formatarDuracaoMinutos(servico.duracaoMinutos)}
              </Texto>
            </View>
            {/* Quanto cada parte recebe (previsão pela regra da conclusão), empilhado: nada de rolar para o lado. */}
            {linha && (
              <View style={estilos.linhaServico}>
                <Texto variante="pequeno" cor="conteudoSuave" style={estilos.flex}>
                  Empresa{unica ? ` (${unica.empresa})` : ""}: {formatarPrecoCentavos(linha.empresaCentavos)}
                  {!unica && ` · ${rotuloRegraComissao(linha.regra).toLowerCase()}`}
                </Texto>
                <Texto variante="pequenoForte">
                  Profissional{unica ? ` (${unica.profissional})` : ""}: {formatarPrecoCentavos(linha.profissionalCentavos)}
                </Texto>
              </View>
            )}
          </View>
        );
      })}
      {linhas && financeiro && (
        <Texto variante="pequeno" cor="conteudoSuave">
          Previsão por atendimento, sem descontos ou serviços extras. {financeiro.recebedor === "empresa" ? "O cliente paga à empresa, que repassa a parte do profissional." : "O cliente paga ao profissional, que repassa a parte da empresa."}
          {!proposta.financeiro ? " Condições financeiras das que estão em vigor." : ""}
        </Texto>
      )}
      <View style={estilos.horarios}>
        <Texto variante="pequenoForte">Horários neste vínculo</Texto>
        {proposta.periodos.length === 0 && (
          <Texto variante="pequeno" cor="conteudoSuave">
            Sem horários combinados
          </Texto>
        )}
        {/* Compacto: dias seguidos com os mesmos períodos juntos ("Seg–Sex · 09:00–18:00"). */}
        {linhasDaGrade(proposta.periodos).map((linha) => (
          <Texto key={linha.dias} variante="pequeno">
            <Texto variante="pequenoForte">{linha.dias}</Texto> · {linha.horarios}
          </Texto>
        ))}
      </View>
      {aoProporHorarios && <Botao rotulo="Propor novos horários" aparencia="secundario" compacto onPress={aoProporHorarios} />}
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
  // Aviso de uma ação feita aqui; o da MINHA proposta é derivado do estado dela (muda com o realtime).
  const [aviso, setAviso] = useState<{ tipo: "texto"; texto: string } | { tipo: "proposta"; propostaId: string } | null>(null);
  const [propondoHorarios, setPropondoHorarios] = useState(false);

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
  // O outro lado respondeu ESTE vínculo (ou a conexão voltou): o detalhe acompanha.
  useAvisosDaEquipe((id) => {
    if (id === null || id === vinculoId) void carregar();
  });

  useEffect(() => {
    let ativo = true;
    void buscar().then((resposta) => {
      if (ativo) adotar(resposta);
    });
    return () => {
      ativo = false;
    };
  }, [buscar, adotar]);

  const [gerenciandoServicos, setGerenciandoServicos] = useState(false);
  // Confirmações (aceita, recusada…) somem sozinhas; "aguardando" fica enquanto for verdade.
  const textoAviso = !aviso || !detalhe ? null : aviso.tipo === "texto" ? { texto: aviso.texto, final: true } : avisoDaMinhaProposta(detalhe, aviso.propostaId);
  const avisoFinal = textoAviso?.final ? textoAviso.texto : null;
  useEffect(() => {
    if (!avisoFinal) return;
    const relogio = setTimeout(() => setAviso(null), 6000);
    return () => clearTimeout(relogio);
  }, [avisoFinal]);

  async function abrirEditor(reler = false) {
    setErroAcao(null);
    setEditando(true);
    if (servicos && !reler) return;
    const resposta = await servicosParaProposta(lado, { vinculoId });
    if (resposta.ok) setServicos(resposta.dados.servicos);
    else setErroAcao(resposta.mensagem);
  }

  async function executar(acao: () => ReturnType<typeof obterVinculo>, sucesso: string | "proposta") {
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
    setPropondoHorarios(false);
    const enviada = resposta.dados.vinculo.pendente?.id;
    setAviso(sucesso === "proposta" ? (enviada ? { tipo: "proposta", propostaId: enviada } : null) : { tipo: "texto", texto: sucesso });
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
  // Só horários: o lado precisa poder propor no MESMO modelo da versão em vigor (o resto não muda).
  const podeProporHorarios = vinculo.status === "ativo" && pode("propor") && !daOutraParte && vinculo.vigente !== null && vinculo.modelosPermitidos.includes(vinculo.vigente.modelo);

  if (propondoHorarios && vinculo.vigente) {
    const vigente = vinculo.vigente;
    return (
      <ProporHorarios
        vigente={vigente}
        outraParte={lado.lado === "empresa" ? "o profissional" : "a empresa"}
        enviando={ocupado}
        erro={erroAcao}
        aoCancelar={() => {
          setPropondoHorarios(false);
          setErroAcao(null);
        }}
        aoEnviar={(periodos) => void executar(() => proporCondicoes(lado, vinculo.id, { ...propostaSoDeHorarios(vigente, periodos), emRespostaA: pendente?.id ?? null }), "proposta")}
      />
    );
  }

  const propostaNaMesa = pendente && !editando && (
    <View style={estilos.bloco}>
          {/* Vínculo ativo: primeiro O QUE MUDA em relação ao que vale hoje; a proposta inteira logo abaixo. */}
          {vinculo.status === "ativo" && vinculo.vigente && <AlteracoesPropostas alteracoes={alteracoesDaProposta(vinculo.vigente, pendente, formatarPrecoCentavos)} />}
          <CondicoesDaProposta proposta={pendente} titulo={daOutraParte ? "Proposta para você responder" : "Sua proposta (aguardando resposta)"} financeiroHerdado={vinculo.vigente?.financeiro ?? null} />
          {vinculo.status === "ativo" && (
            <Texto variante="pequeno" cor="conteudoSuave">
              Enquanto esta proposta não for aceita, valem as condições em vigor.
            </Texto>
          )}
          <View style={estilos.linha}>
            {pode("aceitar") && <Botao rotulo="Aceitar" carregando={ocupado} onPress={() => void executar(() => responderProposta(lado, vinculo.id, "aceitar", pendente.id), "Proposta aceita. As novas condições já estão em vigor.")} />}
            {pode("aceitar") && <Botao rotulo="Contrapropor" aparencia="secundario" onPress={() => void abrirEditor()} />}
            {pode("recusar") && <Botao rotulo="Recusar" aparencia="discreto" disabled={ocupado} onPress={() => void executar(() => responderProposta(lado, vinculo.id, "recusar", pendente.id), "Proposta recusada.")} />}
            {pode("retirar") && <Botao rotulo="Retirar proposta" aparencia="discreto" disabled={ocupado} onPress={() => void executar(() => responderProposta(lado, vinculo.id, "retirar", pendente.id), "Proposta retirada.")} />}
          </View>
        </View>
  );

  return (
    <View style={estilos.coluna}>
      <Botao rotulo="‹ Voltar" aparencia="discreto" compacto onPress={aoVoltar} />
      <View style={estilos.bloco}>
        <View style={estilos.linhaServico}>
          <AvatarIdentidade identidade={{ identidadeId: outro.identidadeId, nomeExibicao: outro.nomeExibicao, tipo: lado.lado === "empresa" ? "pessoal" : "empresarial" }} fotoUrl={outro.fotoUrl ?? null} />
          <View style={estilos.flex}>
            <Texto variante="titulo">{outro.nomeExibicao}</Texto>
            <Texto variante="pequeno" cor="conteudoSuave">
              @{outro.nomeUsuario}
            </Texto>
          </View>
        </View>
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

      {textoAviso && <Aviso>{textoAviso.texto}</Aviso>}
      {erroAcao && !editando && <Aviso tom="erro">{erroAcao}</Aviso>}
      {/* Proposta PARA quem vê: primeiro o que mudou e as respostas; as condições em vigor ficam logo abaixo. */}
      {daOutraParte && propostaNaMesa}
      {vinculo.vigente && (
        <CondicoesDaProposta
          proposta={vinculo.vigente}
          titulo={vinculo.status === "ativo" ? "Condições em vigor" : "Últimas condições"}
          aoProporHorarios={
            podeProporHorarios && !editando
              ? () => {
                  setErroAcao(null);
                  setPropondoHorarios(true);
                }
              : undefined
          }
        />
      )}
      {vinculo.vigente && vinculo.status === "ativo" && (
        <Texto variante="pequeno" cor="conteudoSuave">
          Mudar horários, serviços, preços ou comissão vira uma nova proposta: vale depois que {lado.lado === "empresa" ? "o profissional" : "a empresa"} aceitar, e os atendimentos já marcados não mudam. Para um dia específico (folga, imprevisto), use “Imprevisto” na agenda.
        </Texto>
      )}

      {!daOutraParte && propostaNaMesa}

      {gerenciandoServicos && (
        <ServicosDaEmpresa
          lado={lado.lado}
          aoFechar={() => {
            setGerenciandoServicos(false);
            void abrirEditor(true);
          }}
        />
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
              aoEnviar={(condicoes) => void executar(() => proporCondicoes(lado, vinculo.id, { ...condicoes, emRespostaA: pendente?.id ?? null }), "proposta")}
              aoCancelar={() => setEditando(false)}
              aoGerenciarServicos={() => setGerenciandoServicos(true)}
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

/** O QUE MUDA da versão em vigor para a proposta (como na Web): horários dia a dia e o resto numa frase. */
function AlteracoesPropostas({ alteracoes, titulo = "Alterações propostas" }: { alteracoes: AlteracoesDaProposta; titulo?: string }) {
  const { dias, servicos, financeiroMudou, modeloMudou } = alteracoes;
  const nada = dias.length === 0 && servicos.length === 0 && !financeiroMudou && !modeloMudou;
  return (
    <View style={estilos.alteracoes}>
      <Texto variante="corpoForte">{titulo}</Texto>
      {nada && <Texto variante="pequeno">Nenhuma mudança em relação às condições em vigor.</Texto>}
      {dias.map((item) => (
        <View key={item.dia} style={estilos.alteracaoDia}>
          <Texto variante="pequenoForte">{item.dia}</Texto>
          <Texto variante="pequeno" cor="conteudoSuave">
            Antes: {item.antes}
          </Texto>
          <Texto variante="pequenoMedio">Depois: {item.depois}</Texto>
        </View>
      ))}
      {servicos.map((linha) => (
        <Texto key={linha} variante="pequeno">
          {linha}
        </Texto>
      ))}
      {modeloMudou && <Texto variante="pequeno">Muda quem define serviços, preços e horários.</Texto>}
      {financeiroMudou && <Texto variante="pequeno">As condições financeiras mudam (veja a comissão abaixo).</Texto>}
      {!nada && servicos.length === 0 && !financeiroMudou && !modeloMudou && (
        <Texto variante="pequeno" cor="conteudoSuave">
          As demais condições permanecem inalteradas.
        </Texto>
      )}
    </View>
  );
}

/**
 * PROPOR NOVOS HORÁRIOS (como na Web): só a grade; serviços, preços, comissão e o resto da versão em vigor seguem
 * intactos. Vira uma proposta: vale depois do aceite do outro lado, e nenhum atendimento marcado muda.
 */
function ProporHorarios({
  vigente,
  outraParte,
  enviando,
  erro,
  aoEnviar,
  aoCancelar,
}: {
  vigente: PropostaVinculo;
  outraParte: string;
  enviando: boolean;
  erro: string | null;
  aoEnviar: (periodos: PropostaVinculo["periodos"]) => void;
  aoCancelar: () => void;
}) {
  const [periodos, setPeriodos] = useState<PropostaVinculo["periodos"]>(() => [...vigente.periodos]);
  const invalida = erroDaGrade(periodos);
  const mudancas = alteracoesDaProposta(vigente, { ...vigente, periodos }, formatarPrecoCentavos);
  const mudou = mudancas.dias.length > 0;
  return (
    <View style={estilos.coluna}>
      <Botao rotulo="‹ Voltar ao vínculo" aparencia="discreto" compacto onPress={aoCancelar} />
      <View style={estilos.bloco}>
        <Texto variante="titulo">Propor novos horários</Texto>
        <Texto variante="pequeno" cor="conteudoSuave">
          Serviços, preços, comissão e as demais condições continuam como estão.
        </Texto>
      </View>
      <GradeDoVinculo periodos={periodos} aoMudar={setPeriodos} />
      {invalida && <Aviso tom="erro">{invalida}</Aviso>}
      {mudou && !invalida && <AlteracoesPropostas alteracoes={mudancas} titulo="O que muda" />}
      <Texto variante="pequeno" cor="conteudoSuave">
        Vira uma proposta: vale depois que {outraParte} aceitar. Os atendimentos já marcados não mudam — se algum ficar fora do novo horário, ele continua valendo até ser reagendado ou cancelado por alguém.
      </Texto>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <View style={estilos.linha}>
        <Botao rotulo="Cancelar" aparencia="secundario" disabled={enviando} onPress={aoCancelar} />
        <Botao rotulo="Enviar proposta" carregando={enviando} disabled={!mudou || Boolean(invalida)} onPress={() => aoEnviar(periodos)} />
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  horarios: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.compacto, gap: 2, padding: Espaco.dois },
  alteracoes: { backgroundColor: Cores.ouroSuave, borderColor: Cores.ouro, borderRadius: Raio.compacto, borderWidth: 1, gap: Espaco.dois, padding: Espaco.tres },
  alteracaoDia: { backgroundColor: Cores.superficie, borderRadius: Raio.compacto, gap: 2, padding: Espaco.dois },
  coluna: { gap: Espaco.quatro },
  bloco: { gap: Espaco.dois },
  flex: { flex: 1, minWidth: 0 },
  linha: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  itemLista: { alignItems: "flex-start", flexDirection: "row", gap: Espaco.tres },
  blocoServico: { gap: 2 },
  linhaServico: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  mensagem: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.compacto, padding: Espaco.dois },
  historico: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.compacto, gap: Espaco.meio, padding: Espaco.dois },
  pressionado: { opacity: 0.7 },
});
