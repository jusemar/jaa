import { FORMAS_ACERTO, NOME_FORMA_ACERTO, NOME_FORMA_PAGAMENTO_CLIENTE, NOME_RECEBEDOR, NOME_TIPO_LANCAMENTO, type ContaDoVinculo, type DemonstrativoFinanceiro, type FiltroLancamento, type FormaAcerto, type LadoFinanceiro, type LancamentoFinanceiro, type PedidoCorrecao, type PeriodicidadeAcerto } from "@jaa/contratos";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Linking, Pressable, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Aviso, Carregando, Cartao, EstadoVazio, Selo } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { URL_API } from "@/lib/configuracao";
import { gerarIdCliente } from "@/lib/id-cliente";
import { buscarDemonstrativo, buscarLancamentos, linkDoDemonstrativo, listarPedidosCorrecao, registrarAcerto, registrarAjuste, registrarEstorno, responderCorrecao, solicitarCorrecao, type LadoFinanceiroDaTela } from "../lib/api-financeiro";
import { dataCurta, opcoesDePeriodo, textoDaRegra, textoDoEfeito, textoDoPedido, tituloDoLancamento, valorDigitado } from "../lib/financeiro";
import { Opcoes } from "./secao-financeira-da-proposta";

type Formulario = { tipo: "acerto"; conta: ContaDoVinculo } | { tipo: "ajuste"; conta: ContaDoVinculo } | { tipo: "estorno"; lancamento: LancamentoFinanceiro; pedirAceite: boolean } | null;

const OUTRO: Record<LadoFinanceiro, LadoFinanceiro> = { empresa: "profissional", profissional: "empresa" };
const DATA = /^\d{4}-\d{2}-\d{2}$/;

/** A CONTA entre empresa e profissional (a mesma da Web): controle de obrigações, sem dinheiro passando pelo Jaaa. */
export function AreaFinanceiro({ lado }: { lado: LadoFinanceiroDaTela }) {
  const [periodo, setPeriodo] = useState<{ de?: string; ate?: string }>({});
  const [vinculoId, setVinculoId] = useState("");
  const [demonstrativo, setDemonstrativo] = useState<DemonstrativoFinanceiro | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<FiltroLancamento | null>(null);
  const [lancamentos, setLancamentos] = useState<LancamentoFinanceiro[] | null>(null);
  const [pagina, setPagina] = useState(0);
  const [temMais, setTemMais] = useState(false);
  const [formulario, setFormulario] = useState<Formulario>(null);
  const [gerando, setGerando] = useState(false);
  const [versao, setVersao] = useState(0);
  const [pedidos, setPedidos] = useState<PedidoCorrecao[]>([]);
  const chaveLado = lado.lado === "empresa" ? lado.empresaId : "profissional";

  const consulta = useMemo(() => ({ ...(periodo.de ? { de: periodo.de } : {}), ...(periodo.ate ? { ate: periodo.ate } : {}), ...(vinculoId ? { vinculoId } : {}) }), [periodo, vinculoId]);

  useEffect(() => {
    let ativo = true;
    void buscarDemonstrativo(lado, consulta).then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) {
        setDemonstrativo(resposta.dados);
        setErro(null);
      } else setErro(resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
    // O lado é recriado a cada render de quem chama; o que importa é a chave dele.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveLado, consulta, versao]);

  useEffect(() => {
    let ativo = true;
    void buscarLancamentos(lado, { ...consulta, ...(filtro ? { tipo: filtro } : {}), pagina }).then((resposta) => {
      if (!ativo || !resposta.ok) return;
      setLancamentos((atuais) => (pagina === 0 ? resposta.dados.itens : [...(atuais ?? []), ...resposta.dados.itens]));
      setTemMais(resposta.dados.temMais);
    });
    return () => {
      ativo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveLado, consulta, filtro, pagina, versao]);

  useEffect(() => {
    let ativo = true;
    void listarPedidosCorrecao(lado).then((resposta) => {
      if (ativo && resposta.ok) setPedidos(resposta.dados.itens);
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

  function filtrar(novo: FiltroLancamento | null) {
    setPagina(0);
    setFiltro((atual) => (atual === novo ? null : novo));
  }

  if (erro && !demonstrativo) return <Aviso tom="erro">{erro}</Aviso>;
  if (!demonstrativo) return <Carregando texto="Carregando financeiro…" />;
  const { totais, vinculos, hoje, de, ate } = demonstrativo;
  if (vinculos.length === 0) return <EstadoVazio titulo="Nada por aqui ainda" descricao="A conta aparece quando houver um vínculo ativo entre empresa e profissional." />;
  const periodicidades = vinculos.map((conta) => conta.periodicidade).filter((valor): valor is PeriodicidadeAcerto => Boolean(valor));
  const contaUnica = vinculoId ? vinculos.find((conta) => conta.vinculoId === vinculoId) : vinculos.length === 1 ? vinculos[0] : undefined;
  const pendente = totais.aReceberCentavos + totais.aPagarCentavos;
  const linha = (rotulo: string, valor: string, alvo: FiltroLancamento) => <Linha key={rotulo} rotulo={rotulo} valor={valor} ativo={filtro === alvo} aoTocar={() => filtrar(alvo)} />;

  async function gerarPdf() {
    setGerando(true);
    const resposta = await linkDoDemonstrativo(lado, { de, ate, ...(vinculoId ? { vinculoId } : {}) });
    setGerando(false);
    if (!resposta.ok) return Alert.alert("Não foi possível gerar o PDF", resposta.mensagem);
    await Linking.openURL(`${URL_API}${resposta.dados.caminho}`).catch(() => Alert.alert("Não foi possível abrir o PDF"));
  }

  return (
    <View style={estilos.coluna}>
      <View style={estilos.linha}>
        <Cartao style={estilos.saldo}>
          <Texto variante="pequeno" cor="conteudoSuave">
            Você tem a receber
          </Texto>
          <Texto variante="corpoForte" cor="marca">
            {formatarPrecoCentavos(totais.saldoTotal.aReceberCentavos)}
          </Texto>
        </Cartao>
        <Cartao style={estilos.saldo}>
          <Texto variante="pequeno" cor="conteudoSuave">
            Você tem a pagar
          </Texto>
          <Texto variante="corpoForte">{formatarPrecoCentavos(totais.saldoTotal.aPagarCentavos)}</Texto>
        </Cartao>
      </View>
      <Texto variante="pequeno" cor="conteudoSuave">
        Saldo de hoje, somando todos os períodos. Controle entre as partes: nenhum valor é movimentado pelo Jaaa.
      </Texto>

      {pedidos.map((pedido) => (
        <PedidoDeCorrecao key={pedido.id} pedido={pedido} lado={lado} aoMudar={recarregar} />
      ))}

      <View style={estilos.linha}>
        {opcoesDePeriodo(hoje, periodicidades).map((opcao) => {
          const ativa = opcao.de === de && opcao.ate === ate;
          return (
            <Pressable
              key={opcao.id}
              accessibilityRole="button"
              accessibilityState={{ selected: ativa }}
              onPress={() => {
                setPagina(0);
                setPeriodo({ de: opcao.de, ate: opcao.ate });
              }}
              style={[estilos.chip, ativa && estilos.chipAtivo]}>
              <Texto variante="pequeno" cor={ativa ? "marcaConteudo" : "conteudo"}>
                {opcao.rotulo}
              </Texto>
            </Pressable>
          );
        })}
      </View>
      {erro && <Aviso tom="erro">{erro}</Aviso>}

      <Cartao style={estilos.bloco}>
        <Texto variante="corpoForte">
          {dataCurta(de)} a {dataCurta(ate)}
        </Texto>
        {linha("Atendimentos concluídos", String(totais.atendimentos), "atendimento")}
        {linha("Valor bruto", formatarPrecoCentavos(totais.brutoCentavos), "atendimento")}
        {linha("Descontos", formatarPrecoCentavos(totais.descontosCentavos), "atendimento")}
        {linha("Comissão da empresa", formatarPrecoCentavos(totais.comissaoCentavos), "atendimento")}
        {linha("Líquido do profissional", formatarPrecoCentavos(totais.liquidoProfissionalCentavos), "atendimento")}
        {linha("A empresa recebeu", formatarPrecoCentavos(totais.recebidoEmpresaCentavos), "atendimento")}
        {linha("O profissional recebeu", formatarPrecoCentavos(totais.recebidoProfissionalCentavos), "atendimento")}
        {linha("Já acertado", formatarPrecoCentavos(totais.acertadoCentavos), "acerto")}
        {totais.ajustesCentavos !== 0 && linha("Ajustes e estornos", `${totais.ajustesCentavos > 0 ? "+ " : "- "}${formatarPrecoCentavos(Math.abs(totais.ajustesCentavos))}`, "ajuste")}
        <View style={estilos.total}>
          <Texto variante="corpoForte">{totais.aPagarCentavos > totais.aReceberCentavos ? "Pendente a pagar" : totais.aReceberCentavos > 0 ? "Pendente a receber" : "Pendente"}</Texto>
          <Texto variante="corpoForte">{formatarPrecoCentavos(pendente)}</Texto>
        </View>
        <Botao rotulo="Gerar PDF" aparencia="secundario" carregando={gerando} onPress={() => void gerarPdf()} />
      </Cartao>

      {vinculos.length > 1 && (
        <View style={estilos.bloco}>
          <Pressable accessibilityRole="button" onPress={() => { setPagina(0); setVinculoId(""); }} style={[estilos.conta, !vinculoId && estilos.contaAtiva]}>
            <Texto variante="corpoMedio">Todos</Texto>
          </Pressable>
          {vinculos.map((conta) => (
            <Pressable key={conta.vinculoId} accessibilityRole="button" onPress={() => { setPagina(0); setVinculoId(conta.vinculoId); }} style={[estilos.conta, vinculoId === conta.vinculoId && estilos.contaAtiva]}>
              <Texto style={estilos.flex}>
                {conta.outraParteNome}
                {conta.status === "encerrado" ? " (encerrado)" : ""}
              </Texto>
              <SaldoDaConta conta={conta} />
            </Pressable>
          ))}
        </View>
      )}

      {contaUnica && (
        <Cartao style={estilos.bloco}>
          <View style={estilos.total}>
            <Texto variante="corpoForte" style={estilos.flex}>
              {contaUnica.outraParteNome}
            </Texto>
            <SaldoDaConta conta={contaUnica} />
          </View>
          {contaUnica.status === "encerrado" && <Texto cor="conteudoSuave">Vínculo encerrado. O histórico e o saldo continuam aqui, e os acertos seguem possíveis.</Texto>}
          {!contaUnica.condicoesCombinadas && <Aviso tom="informacao">Comissão e recebimento ainda não foram combinados neste vínculo. Atendimentos concluídos sem isso não entram na conta: combine numa nova proposta.</Aviso>}
          <View style={estilos.linha}>
            <Botao rotulo="Registrar acerto" compacto onPress={() => setFormulario({ tipo: "acerto", conta: contaUnica })} />
            <Botao rotulo="Ajuste" aparencia="secundario" compacto onPress={() => setFormulario({ tipo: "ajuste", conta: contaUnica })} />
          </View>
        </Cartao>
      )}

      {formulario && (
        <FormularioFinanceiro
          lado={lado}
          formulario={formulario}
          hoje={hoje}
          meuLado={demonstrativo.lado}
          aoFechar={() => setFormulario(null)}
          aoFeito={() => {
            setFormulario(null);
            // O que acabou de ser registrado precisa aparecer na lista, seja qual for o filtro.
            setFiltro(null);
            recarregar();
          }}
        />
      )}

      <View style={estilos.total}>
        <Texto variante="corpoForte">{filtro ? `Lançamentos: ${NOME_TIPO_LANCAMENTO[filtro]}` : "Lançamentos"}</Texto>
        {filtro && <Botao rotulo="Ver todos" aparencia="discreto" compacto onPress={() => filtrar(null)} />}
      </View>
      {!lancamentos && <Carregando />}
      {lancamentos?.length === 0 && <Texto cor="conteudoSuave">Nenhum lançamento neste período.</Texto>}
      {lancamentos?.map((item) => <ItemLancamento key={item.id} item={item} aoEstornar={(pedirAceite) => setFormulario({ tipo: "estorno", lancamento: item, pedirAceite })} />)}
      {temMais && <Botao rotulo="Ver mais" aparencia="secundario" onPress={() => setPagina((atual) => atual + 1)} />}
    </View>
  );
}

function SaldoDaConta({ conta }: { conta: ContaDoVinculo }) {
  const { aReceberCentavos, aPagarCentavos } = conta.totais.saldoTotal;
  if (aReceberCentavos > 0) return <Texto variante="corpoMedio" cor="marca">{`Receber ${formatarPrecoCentavos(aReceberCentavos)}`}</Texto>;
  if (aPagarCentavos > 0) return <Texto variante="corpoMedio">{`Pagar ${formatarPrecoCentavos(aPagarCentavos)}`}</Texto>;
  return <Texto cor="conteudoSuave">Em dia</Texto>;
}

function Linha({ rotulo, valor, ativo, aoTocar }: { rotulo: string; valor: string; ativo: boolean; aoTocar: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: ativo }} accessibilityLabel={`${rotulo}: ${valor}`} onPress={aoTocar} style={estilos.linhaTotal}>
      <Texto cor="conteudoSuave" style={estilos.flex}>
        {rotulo}
      </Texto>
      <Texto variante="corpoMedio">{valor}</Texto>
    </Pressable>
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
      <Texto>{textoDoPedido(pedido)}</Texto>
      <Texto variante="pequeno" cor="conteudoSuave">{`Motivo: ${pedido.motivo}`}</Texto>
      <View style={estilos.linha}>
        {pedido.podeResponder && <Botao rotulo="Aceitar" compacto disabled={ocupado} onPress={() => void agir("aceitar")} />}
        {pedido.podeResponder && <Botao rotulo="Recusar" aparencia="secundario" compacto disabled={ocupado} onPress={() => void agir("recusar")} />}
        {pedido.podeRetirar && <Botao rotulo="Retirar pedido" aparencia="secundario" compacto disabled={ocupado} onPress={() => void agir("retirar")} />}
      </View>
    </View>
  );
}

function ItemLancamento({ item, aoEstornar }: { item: LancamentoFinanceiro; aoEstornar: (pedirAceite: boolean) => void }) {
  const [aberto, setAberto] = useState(false);
  const efeito = textoDoEfeito(item);
  const { atendimento } = item;
  return (
    <Cartao style={estilos.bloco}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: aberto }} onPress={() => setAberto((atual) => !atual)} style={estilos.bloco}>
        <Texto variante="corpoMedio">{tituloDoLancamento(item)}</Texto>
        <Texto variante="pequeno" cor="conteudoSuave">
          {dataCurta(item.data)} · {item.outraParteNome}
        </Texto>
        <Texto variante="corpoMedio" cor={efeito.tom === "receber" ? "marca" : "conteudo"}>
          {efeito.texto}
        </Texto>
      </Pressable>
      {item.estornadoCentavos > 0 && <Selo rotulo={`Estornado: ${formatarPrecoCentavos(item.estornadoCentavos)}`} tom="atencao" />}
      {aberto && (
        <View style={estilos.bloco}>
          {atendimento?.itens.map((servico) => (
            <Texto key={`${servico.tipo}-${servico.nome}`} variante="pequeno">
              {servico.nome}: {formatarPrecoCentavos(servico.cobradoCentavos)} · comissão {textoDaRegra(servico.regra)} = {formatarPrecoCentavos(servico.comissaoCentavos)}
            </Texto>
          ))}
          {atendimento && atendimento.descontoCentavos > 0 && <Texto variante="pequeno" cor="conteudoSuave">{`Desconto: ${formatarPrecoCentavos(atendimento.descontoCentavos)}`}</Texto>}
          {atendimento && (
            <Texto variante="pequeno" cor="conteudoSuave">
              {NOME_RECEBEDOR[atendimento.recebedor]}
              {atendimento.formaPagamento ? ` · ${NOME_FORMA_PAGAMENTO_CLIENTE[atendimento.formaPagamento]}` : ""} · Condições versão {atendimento.versaoCondicoes}
            </Texto>
          )}
          {item.forma && <Texto variante="pequeno" cor="conteudoSuave">{`Forma: ${NOME_FORMA_ACERTO[item.forma]}`}</Texto>}
          {item.motivo && <Texto variante="pequeno">{`Motivo: ${item.motivo}`}</Texto>}
          {item.observacao && <Texto variante="pequeno">{`Observação: ${item.observacao}`}</Texto>}
          <Texto variante="pequeno" cor="conteudoSuave">
            Registrado {item.autor === "empresa" ? "pela empresa" : "pelo profissional"} em {new Date(item.em).toLocaleString("pt-BR")}
          </Texto>
          {item.aceitoPor && <Texto variante="pequeno" cor="conteudoSuave">{`Com o aceite ${item.aceitoPor === "empresa" ? "da empresa" : "do profissional"}`}</Texto>}
          {item.podeEstornar && <Botao rotulo="Estornar" aparencia="discreto" compacto onPress={() => aoEstornar(false)} />}
          {item.podePedirEstorno && <Botao rotulo="Pedir estorno" aparencia="discreto" compacto onPress={() => aoEstornar(true)} />}
        </View>
      )}
    </Cartao>
  );
}

function FormularioFinanceiro({ lado, formulario, hoje, meuLado, aoFechar, aoFeito }: { lado: LadoFinanceiroDaTela; formulario: NonNullable<Formulario>; hoje: string; meuLado: LadoFinanceiro; aoFechar: () => void; aoFeito: () => void }) {
  const [valor, setValor] = useState("");
  const [data, setData] = useState(hoje);
  const [forma, setForma] = useState<FormaAcerto>("pix");
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Fixo enquanto o formulário está aberto: reenviar é a MESMA tentativa e o servidor não duplica.
  const [idCliente] = useState(gerarIdCliente);
  const saldo = formulario.tipo === "estorno" ? null : formulario.conta.totais.saldoTotal;
  const [aMeuFavor, setAMeuFavor] = useState(false);
  const pedeAceite = formulario.tipo === "ajuste" ? aMeuFavor : formulario.tipo === "estorno" && formulario.pedirAceite;
  const aFavor = OUTRO[meuLado];

  async function enviar() {
    const centavos = valor.trim() ? valorDigitado(valor) : null;
    if (formulario.tipo !== "estorno" && !centavos) return setErro("Informe um valor, como 800,00.");
    if (formulario.tipo === "estorno" && valor.trim() && !centavos) return setErro("Informe um valor, como 20,00, ou deixe em branco para estornar tudo.");
    if (formulario.tipo !== "acerto" && texto.trim().length < 3) return setErro("Informe o motivo.");
    if (formulario.tipo === "acerto" && !DATA.test(data)) return setErro("Informe a data como AAAA-MM-DD.");
    setOcupado(true);
    setErro(null);
    const resposta = pedeAceite
      ? await solicitarCorrecao(
          lado,
          formulario.tipo === "estorno" ? formulario.lancamento.vinculoId : formulario.tipo === "ajuste" ? formulario.conta.vinculoId : "",
          formulario.tipo === "estorno" ? { tipo: "estorno", idCliente, originalId: formulario.lancamento.id, ...(centavos ? { valorCentavos: centavos } : {}), motivo: texto.trim() } : { tipo: "ajuste", idCliente, valorCentavos: centavos ?? 0, motivo: texto.trim() },
        )
      : formulario.tipo === "acerto"
        ? await registrarAcerto(lado, formulario.conta.vinculoId, { idCliente, valorCentavos: centavos ?? 0, data, forma, ...(texto.trim() ? { observacao: texto.trim() } : {}) })
        : formulario.tipo === "ajuste"
          ? await registrarAjuste(lado, formulario.conta.vinculoId, { idCliente, valorCentavos: centavos ?? 0, aFavorDe: aFavor, motivo: texto.trim() })
          : await registrarEstorno(lado, formulario.lancamento.vinculoId, formulario.lancamento.id, { idCliente, ...(centavos ? { valorCentavos: centavos } : {}), motivo: texto.trim() });
    setOcupado(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    aoFeito();
  }

  return (
    <Cartao style={estilos.bloco}>
      <Texto variante="corpoForte">{formulario.tipo === "acerto" ? "Registrar acerto feito fora do Jaaa" : formulario.tipo === "ajuste" ? "Ajuste na conta" : formulario.pedirAceite ? "Pedir estorno" : "Estornar lançamento"}</Texto>
      {formulario.tipo === "acerto" && saldo && <Texto variante="pequeno" cor="conteudoSuave">{`Saldo pendente: ${formatarPrecoCentavos(saldo.aReceberCentavos + saldo.aPagarCentavos)}. Pode ser um valor parcial.`}</Texto>}
      {formulario.tipo === "ajuste" && (
        <Opcoes
          rotulo="A favor de"
          valor={aMeuFavor ? "meu" : "outro"}
          opcoes={[
            ["outro", aFavor === "empresa" ? "A empresa" : "O profissional"],
            ["meu", `${meuLado === "empresa" ? "A empresa" : "O profissional"} (pede aceite)`],
          ]}
          aoMudar={(valorEscolhido) => setAMeuFavor(valorEscolhido === "meu")}
        />
      )}
      {formulario.tipo === "estorno" && <Texto variante="pequeno" cor="conteudoSuave">O lançamento original continua no histórico. Em branco, estorna o valor restante.</Texto>}
      <CampoTexto rotulo={formulario.tipo === "estorno" ? "Valor (opcional)" : "Valor (R$)"} keyboardType="decimal-pad" value={valor} onChangeText={setValor} />
      {formulario.tipo === "acerto" && (
        <>
          <CampoTexto rotulo="Data (AAAA-MM-DD)" value={data} onChangeText={setData} />
          <Opcoes rotulo="Forma" valor={forma} opcoes={FORMAS_ACERTO.map((opcao) => [opcao, NOME_FORMA_ACERTO[opcao]] as const)} aoMudar={setForma} />
        </>
      )}
      <CampoTexto rotulo={formulario.tipo === "acerto" ? "Observação (opcional)" : "Motivo"} maxLength={200} value={texto} onChangeText={setTexto} />
      {pedeAceite && <Texto variante="pequeno" cor="conteudoSuave">Esta correção favorece você: só vale depois que a outra parte aceitar.</Texto>}
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <Botao rotulo={pedeAceite ? "Enviar pedido" : "Registrar"} carregando={ocupado} onPress={() => void enviar()} />
      <Botao rotulo="Cancelar" aparencia="discreto" onPress={aoFechar} />
    </Cartao>
  );
}

const estilos = StyleSheet.create({
  bloco: { gap: Espaco.um },
  chip: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres },
  chipAtivo: { backgroundColor: Cores.marca, borderColor: Cores.marca },
  coluna: { gap: Espaco.tres },
  conta: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, flexDirection: "row", gap: Espaco.dois, minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres, paddingVertical: Espaco.dois },
  contaAtiva: { borderColor: Cores.marca },
  flex: { flex: 1 },
  linha: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  linhaTotal: { alignItems: "center", flexDirection: "row", gap: Espaco.dois, minHeight: ALTURA_TOQUE },
  pedido: { backgroundColor: Cores.marcaSuave, borderColor: Cores.marca, borderRadius: Raio.compacto, borderWidth: 1, gap: Espaco.dois, padding: Espaco.tres },
  saldo: { flexBasis: 140, flexGrow: 1, gap: Espaco.um },
  total: { alignItems: "center", flexDirection: "row", gap: Espaco.dois, justifyContent: "space-between" },
});
