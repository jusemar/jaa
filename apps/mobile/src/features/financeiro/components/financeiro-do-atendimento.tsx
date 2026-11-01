import { FORMAS_PAGAMENTO_CLIENTE, NOME_FORMA_PAGAMENTO_CLIENTE, NOME_RECEBEDOR, type Agendamento, type DetalheAgendamento, type FormaPagamentoCliente, type PapelNoAgendamento, type SnapshotFinanceiro } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Aviso } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { formatarPrecoCentavos, interpretarPrecoDigitado } from "@/features/produtos/lib/precos";
import type { RespostaApi } from "@/lib/api";
import { gerarIdCliente } from "@/lib/id-cliente";
import { agirNoDesconto, concederDesconto, financeiroDoAgendamento } from "../lib/api-financeiro";
import { percentualParaPontosBase, textoDaRegra, textoDoPercentual } from "../lib/financeiro";

type Resposta = RespostaApi<DetalheAgendamento>;
type Porta = "agenda" | "equipe";

const OUTRO_LADO = { empresa: "o profissional", profissional: "a empresa" } as const;

function LinhaValor({ rotulo, valor, forte }: { rotulo: string; valor: string; forte?: boolean }) {
  return (
    <View style={estilos.linhaValor}>
      <Texto variante={forte ? "corpoForte" : "pequeno"} cor={forte ? "conteudo" : "conteudoSuave"}>
        {rotulo}
      </Texto>
      <Texto variante={forte ? "corpoForte" : "pequeno"}>{valor}</Texto>
    </View>
  );
}

/** O dinheiro dentro do atendimento (o mesmo da Web): para o cliente, só o que ele paga; para quem administra, a conta inteira. */
export function FinanceiroDoAtendimento({ porta, papel, agendamento, ocupado, executar }: { porta: Porta; papel: PapelNoAgendamento; agendamento: Agendamento; ocupado: boolean; executar: (promessa: Promise<Resposta>) => void | Promise<void> }) {
  const operacao = agendamento.operacao;
  const [snapshot, setSnapshot] = useState<SnapshotFinanceiro | null>(null);
  const concluido = operacao?.etapa === "concluido";
  const quemAdministra = papel !== "cliente";

  useEffect(() => {
    if (!concluido || !quemAdministra) return;
    let ativo = true;
    void financeiroDoAgendamento(porta, agendamento.id).then((resposta) => {
      if (ativo && resposta.ok) setSnapshot(resposta.dados.snapshot);
    });
    return () => {
      ativo = false;
    };
  }, [concluido, quemAdministra, porta, agendamento.id]);

  if (!operacao) return null;
  const desconto = operacao.financeiro?.desconto ?? null;
  const pendente = desconto?.situacao === "pendente" ? desconto : null;

  return (
    <>
      {((operacao.descontoCentavos ?? 0) > 0 || operacao.pagamentoRegistrado === true) && !snapshot && (
        <View>
          {(operacao.descontoCentavos ?? 0) > 0 && <LinhaValor rotulo="Valor original" valor={formatarPrecoCentavos(operacao.totalCentavos)} />}
          {(operacao.descontoCentavos ?? 0) > 0 && <LinhaValor rotulo="Desconto" valor={`- ${formatarPrecoCentavos(operacao.descontoCentavos ?? 0)}`} />}
          <LinhaValor rotulo={operacao.pagamentoRegistrado ? "Pago" : "A pagar"} valor={formatarPrecoCentavos(operacao.cobradoCentavos ?? operacao.totalCentavos)} forte />
        </View>
      )}
      {operacao.formaPagamento && !snapshot && (
        <Texto variante="pequeno" cor="conteudoSuave">
          Pagamento: {NOME_FORMA_PAGAMENTO_CLIENTE[operacao.formaPagamento]}
        </Texto>
      )}

      {pendente?.podeResponder && (
        <View style={estilos.destaque}>
          <Texto>
            Pedido de desconto de {formatarPrecoCentavos(pendente.valorCentavos)}
            {pendente.motivo ? `: ${pendente.motivo}` : "."}
          </Texto>
          <View style={estilos.linha}>
            <Botao rotulo="Aceitar" compacto disabled={ocupado} onPress={() => void executar(agirNoDesconto(porta, agendamento.id, pendente.id, "aceitar"))} />
            <Botao rotulo="Recusar" aparencia="secundario" compacto disabled={ocupado} onPress={() => void executar(agirNoDesconto(porta, agendamento.id, pendente.id, "recusar"))} />
          </View>
        </View>
      )}
      {pendente && !pendente.podeResponder && (
        <Texto cor="conteudoSuave">
          Desconto de {formatarPrecoCentavos(pendente.valorCentavos)} aguardando {OUTRO_LADO[pendente.por]} aceitar.
        </Texto>
      )}
      {desconto?.podeRetirar && <Botao rotulo="Retirar desconto" aparencia="discreto" compacto disabled={ocupado} onPress={() => void executar(agirNoDesconto(porta, agendamento.id, desconto.id, "retirar"))} />}

      {snapshot && (
        <View style={estilos.conta}>
          <Texto variante="corpoForte">Valores deste atendimento</Texto>
          {snapshot.itens.map((item) => (
            <Texto key={`${item.tipo}-${item.nome}`} variante="pequeno">
              {item.nome}: {formatarPrecoCentavos(item.cobradoCentavos)} · comissão {textoDaRegra(item.regra)}
            </Texto>
          ))}
          <LinhaValor rotulo="Valor original" valor={formatarPrecoCentavos(snapshot.brutoCentavos)} />
          {snapshot.descontoCentavos > 0 && <LinhaValor rotulo="Desconto" valor={`- ${formatarPrecoCentavos(snapshot.descontoCentavos)}`} />}
          <LinhaValor rotulo="Cobrado" valor={formatarPrecoCentavos(snapshot.cobradoCentavos)} />
          <LinhaValor rotulo="Da empresa" valor={formatarPrecoCentavos(snapshot.comissaoCentavos)} />
          <LinhaValor rotulo="Do profissional" valor={formatarPrecoCentavos(snapshot.profissionalCentavos)} />
          <Texto variante="pequeno" cor="conteudoSuave">
            {NOME_RECEBEDOR[snapshot.recebedor]}
            {snapshot.formaPagamento ? ` · ${NOME_FORMA_PAGAMENTO_CLIENTE[snapshot.formaPagamento]}` : ""}
          </Texto>
        </View>
      )}
    </>
  );
}

export function PainelConcluir({ agendamento, concluir, aoFeito, aoFechar }: { agendamento: Agendamento; concluir: (forma?: FormaPagamentoCliente) => Promise<Resposta>; aoFeito: (novo: DetalheAgendamento) => void; aoFechar: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const operacao = agendamento.operacao;

  async function escolher(forma: FormaPagamentoCliente) {
    setOcupado(true);
    setErro(null);
    const resposta = await concluir(forma);
    setOcupado(false);
    if (resposta.ok) return aoFeito(resposta.dados);
    setErro(resposta.mensagem);
  }

  return (
    <>
      <Texto variante="corpoForte">Como o cliente pagou?</Texto>
      <Texto>Valor: {formatarPrecoCentavos(operacao?.cobradoCentavos ?? agendamento.servico.precoCentavos)}</Texto>
      {operacao?.financeiro?.desconto?.situacao === "pendente" && <Aviso tom="atencao">O pedido de desconto ainda sem resposta deixará de valer ao concluir.</Aviso>}
      <View style={estilos.linha}>
        {FORMAS_PAGAMENTO_CLIENTE.map((forma) => (
          <Botao key={forma} rotulo={NOME_FORMA_PAGAMENTO_CLIENTE[forma]} aparencia="secundario" compacto disabled={ocupado} onPress={() => void escolher(forma)} />
        ))}
      </View>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <Botao rotulo="Voltar" aparencia="discreto" onPress={aoFechar} />
    </>
  );
}

export function PainelDesconto({ porta, agendamento, aoFeito, aoFechar }: { porta: Porta; agendamento: Agendamento; aoFeito: (novo: DetalheAgendamento) => void; aoFechar: () => void }) {
  const [emPercentual, setEmPercentual] = useState(false);
  const [valor, setValor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Fixo durante o painel: tocar duas vezes é UMA tentativa.
  const [idCliente] = useState(gerarIdCliente);
  const limite = agendamento.operacao?.financeiro?.limiteDescontoBp ?? 0;

  async function enviar() {
    const percentualBp = emPercentual ? percentualParaPontosBase(valor) : null;
    const valorCentavos = emPercentual ? null : interpretarPrecoDigitado(valor);
    if (emPercentual ? !percentualBp : !valorCentavos || valorCentavos < 1) return setErro(emPercentual ? "Informe um percentual, como 10." : "Informe um valor, como 20,00.");
    setOcupado(true);
    setErro(null);
    const resposta = await concederDesconto(porta, agendamento.id, { idCliente, ...(percentualBp ? { percentualBp } : {}), ...(valorCentavos ? { valorCentavos } : {}), ...(motivo.trim() ? { motivo: motivo.trim() } : {}) });
    setOcupado(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    aoFeito(resposta.dados);
  }

  return (
    <>
      <Texto variante="corpoForte">Desconto no atendimento</Texto>
      <Texto variante="pequeno" cor="conteudoSuave">
        {limite > 0 ? `Até ${textoDoPercentual(limite)} vale na hora; acima disso, o outro lado precisa aceitar.` : "O outro lado precisa aceitar."}
      </Texto>
      <View accessibilityRole="radiogroup" style={estilos.linha}>
        {(
          [
            [false, "Em reais"],
            [true, "Em %"],
          ] as const
        ).map(([modo, rotulo]) => (
          <Pressable key={rotulo} accessibilityRole="radio" accessibilityState={{ selected: emPercentual === modo }} onPress={() => setEmPercentual(modo)} style={[estilos.chip, emPercentual === modo && estilos.chipAtivo]}>
            <Texto variante="pequeno" cor={emPercentual === modo ? "marcaConteudo" : "conteudo"}>
              {rotulo}
            </Texto>
          </Pressable>
        ))}
      </View>
      <CampoTexto rotulo={emPercentual ? "Percentual (%)" : "Valor (R$)"} keyboardType="decimal-pad" value={valor} onChangeText={setValor} />
      <CampoTexto rotulo="Motivo (opcional)" maxLength={200} value={motivo} onChangeText={setMotivo} />
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <Botao rotulo="Conceder desconto" carregando={ocupado} onPress={() => void enviar()} />
      <Botao rotulo="Voltar" aparencia="discreto" onPress={aoFechar} />
    </>
  );
}

const estilos = StyleSheet.create({
  chip: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres },
  chipAtivo: { backgroundColor: Cores.marca, borderColor: Cores.marca },
  conta: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.compacto, gap: Espaco.um, padding: Espaco.tres },
  destaque: { backgroundColor: Cores.marcaSuave, borderColor: Cores.marca, borderRadius: Raio.compacto, borderWidth: 1, gap: Espaco.dois, padding: Espaco.tres },
  linha: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  linhaValor: { flexDirection: "row", justifyContent: "space-between", gap: Espaco.dois },
});
