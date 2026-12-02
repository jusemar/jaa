import type { Agendamento, DataLocal } from "@jaa/contratos";
import { useState, type ReactNode } from "react";
import { Pressable, TextInput, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";
import { Texto } from "@/components/ui/texto";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { SERVICOS_PARA_PESQUISA, filtrarServicos, iconeDoServico, linhaDoResumo, textoDaDuracao, type HorarioParaContratar, type ServicoParaContratar } from "../../lib/contratar-servico";
import { estilos } from "./estilos";

export function Etapa({ titulo, auxiliar, children }: { titulo: string; auxiliar?: string; children: ReactNode }) {
  return (
    <View style={estilos.etapa}>
      <View>
        <Texto variante="subtitulo">{titulo}</Texto>
        {auxiliar && <Texto cor="conteudoSuave">{auxiliar}</Texto>}
      </View>
      {children}
    </View>
  );
}

export function Indicador({ ativo }: { ativo: boolean }) {
  return <View style={[estilos.indicador, ativo && estilos.indicadorAtivo]}>{ativo && <Icone nome="check" tamanho={11} cor="marcaConteudo" />}</View>;
}

/** Todos os serviços, lista vertical compacta, com pesquisa quando a lista é longa (como na Web). */
export function ListaDeServicos({ servicos, escolhido, aoEscolher }: { servicos: readonly ServicoParaContratar[]; escolhido: string | null; aoEscolher: (id: string) => void }) {
  const [termo, setTermo] = useState("");
  const visiveis = filtrarServicos(servicos, termo);
  return (
    <View style={estilos.lista}>
      {servicos.length >= SERVICOS_PARA_PESQUISA && <TextInput accessibilityLabel="Pesquisar serviço" placeholder="Pesquisar serviço" placeholderTextColor="#A2AAAB" value={termo} onChangeText={setTermo} style={estilos.campo} />}
      <View accessibilityRole="radiogroup" style={estilos.lista}>
        {visiveis.map((item) => {
          const ativo = item.servicoId === escolhido;
          return (
            <Pressable key={item.servicoId} accessibilityRole="radio" accessibilityState={{ checked: ativo }} onPress={() => aoEscolher(item.servicoId)} style={[estilos.card, ativo && estilos.ativo]}>
              <View style={estilos.iconeServico}>
                <Icone nome={iconeDoServico(item) === "tesoura" ? "tesoura" : "maleta"} tamanho={16} cor={ativo ? "marcaForte" : "conteudoSuave"} />
              </View>
              <View style={estilos.flex}>
                <Texto variante="corpoForte" numberOfLines={1}>
                  {item.nome}
                </Texto>
                <Texto variante="pequeno" cor="conteudoSuave">
                  {textoDaDuracao(item.duracaoMinutos)}
                </Texto>
              </View>
              <View style={estilos.preco}>
                {item.precosDiferentes && (
                  <Texto variante="mini" cor="conteudoSuave">
                    A partir de
                  </Texto>
                )}
                <Texto variante="corpoForte">{formatarPrecoCentavos(item.menorPrecoCentavos)}</Texto>
              </View>
              <Indicador ativo={ativo} />
            </Pressable>
          );
        })}
        {visiveis.length === 0 && <Texto cor="conteudoSuave">Nenhum serviço com “{termo.trim()}”.</Texto>}
      </View>
    </View>
  );
}

/** Fila de espera só quando hoje não tem horário livre; texto verdadeiro (avisa quando o cliente é CHAMADO). */
export function FilaDeHoje({ naFila, enviando, aoEntrar }: { naFila: boolean; enviando: boolean; aoEntrar: () => void }) {
  return (
    <View style={estilos.bloco}>
      {naFila ? (
        <Texto cor="marcaForte">Você entrou na fila de espera de hoje. Você recebe um aviso quando for chamado; acompanhe em Seus agendamentos.</Texto>
      ) : (
        <>
          <Texto variante="corpoForte">Hoje não há horário livre para este serviço.</Texto>
          <Texto cor="conteudoSuave">Se preferir ser atendido hoje, entre na fila de espera: você recebe um aviso quando for chamado. Ou escolha outro dia.</Texto>
          <Botao rotulo="Entrar na fila de espera de hoje" aparencia="secundario" compacto disabled={enviando} onPress={aoEntrar} />
        </>
      )}
    </View>
  );
}

export function ResumoDoAgendamento({ servico, horario, data, profissionalEspecifico, enviando, aoConfirmar }: { servico: ServicoParaContratar; horario: HorarioParaContratar; data: DataLocal; profissionalEspecifico: boolean; enviando: boolean; aoConfirmar: (extras: { observacao: string; podeSerOutro: boolean }) => void }) {
  const [observacao, setObservacao] = useState("");
  const [comObservacao, setComObservacao] = useState(false);
  const [podeSerOutro, setPodeSerOutro] = useState(false);
  // Compacto, como na Web: serviço e preço numa linha, quem/quando/duração embaixo, opções e Confirmar em seguida.
  return (
    <View style={estilos.resumo}>
      <View style={estilos.linha}>
        <View style={estilos.flex}>
          <Texto variante="corpoForte" numberOfLines={1}>
            {servico.nome}
          </Texto>
          <Texto variante="pequeno" cor="conteudoSuave">
            {linhaDoResumo(horario, data)}
          </Texto>
        </View>
        <Texto variante="subtitulo" accessibilityLabel={`Valor do serviço: ${formatarPrecoCentavos(horario.opcao.precoCentavos)}`}>
          {formatarPrecoCentavos(horario.opcao.precoCentavos)}
        </Texto>
      </View>
      {comObservacao && <TextInput accessibilityLabel="Observação (opcional)" placeholder="Alguma informação importante sobre o serviço?" placeholderTextColor="#A2AAAB" maxLength={500} multiline value={observacao} onChangeText={setObservacao} style={estilos.observacao} />}
      <View style={estilos.acoesResumo}>
        {profissionalEspecifico && (
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: podeSerOutro }} onPress={() => setPodeSerOutro((atual) => !atual)} style={estilos.linha}>
            <View style={[estilos.caixa, podeSerOutro && estilos.caixaMarcada]}>{podeSerOutro && <Icone nome="check" tamanho={12} cor="marcaConteudo" />}</View>
            <Texto variante="pequeno">Pode ser com outro profissional</Texto>
          </Pressable>
        )}
        {!comObservacao && (
          <Pressable accessibilityRole="button" onPress={() => setComObservacao(true)}>
            <Texto variante="pequenoMedio" cor="conteudoSuave">
              + Adicionar observação
            </Texto>
          </Pressable>
        )}
      </View>
      <Botao rotulo="Confirmar agendamento →" larguraTotal carregando={enviando} textoCarregando="Confirmando…" onPress={() => aoConfirmar({ observacao: comObservacao ? observacao : "", podeSerOutro })} />
    </View>
  );
}

export function AgendamentoConfirmado({ agendamento, aoVoltar }: { agendamento: Agendamento; aoVoltar: () => void }) {
  return (
    <View style={estilos.confirmado}>
      <View style={estilos.confirmadoIcone}>
        <Icone nome="check" tamanho={28} cor="marcaConteudo" />
      </View>
      <Texto variante="titulo">Agendamento confirmado!</Texto>
      <Texto style={estilos.centro}>
        {agendamento.servico.nome} com {agendamento.profissional.nomeExibicao}
        {"\n"}
        {agendamento.data.slice(8, 10)}/{agendamento.data.slice(5, 7)} às {agendamento.hora}
      </Texto>
      <Texto variante="pequeno" cor="conteudoSuave" style={estilos.centro}>
        O agendamento fica registrado na conversa e em Seus agendamentos.
      </Texto>
      <Botao rotulo="Voltar à conversa" onPress={aoVoltar} />
    </View>
  );
}
