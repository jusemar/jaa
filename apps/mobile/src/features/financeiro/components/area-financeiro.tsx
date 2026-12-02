import { FORMAS_ACERTO, MAXIMO_MOTIVO_AJUSTE, NOME_FORMA_ACERTO, type SentidoAjuste, type ContaDoVinculo, type DemonstrativoFinanceiro, type FormaAcerto, type LadoFinanceiro, type LancamentoFinanceiro, type PedidoCorrecao, type PendenciasPagaveis } from "@jaa/contratos";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Aviso, Carregando, EstadoVazio } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio, type Cor } from "@/constants/theme";
import { useAvisosDaEquipe } from "@/features/equipe/hooks/use-avisos-da-equipe";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { URL_API } from "@/lib/configuracao";
import { gerarIdCliente } from "@/lib/id-cliente";
import { buscarDemonstrativo, buscarLancamentos, buscarPendencias, linkDoDemonstrativo, listarPedidosCorrecao, registrarAcerto, registrarAjusteDaConta, responderCorrecao, type LadoFinanceiroDaTela } from "../lib/api-financeiro";
import {
  ROTULO_FILTRO,
  dataCurta,
  dataDigitada,
  detalhesDaLinha,
  erroDoMotivo,
  erroDoValorDoAjuste,
  filtrosDoExtrato,
  formatarCampoDeValor,
  indicadoresDoPainel,
  linhaDaPendencia,
  linhaDoExtrato,
  linhaNoFiltro,
  motivoDoCampo,
  motivoInformado,
  opcoesDePeriodo,
  pendenciaNoFiltro,
  pendenciasDoExtrato,
  profissionaisDaBusca,
  textoDoPedido,
  textoDoPeriodo,
  textoDosRestantes,
  tipoDoFiltro,
  valorDigitado,
  valorDoCampo,
  type FiltroExtrato,
  type IdPeriodo,
  type LinhaDetalhe,
  type SituacaoExtrato,
} from "../lib/financeiro";
import { Opcoes } from "./secao-financeira-da-proposta";

// Um profissional vinculado, como a busca do ajuste precisa (nome e @usuario).
type ContaDaBusca = Pick<ContaDoVinculo, "vinculoId" | "outraParteNome" | "outraParteUsuario">;
type Periodo = { id: IdPeriodo | "personalizado"; de: string; ate: string };


/**
 * FINANCEIRO entre empresa e profissional (a mesma proposta da Web, adaptada ao celular): sem título repetido nem nome
 * da identidade; o PERÍODO num controle só, a FAIXA de indicadores sem cards e o EXTRATO em accordion. O que falta
 * pagar/receber é uma linha por profissional (ou empresa) com o saldo acumulado. Só a EMPRESA registra: "Pagar" e
 * "+ Ajustar" (no cabeçalho do extrato, sem escolher atendimento) existem só no perfil empresarial; o profissional
 * acompanha e recebe os avisos. Período e PDF juntos no topo, à direita. Atualiza sozinho com o aviso do outro lado.
 */
export function AreaFinanceiro({ lado }: { lado: LadoFinanceiroDaTela }) {
  const meuLado: LadoFinanceiro = lado.lado;
  const [periodo, setPeriodo] = useState<Periodo | null>(null);
  const [vinculoId, setVinculoId] = useState("");
  const [filtro, setFiltro] = useState<FiltroExtrato>("todos");
  const [demonstrativo, setDemonstrativo] = useState<DemonstrativoFinanceiro | null>(null);
  const [contas, setContas] = useState<ContaDaBusca[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [lancamentos, setLancamentos] = useState<LancamentoFinanceiro[] | null>(null);
  const [pagina, setPagina] = useState(0);
  const [temMais, setTemMais] = useState(false);
  const [ajustando, setAjustando] = useState(false);
  const [pagando, setPagando] = useState<ContaDoVinculo | null>(null);
  const [gerando, setGerando] = useState(false);
  const [versao, setVersao] = useState(0);
  const [pedidos, setPedidos] = useState<PedidoCorrecao[]>([]);
  const [pagaveis, setPagaveis] = useState<PendenciasPagaveis["itens"]>([]);
  const [escolhendoVinculo, setEscolhendoVinculo] = useState(false);
  const chaveLado = lado.lado === "empresa" ? lado.empresaId : "profissional";

  const consulta = useMemo(() => ({ ...(periodo ? { de: periodo.de, ate: periodo.ate } : {}), ...(vinculoId ? { vinculoId } : {}) }), [periodo, vinculoId]);
  const tipo = tipoDoFiltro(filtro, meuLado);

  useEffect(() => {
    let ativo = true;
    void buscarDemonstrativo(lado, consulta).then((resposta) => {
      if (!ativo) return;
      if (!resposta.ok) return setErro(resposta.mensagem);
      setErro(null);
      setDemonstrativo(resposta.dados);
      // Com um vínculo escolhido o servidor devolve só ele: a lista do filtro vem da consulta sem vínculo.
      if (!consulta.vinculoId) setContas(resposta.dados.vinculos.map(({ vinculoId, outraParteNome, outraParteUsuario }) => ({ vinculoId, outraParteNome, outraParteUsuario })));
    });
    return () => {
      ativo = false;
    };
    // O lado é recriado a cada render de quem chama; o que importa é a chave dele.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveLado, consulta, versao]);

  useEffect(() => {
    let ativo = true;
    void buscarLancamentos(lado, { ...consulta, ...(tipo ? { tipo } : {}), pagina }).then((resposta) => {
      if (!ativo || !resposta.ok) return;
      setLancamentos((atuais) => (pagina === 0 ? resposta.dados.itens : [...(atuais ?? []), ...resposta.dados.itens]));
      setTemMais(resposta.dados.temMais);
    });
    return () => {
      ativo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveLado, consulta, tipo, pagina, versao]);

  useEffect(() => {
    let ativo = true;
    void listarPedidosCorrecao(lado).then((resposta) => {
      if (ativo && resposta.ok) setPedidos(resposta.dados.itens);
    });
    void buscarPendencias(lado).then((resposta) => {
      if (ativo && resposta.ok) setPagaveis(resposta.dados.itens);
    });
    return () => {
      ativo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveLado, versao]);

  const recarregar = useCallback(() => {
    setPagina(0);
    setVersao((atual) => atual + 1);
  }, []);
  // Pagamento, ajuste, estorno ou conclusão do OUTRO lado (ou a conexão voltou): saldos e extrato relidos.
  useAvisosDaEquipe(() => recarregar(), true);

  if (erro && !demonstrativo) return <Aviso tom="erro">{erro}</Aviso>;
  if (!demonstrativo) return <Carregando texto="Carregando financeiro…" />;
  if (demonstrativo.vinculos.length === 0 && contas.length === 0) return <EstadoVazio titulo="Nada por aqui ainda" descricao="O financeiro aparece quando houver um vínculo entre empresa e profissional." />;

  const { totais, vinculos, hoje, de, ate, fusoHorario } = demonstrativo;
  const empresa = meuLado === "empresa";
  const mudar = (aplicar: () => void) => {
    setPagina(0);
    aplicar();
  };
  const filtros = filtrosDoExtrato(meuLado, totais.saldoTotal);
  const filtroAtual = filtros.includes(filtro) ? filtro : "todos";
  const pendencias = pendenciasDoExtrato(vinculos, lancamentos ?? [], pagaveis).filter((pendencia) => pendenciaNoFiltro(pendencia, filtroAtual));
  const linhas = (lancamentos ?? []).map((item) => ({ item, linha: linhaDoExtrato(item, meuLado, fusoHorario) })).filter(({ linha }) => linhaNoFiltro(linha, filtroAtual));
  const contaDe = (id: string) => vinculos.find((item) => item.vinculoId === id);
  const semCondicoes = vinculos.filter((conta) => !conta.condicoesCombinadas);
  const mostrarSituacao = filtroAtual === "todos";
  const nomeDoVinculo = contas.find((conta) => conta.vinculoId === vinculoId)?.outraParteNome ?? (empresa ? "Todos os profissionais" : "Todas as empresas");

  async function gerarPdf() {
    setGerando(true);
    const resposta = await linkDoDemonstrativo(lado, { de, ate, ...(vinculoId ? { vinculoId } : {}) });
    setGerando(false);
    if (!resposta.ok) return Alert.alert("Não foi possível gerar o PDF", resposta.mensagem);
    await Linking.openURL(`${URL_API}${resposta.dados.caminho}`).catch(() => Alert.alert("Não foi possível abrir o PDF"));
  }

  return (
    <View style={estilos.coluna}>
      {/* Período e PDF juntos (no celular, no topo da aba, à direita); o filtro de vínculo antes deles. */}
      <View style={estilos.controles}>
        {contas.length > 1 && (
          <Pressable accessibilityRole="button" accessibilityLabel={`${empresa ? "Profissional" : "Empresa"}: ${nomeDoVinculo}`} onPress={() => setEscolhendoVinculo(true)} style={[estilos.controle, estilos.controleVinculo]}>
            <Texto variante="pequenoMedio" numberOfLines={1} style={estilos.flexTexto}>
              {nomeDoVinculo}
            </Texto>
            <Icone nome="expandir" tamanho={16} cor="conteudoSuave" />
          </Pressable>
        )}
        <SeletorPeriodo hoje={hoje} de={de} ate={ate} escolhido={periodo?.id ?? "mes"} aoEscolher={(novo) => mudar(() => setPeriodo(novo))} />
        <Pressable accessibilityRole="button" accessibilityLabel="Exportar PDF" disabled={gerando} onPress={() => void gerarPdf()} style={[estilos.controle, gerando && estilos.desabilitado]}>
          <Icone nome="pedidos" tamanho={16} cor="conteudo" />
          <Texto variante="pequenoMedio">{gerando ? "PDF…" : "PDF"}</Texto>
        </Pressable>
      </View>
      {erro && <Aviso tom="erro">{erro}</Aviso>}

      {/* Pedidos antigos (APK) em aberto: quem responde ou retira é a empresa; o profissional só acompanha. */}
      {empresa && pedidos.map((pedido) => (
        <PedidoDeCorrecao key={pedido.id} pedido={pedido} lado={lado} aoMudar={recarregar} />
      ))}
      {semCondicoes.length > 0 && (
        <Texto variante="pequeno" cor="conteudoSuave">
          Comissão ainda não combinada com {semCondicoes.map((conta) => conta.outraParteNome).join(", ")}: atendimentos concluídos sem isso não entram no financeiro.
        </Texto>
      )}

      {/* A faixa: o período escolhido e, em A pagar/A receber, o saldo acumulado. */}
      <View style={estilos.faixa}>
        <View style={estilos.faixaInterna}>
          {indicadoresDoPainel(totais, meuLado).map((indicador, _indice, todos) => (
            // Quatro indicadores (profissional): dois por linha, uniformes; cinco (empresa): três por linha, como sempre.
            <View key={indicador.id} accessible accessibilityLabel={`${indicador.rotuloAcessivel ?? indicador.rotulo}: ${indicador.valor}${indicador.ajuda ? `. ${indicador.ajuda}` : ""}`} style={[estilos.indicador, todos.length === 4 && estilos.indicadorMetade]}>
              <View style={estilos.rotuloIndicador}>
                {indicador.icone === "empresa" && <Icone nome="empresa" tamanho={13} cor="conteudoSuave" />}
                <Texto variante="mini" cor="conteudoSuave" numberOfLines={2} style={estilos.flexTexto}>
                  {indicador.rotulo}
                </Texto>
              </View>
              <Texto variante="corpoForte" numberOfLines={1}>
                {indicador.valor}
              </Texto>
            </View>
          ))}
        </View>
      </View>

      <View style={estilos.bloco}>
        <View style={estilos.cabecalhoExtrato}>
          <Texto variante="corpoForte" style={estilos.flex}>
            Extrato financeiro
          </Texto>
          {empresa && contas.length > 0 && (
            <Pressable accessibilityRole="button" accessibilityLabel="Ajustar" onPress={() => setAjustando(true)} style={estilos.controle}>
              <Icone nome="mais" tamanho={16} cor="conteudo" />
              <Texto variante="pequenoMedio">Ajustar</Texto>
            </Pressable>
          )}
        </View>
        <View accessibilityRole="tablist" style={estilos.filtros}>
          {filtros.map((id) => (
            <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: filtroAtual === id }} onPress={() => mudar(() => setFiltro(id))} style={[estilos.filtro, filtroAtual === id && estilos.filtroAtivo]}>
              <Texto variante="pequenoMedio" cor={filtroAtual === id ? "marcaSuaveConteudo" : "conteudoSuave"}>
                {ROTULO_FILTRO[id]}
              </Texto>
            </Pressable>
          ))}
        </View>

        {!lancamentos && <Carregando />}
        {lancamentos && pendencias.length === 0 && linhas.length === 0 && (
          <Texto cor="conteudoSuave" style={estilos.vazio}>
            {filtroAtual === "a_pagar" ? "Nada a pagar." : filtroAtual === "a_receber" ? "Nada a receber." : "Nenhuma movimentação neste período."}
          </Texto>
        )}
        {lancamentos && (pendencias.length > 0 || linhas.length > 0) && (
          <View style={estilos.extrato}>
            {pendencias.map((pendencia) => {
              const linha = linhaDaPendencia(pendencia, meuLado, fusoHorario);
              const conta = contaDe(pendencia.vinculoId);
              return (
                <Movimentacao
                  key={`${pendencia.vinculoId}-${pendencia.sentido}`}
                  situacao={linha.situacao}
                  rotuloSituacao={mostrarSituacao ? linha.rotuloSituacao : null}
                  titulo={linha.titulo}
                  subtitulo={linha.subtitulo}
                  quando={linha.quando}
                  valor={linha.valor}
                  detalhes={linha.detalhes}
                  acao={
                    linha.podePagar && conta ? (
                      <Pressable accessibilityRole="button" accessibilityLabel={`Pagar ${pendencia.nome}`} hitSlop={8} onPress={() => setPagando(conta)} style={estilos.pagar}>
                        <Texto variante="pequenoForte" cor="marcaConteudo">
                          Pagar
                        </Texto>
                      </Pressable>
                    ) : null
                  }
                />
              );
            })}
            {linhas.map(({ item, linha }) => (
              <Movimentacao
                key={item.id}
                situacao={linha.situacao}
                rotuloSituacao={mostrarSituacao ? linha.rotuloSituacao : null}
                titulo={linha.titulo}
                subtitulo={linha.subtitulo}
                quando={linha.quando}
                valor={linha.valor}
                detalhes={detalhesDaLinha(item, meuLado, fusoHorario)}
              />
            ))}
          </View>
        )}
        {temMais && <Botao rotulo="Ver mais" aparencia="secundario" compacto centralizado onPress={() => setPagina((atual) => atual + 1)} />}
        <Texto variante="mini" cor="conteudoSuave">
          Controle entre as partes: o Jaaa não movimenta dinheiro.
        </Texto>
      </View>

      {escolhendoVinculo && (
        <MenuDeEscolha
          titulo={empresa ? "Profissional" : "Empresa"}
          opcoes={[{ id: "", rotulo: empresa ? "Todos os profissionais" : "Todas as empresas" }, ...contas.map((conta) => ({ id: conta.vinculoId, rotulo: conta.outraParteNome }))]}
          escolhido={vinculoId}
          aoEscolher={(id) => {
            setEscolhendoVinculo(false);
            mudar(() => setVinculoId(id));
          }}
          aoFechar={() => setEscolhendoVinculo(false)}
        />
      )}

      {ajustando && (
        <FormularioAjuste
          lado={lado}
          contas={contas}
          inicial={contas.find((conta) => conta.vinculoId === vinculoId) ?? null}
          aoFechar={() => setAjustando(false)}
          aoFeito={() => {
            setAjustando(false);
            recarregar();
          }}
        />
      )}
      {pagando && (
        <FormularioPagamento
          lado={lado}
          conta={pagando}
          pendente={pagaveis.find((item) => item.vinculoId === pagando.vinculoId)?.aPagarCentavos ?? 0}
          hoje={hoje}
          aoFechar={() => setPagando(null)}
          aoFeito={() => {
            setPagando(null);
            recarregar();
          }}
        />
      )}
    </View>
  );
}

/* ---------- Escolhas em folha (período e vínculo) ---------- */

function MenuDeEscolha({ titulo, opcoes, escolhido, aoEscolher, aoFechar, children }: { titulo: string; opcoes: { id: string; rotulo: string }[]; escolhido: string; aoEscolher: (id: string) => void; aoFechar: () => void; children?: ReactNode }) {
  return (
    <Modal visible transparent animationType="fade" onRequestClose={aoFechar}>
      <Pressable accessibilityLabel="Fechar" onPress={aoFechar} style={estilos.fundoFolha}>
        <Pressable onPress={() => undefined} style={estilos.folha}>
          <ScrollView contentContainerStyle={estilos.bloco} keyboardShouldPersistTaps="handled">
            <Texto variante="subtitulo">{titulo}</Texto>
            {opcoes.map((opcao) => (
              <Pressable key={opcao.id || "todos"} accessibilityRole="radio" accessibilityState={{ selected: escolhido === opcao.id }} onPress={() => aoEscolher(opcao.id)} style={estilos.opcao}>
                <Texto variante={escolhido === opcao.id ? "corpoForte" : "corpo"} cor={escolhido === opcao.id ? "marcaForte" : "conteudo"} style={estilos.flex}>
                  {opcao.rotulo}
                </Texto>
                {escolhido === opcao.id && <Icone nome="check" tamanho={18} cor="marcaForte" />}
              </Pressable>
            ))}
            {children}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function SeletorPeriodo({ hoje, de, ate, escolhido, aoEscolher }: { hoje: string; de: string; ate: string; escolhido: Periodo["id"]; aoEscolher: (periodo: Periodo) => void }) {
  const [aberto, setAberto] = useState(false);
  const [personalizado, setPersonalizado] = useState<{ de: string; ate: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const opcoes = useMemo(() => opcoesDePeriodo(hoje), [hoje]);

  const fechar = () => {
    setAberto(false);
    setPersonalizado(null);
    setErro(null);
  };
  const aplicar = () => {
    if (!personalizado) return;
    const inicio = dataDigitada(personalizado.de);
    const fim = dataDigitada(personalizado.ate);
    if (!inicio || !fim) return setErro("Informe as datas como 01/11/2026.");
    if (inicio > fim) return setErro("A data inicial vem depois da final.");
    fechar();
    aoEscolher({ id: "personalizado", de: inicio, ate: fim });
  };

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`Período: ${textoDoPeriodo({ de, ate })}`} onPress={() => setAberto(true)} style={estilos.controle}>
        <Icone nome="calendario" tamanho={16} cor="conteudoSuave" />
        <Texto variante="pequenoMedio" numberOfLines={1}>
          {textoDoPeriodo({ de, ate })}
        </Texto>
        <Icone nome="expandir" tamanho={16} cor="conteudoSuave" />
      </Pressable>
      {aberto && (
        <MenuDeEscolha
          titulo="Período"
          opcoes={[...opcoes.map((opcao) => ({ id: opcao.id, rotulo: opcao.rotulo })), { id: "personalizado", rotulo: "Período personalizado" }]}
          escolhido={personalizado ? "personalizado" : escolhido}
          aoEscolher={(id) => {
            if (id === "personalizado") return setPersonalizado({ de: dataCurta(de), ate: dataCurta(ate) });
            const opcao = opcoes.find((item) => item.id === id);
            if (!opcao) return;
            fechar();
            aoEscolher({ id: opcao.id, de: opcao.de, ate: opcao.ate });
          }}
          aoFechar={fechar}
        >
          {personalizado && (
            <View style={estilos.bloco}>
              <View style={estilos.linha}>
                <View style={estilos.flex}>
                  <CampoTexto rotulo="De" placeholder="01/11/2026" keyboardType="numbers-and-punctuation" value={personalizado.de} onChangeText={(texto) => setPersonalizado({ ...personalizado, de: texto })} />
                </View>
                <View style={estilos.flex}>
                  <CampoTexto rotulo="Até" placeholder="30/11/2026" keyboardType="numbers-and-punctuation" value={personalizado.ate} onChangeText={(texto) => setPersonalizado({ ...personalizado, ate: texto })} />
                </View>
              </View>
              {erro && <Aviso tom="erro">{erro}</Aviso>}
              <Botao rotulo="Aplicar" onPress={aplicar} />
            </View>
          )}
        </MenuDeEscolha>
      )}
    </>
  );
}

/* ---------- Uma linha do extrato (accordion) ---------- */

const ESTILO_SITUACAO: Record<SituacaoExtrato, { valor: Cor; fundo: Cor; simbolo: string }> = {
  recebido: { valor: "marcaForte", fundo: "marcaSuave", simbolo: "↙" },
  pago: { valor: "perigo", fundo: "perigoSuave", simbolo: "↗" },
  a_pagar: { valor: "conteudo", fundo: "ouroSuave", simbolo: "◷" },
  a_receber: { valor: "conteudo", fundo: "ouroSuave", simbolo: "◷" },
  ganho: { valor: "conteudoSuave", fundo: "superficieSuave", simbolo: "✓" },
  // Ajuste: neutro e escuro (não é dinheiro que entrou nem saiu); o ± e o rótulo o distinguem do ganho apurado.
  ajuste: { valor: "conteudo", fundo: "superficie", simbolo: "±" },
};
const COR_SITUACAO: Partial<Record<SituacaoExtrato, Cor>> = { recebido: "marcaForte", pago: "perigo", a_pagar: "aviso", a_receber: "aviso", ajuste: "conteudo" };

/** Uma movimentação compacta e expansível (fechada por padrão); a ação (Pagar) abre direto, sem alternar. */
function Movimentacao({
  situacao,
  rotuloSituacao,
  titulo,
  subtitulo,
  quando,
  valor,
  detalhes,
  acao = null,
}: {
  situacao: SituacaoExtrato;
  rotuloSituacao: string | null;
  titulo: string;
  subtitulo: string;
  quando: string | null;
  valor: string;
  detalhes: LinhaDetalhe[];
  acao?: ReactNode;
}) {
  const [aberto, setAberto] = useState(false);
  const estilo = ESTILO_SITUACAO[situacao];
  const expansivel = detalhes.length > 0;
  const alternar = () => setAberto((atual) => !atual);
  return (
    <View style={estilos.movimentacao}>
      <View style={estilos.linhaMovimentacao}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: aberto }}
          accessibilityLabel={`${titulo}, ${valor}${rotuloSituacao ? `, ${rotuloSituacao}` : ""}${quando ? `, ${quando}` : ""}`}
          disabled={!expansivel}
          onPress={alternar}
          style={estilos.alternar}>
          <View style={[estilos.iconeMovimentacao, { backgroundColor: Cores[estilo.fundo] }, situacao === "ajuste" && estilos.iconeAjuste]}>
            <Texto variante="corpoForte" cor={COR_SITUACAO[situacao] ?? "conteudoSuave"}>
              {estilo.simbolo}
            </Texto>
          </View>
          <View style={estilos.flex}>
            <Texto variante="corpoForte" numberOfLines={1}>
              {titulo}
            </Texto>
            {subtitulo ? (
              <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1}>
                {subtitulo}
              </Texto>
            ) : null}
            {quando && (
              <Texto variante="mini" cor="conteudoSuave" numberOfLines={1}>
                {quando}
              </Texto>
            )}
          </View>
          <View style={estilos.valor}>
            <Texto variante="corpoForte" cor={estilo.valor} numberOfLines={1}>
              {valor}
            </Texto>
            {rotuloSituacao && (
              <Texto variante="mini" cor={COR_SITUACAO[situacao] ?? "conteudoSuave"}>
                {rotuloSituacao}
              </Texto>
            )}
          </View>
        </Pressable>
        {acao}
        {expansivel && (
          <Pressable accessibilityLabel={aberto ? "Recolher detalhes" : "Ver detalhes"} hitSlop={8} onPress={alternar} style={estilos.seta}>
            <Icone nome={aberto ? "recolher" : "expandir"} tamanho={18} cor="conteudoSuave" />
          </Pressable>
        )}
      </View>
      {aberto && (
        <View style={estilos.detalheMovimentacao}>
          {detalhes.map((detalhe) => (
            <View key={detalhe.rotulo} style={estilos.linhaDetalhe}>
              <Texto variante="pequeno" cor="conteudoSuave" style={estilos.flex}>
                {detalhe.rotulo}
              </Texto>
              <Texto variante="pequeno">{detalhe.valor}</Texto>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/* ---------- Pagar ---------- */

/**
 * PAGAR (registrar o pagamento de quem deve ao outro), como na Web: começa com o que falta pagar de atendimentos e
 * aceita parcial, nunca acima disso (o servidor confere o saldo de novo). Id da tentativa fixo enquanto aberto: duplo toque não duplica.
 */
function FormularioPagamento({ lado, conta, pendente, hoje, aoFechar, aoFeito }: { lado: LadoFinanceiroDaTela; conta: ContaDoVinculo; pendente: number; hoje: string; aoFechar: () => void; aoFeito: () => void }) {
  const [valor, setValor] = useState(() => (pendente / 100).toFixed(2).replace(".", ","));
  const [data, setData] = useState(() => dataCurta(hoje));
  const [forma, setForma] = useState<FormaAcerto>("pix");
  const [observacao, setObservacao] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [idCliente] = useState(gerarIdCliente);
  const centavos = valorDigitado(valor);
  const restante = centavos !== null ? pendente - centavos : null;

  async function enviar() {
    if (ocupado) return;
    if (!centavos) return setErro("Informe o valor, como 24,00.");
    if (centavos > pendente) return setErro(`O valor passa do saldo pendente (${formatarPrecoCentavos(pendente)}).`);
    const dataIso = dataDigitada(data);
    if (!dataIso) return setErro("Informe a data como 29/11/2026.");
    if (dataIso > hoje) return setErro("A data do pagamento não pode ser no futuro.");
    setOcupado(true);
    setErro(null);
    const resposta = await registrarAcerto(lado, conta.vinculoId, { idCliente, valorCentavos: centavos, data: dataIso, forma, ...(observacao.trim() ? { observacao: observacao.trim() } : {}) });
    setOcupado(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    aoFeito();
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={aoFechar}>
      <View style={estilos.fundoModal}>
        <ScrollView contentContainerStyle={estilos.modal} keyboardShouldPersistTaps="handled">
          <View style={estilos.linhaTitulo}>
            <Texto variante="subtitulo" style={estilos.flex}>
              Pagamento a {conta.outraParteNome}
            </Texto>
            <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={aoFechar} style={estilos.fechar}>
              <Icone nome="fechar" tamanho={20} cor="conteudo" />
            </Pressable>
          </View>
          <Texto variante="pequeno" cor="conteudoSuave">
            Saldo pendente: <Texto variante="pequenoForte">{formatarPrecoCentavos(pendente)}</Texto>
          </Texto>
          <CampoTexto rotulo="Valor (R$)" keyboardType="decimal-pad" value={valor} onChangeText={setValor} />
          {restante !== null && restante >= 0 && (
            <Texto variante="pequeno" cor="conteudoSuave">
              {restante === 0 ? "Quita o saldo pendente." : `Restará ${formatarPrecoCentavos(restante)}.`}
            </Texto>
          )}
          <Opcoes rotulo="Forma de pagamento" valor={forma} opcoes={FORMAS_ACERTO.map((opcao) => [opcao, NOME_FORMA_ACERTO[opcao]] as const)} aoMudar={setForma} />
          <CampoTexto rotulo="Data do pagamento" placeholder="29/11/2026" keyboardType="numbers-and-punctuation" value={data} onChangeText={setData} />
          <CampoTexto rotulo="Observação (opcional)" maxLength={200} value={observacao} onChangeText={setObservacao} />
          {erro && <Aviso tom="erro">{erro}</Aviso>}
          <Texto variante="pequeno" cor="conteudoSuave">
            O Jaaa não movimenta dinheiro: aqui você registra um pagamento feito por fora. {conta.outraParteNome} recebe um aviso e vê no extrato, sem precisar confirmar.
          </Texto>
          <Botao rotulo="Registrar" carregando={ocupado} onPress={() => void enviar()} />
          <Botao rotulo="Cancelar" aparencia="discreto" onPress={aoFechar} />
        </ScrollView>
      </View>
    </Modal>
  );
}

function PedidoDeCorrecao({ pedido, lado, aoMudar }: { pedido: PedidoCorrecao; lado: LadoFinanceiroDaTela; aoMudar: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  async function agir(acao: "aceitar" | "recusar" | "retirar") {
    setOcupado(true);
    const resposta = await responderCorrecao(lado, pedido.vinculoId, pedido.id, acao);
    setOcupado(false);
    if (!resposta.ok) return Alert.alert("Não foi possível concluir", resposta.mensagem);
    aoMudar();
  }
  return (
    <View style={estilos.pedido}>
      <Texto variante="pequeno">
        {textoDoPedido(pedido)}
        {motivoInformado(pedido.motivo) && <Texto variante="pequeno" cor="conteudoSuave">{` “${motivoInformado(pedido.motivo)}”`}</Texto>}
      </Texto>
      <View style={estilos.linha}>
        {pedido.podeResponder && <Botao rotulo="Aceitar" compacto disabled={ocupado} onPress={() => void agir("aceitar")} />}
        {pedido.podeResponder && <Botao rotulo="Recusar" aparencia="secundario" compacto disabled={ocupado} onPress={() => void agir("recusar")} />}
        {pedido.podeRetirar && <Botao rotulo="Retirar pedido" aparencia="secundario" compacto disabled={ocupado} onPress={() => void agir("retirar")} />}
      </View>
    </View>
  );
}

/**
 * AJUSTE FINANCEIRO (só a empresa), como na Web: profissional pesquisado por nome ou @usuario só entre os vinculados
 * (sugestões enquanto digita, sem lista suspensa), valor e Reduzir/Aumentar na mesma linha, motivo opcional com
 * contador. Sem comissão, remuneração, saldo ou prévia: os limites quem confere é o servidor. Vale na hora.
 */
function FormularioAjuste({ lado, contas, inicial, aoFechar, aoFeito }: { lado: LadoFinanceiroDaTela; contas: readonly ContaDaBusca[]; inicial: ContaDaBusca | null; aoFechar: () => void; aoFeito: () => void }) {
  const [escolhido, setEscolhido] = useState<ContaDaBusca | null>(inicial);
  const [termo, setTermo] = useState(inicial?.outraParteNome ?? "");
  const [sentido, setSentido] = useState<SentidoAjuste>("reduzir");
  const [valor, setValor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [idCliente] = useState(gerarIdCliente);

  const sugestoes = escolhido ? [] : profissionaisDaBusca(contas, termo);
  const { centavos } = valorDoCampo(valor);
  const erroValor = erroDoValorDoAjuste(centavos);
  const erroMotivo = erroDoMotivo(motivo);
  const pronto = Boolean(escolhido) && !erroValor && !erroMotivo;

  async function enviar() {
    if (ocupado || !pronto || !escolhido || !centavos) return;
    setOcupado(true);
    setErro(null);
    const resposta = await registrarAjusteDaConta(lado, escolhido.vinculoId, { idCliente, valorCentavos: centavos, sentido, ...(motivo.trim() ? { motivo: motivo.trim() } : {}) });
    setOcupado(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    aoFeito();
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={aoFechar}>
      <Pressable style={estilos.fundoFolha} onPress={aoFechar}>
        <Pressable style={estilos.folhaAjuste} onPress={() => undefined}>
          <ScrollView contentContainerStyle={estilos.formularioAjuste} keyboardShouldPersistTaps="handled">
            <View style={estilos.linhaTitulo}>
              <Texto variante="subtitulo" style={estilos.flex} numberOfLines={1}>
                Ajuste financeiro
              </Texto>
              <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={aoFechar} style={estilos.fechar}>
                <Icone nome="fechar" tamanho={20} cor="conteudo" />
              </Pressable>
            </View>
            <View style={estilos.grupoMotivo}>
              <Texto variante="corpoMedio">Profissional</Texto>
              <TextInput
                accessibilityLabel="Profissional"
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="@usuário ou nome"
                placeholderTextColor="#A2AAAB"
                value={termo}
                onChangeText={(texto) => {
                  setTermo(texto);
                  setEscolhido(null);
                }}
                style={estilos.campo}
              />
              {escolhido && (
                <Texto variante="mini" cor="conteudoSuave" numberOfLines={1}>
                  @{escolhido.outraParteUsuario}
                </Texto>
              )}
              {!escolhido && termo.trim() !== "" && (
                <View accessibilityLabel="Profissionais vinculados" style={estilos.sugestoes}>
                  {sugestoes.length === 0 && (
                    <Texto variante="pequeno" cor="conteudoSuave" style={estilos.sugestao}>
                      Nenhum profissional vinculado com “{termo.trim()}”.
                    </Texto>
                  )}
                  {sugestoes.map((conta) => (
                    <Pressable
                      key={conta.vinculoId}
                      accessibilityRole="button"
                      accessibilityLabel={`${conta.outraParteNome}, @${conta.outraParteUsuario}`}
                      onPress={() => {
                        setEscolhido(conta);
                        setTermo(conta.outraParteNome);
                        setErro(null);
                      }}
                      style={estilos.sugestao}>
                      <Texto variante="pequenoForte" numberOfLines={1}>
                        {conta.outraParteNome}
                      </Texto>
                      <Texto variante="mini" cor="conteudoSuave" numberOfLines={1}>
                        @{conta.outraParteUsuario}
                      </Texto>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
            <View style={estilos.linhaValorTipo}>
              <View style={estilos.colunaValor}>
                <Texto variante="corpoMedio">Valor (R$)</Texto>
                <TextInput
                  accessibilityLabel="Valor (R$)"
                  keyboardType="decimal-pad"
                  placeholder="0,00"
                  placeholderTextColor="#A2AAAB"
                  value={valor}
                  onChangeText={(texto) => setValor(valorDoCampo(texto).texto)}
                  onBlur={() => setValor(formatarCampoDeValor(centavos))}
                  style={[estilos.campo, estilos.campoValor, valor !== "" && erroValor ? estilos.campoErro : null]}
                />
              </View>
              <View style={estilos.colunaTipo}>
                <Texto variante="corpoMedio">Ajuste</Texto>
                <View accessibilityRole="radiogroup" style={estilos.segmentado}>
                  {(["reduzir", "aumentar"] as const).map((id) => (
                    <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: sentido === id }} onPress={() => setSentido(id)} style={[estilos.segmento, sentido === id && estilos.segmentoAtivo]}>
                      <Texto variante="pequenoForte" cor={sentido === id ? "conteudo" : "conteudoSuave"} numberOfLines={1}>
                        {id === "reduzir" ? "Reduzir" : "Aumentar"}
                      </Texto>
                    </Pressable>
                  ))}
                </View>
              </View>
            </View>
            {valor !== "" && erroValor && (
              <Texto variante="pequenoMedio" cor="perigo" accessibilityRole="alert">
                {erroValor}
              </Texto>
            )}
            <View style={estilos.grupoMotivo}>
              <Texto variante="corpoMedio">Motivo (opcional)</Texto>
              <TextInput
                accessibilityLabel="Motivo (opcional)"
                maxLength={MAXIMO_MOTIVO_AJUSTE}
                multiline={false}
                returnKeyType="done"
                value={motivo}
                onChangeText={(texto) => setMotivo(motivoDoCampo(texto))}
                style={estilos.campo}
              />
              <View style={estilos.linhaContador}>
                <Texto variante="mini" cor="perigo" style={estilos.flex}>
                  {erroMotivo ?? ""}
                </Texto>
                <Texto variante="mini" cor="conteudoSuave" accessibilityLiveRegion="polite">
                  {textoDosRestantes(motivo)}
                </Texto>
              </View>
            </View>
            {erro && <Aviso tom="erro">{erro}</Aviso>}
            <View style={estilos.acoesAjuste}>
              <Botao rotulo="Cancelar" aparencia="discreto" compacto onPress={aoFechar} />
              <Botao rotulo="Registrar" compacto disabled={!pronto} carregando={ocupado} onPress={() => void enviar()} />
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const estilos = StyleSheet.create({
  bloco: { gap: Espaco.dois },
  coluna: { gap: Espaco.quatro },
  flex: { flex: 1, minWidth: 0 },
  flexTexto: { flexShrink: 1 },
  linha: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  controles: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois, justifyContent: "flex-end" },
  controle: { alignItems: "center", backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, flexDirection: "row", gap: Espaco.um, minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres },
  controleVinculo: { flexShrink: 1, maxWidth: 180 },
  desabilitado: { opacity: 0.5 },
  faixa: { borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth, borderTopColor: Cores.borda, borderTopWidth: StyleSheet.hairlineWidth, overflow: "hidden", paddingVertical: Espaco.dois },
  // Separadores verticais finos: cada indicador tem a borda à esquerda, e a primeira coluna fica escondida.
  faixaInterna: { flexDirection: "row", flexWrap: "wrap", marginLeft: -1, rowGap: Espaco.dois },
  indicador: { borderLeftColor: Cores.borda, borderLeftWidth: 1, gap: 2, paddingHorizontal: Espaco.tres, width: "33.333%" },
  rotuloIndicador: { alignItems: "center", flexDirection: "row", gap: 3 },
  indicadorMetade: { width: "50%" },
  cabecalhoExtrato: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  filtros: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.um },
  filtro: { alignItems: "center", borderRadius: 999, justifyContent: "center", minHeight: 36, paddingHorizontal: Espaco.tres },
  filtroAtivo: { backgroundColor: Cores.marcaSuave },
  vazio: { borderColor: Cores.borda, borderRadius: Raio.bloco, borderStyle: "dashed", borderWidth: 1, padding: Espaco.tres },
  extrato: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.bloco, borderWidth: 1, overflow: "hidden" },
  movimentacao: { borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth },
  linhaMovimentacao: { alignItems: "center", flexDirection: "row", gap: Espaco.dois, paddingRight: Espaco.dois },
  alternar: { alignItems: "center", flex: 1, flexDirection: "row", gap: Espaco.dois, minWidth: 0, paddingLeft: Espaco.tres, paddingVertical: Espaco.dois },
  iconeMovimentacao: { alignItems: "center", alignSelf: "flex-start", borderRadius: 16, height: 32, justifyContent: "center", width: 32 },
  iconeAjuste: { borderColor: Cores.borda, borderWidth: 1 },
  valor: { alignItems: "flex-end", flexShrink: 0 },
  pagar: { alignItems: "center", backgroundColor: Cores.marca, borderRadius: Raio.compacto, height: 32, justifyContent: "center", paddingHorizontal: Espaco.tres },
  seta: { alignItems: "center", height: 32, justifyContent: "center", width: 24 },
  detalheMovimentacao: { backgroundColor: Cores.superficieSuave, gap: Espaco.um, paddingBottom: Espaco.dois, paddingLeft: 52, paddingRight: Espaco.tres, paddingTop: Espaco.dois },
  linhaDetalhe: { alignItems: "baseline", flexDirection: "row", gap: Espaco.tres },
  pedido: { backgroundColor: Cores.superficieSuave, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, gap: Espaco.dois, padding: Espaco.tres },
  fundoFolha: { backgroundColor: "rgba(0,0,0,0.35)", flex: 1, justifyContent: "flex-end" },
  folha: { backgroundColor: Cores.superficie, borderTopLeftRadius: Raio.bloco, borderTopRightRadius: Raio.bloco, maxHeight: "85%", padding: Espaco.quatro },
  opcao: { alignItems: "center", flexDirection: "row", gap: Espaco.dois, minHeight: ALTURA_TOQUE },
  fundoModal: { backgroundColor: "rgba(0,0,0,0.35)", flex: 1, justifyContent: "center", padding: Espaco.quatro },
  modal: { backgroundColor: Cores.superficie, borderRadius: Raio.bloco, gap: Espaco.tres, padding: Espaco.quatro },
  linhaTitulo: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  fechar: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  folhaAjuste: { backgroundColor: Cores.superficie, borderTopLeftRadius: Raio.bloco, borderTopRightRadius: Raio.bloco, maxHeight: "92%" },
  formularioAjuste: { gap: Espaco.tres, paddingBottom: Espaco.quatro, paddingHorizontal: Espaco.quatro, paddingTop: Espaco.tres },
  sugestoes: { borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, overflow: "hidden" },
  sugestao: { borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres, paddingVertical: Espaco.um },
  linhaValorTipo: { alignItems: "flex-start", flexDirection: "row", gap: Espaco.tres },
  colunaValor: { gap: 6, width: 104 },
  colunaTipo: { flex: 1, gap: 6, minWidth: 0 },
  campo: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, color: Cores.conteudo, fontSize: 16, minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres, paddingVertical: 0 },
  campoValor: { textAlign: "right" },
  campoErro: { borderColor: Cores.perigo },
  segmentado: { backgroundColor: Cores.superficieSuave, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, flexDirection: "row", minHeight: ALTURA_TOQUE, padding: 2 },
  segmento: { alignItems: "center", borderRadius: Raio.compacto - 2, flex: 1, justifyContent: "center", minWidth: 0, paddingHorizontal: Espaco.um },
  segmentoAtivo: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderWidth: 1 },
  grupoMotivo: { gap: 6 },
  linhaContador: { flexDirection: "row", gap: Espaco.dois },
  acoesAjuste: { flexDirection: "row", gap: Espaco.dois, justifyContent: "flex-end" },
});
