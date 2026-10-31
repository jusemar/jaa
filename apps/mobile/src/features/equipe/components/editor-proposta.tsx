import { DESCRICAO_MODELO_VINCULO, NOME_MODELO_VINCULO, type ModeloVinculo, type ProporCondicoesEntrada, type ServicoParaProposta } from "@jaa/contratos";
import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Aviso } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { SecaoFinanceiraDaProposta } from "@/features/financeiro/components/secao-financeira-da-proposta";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import {
  NOME_DIA_CURTO,
  adicionarPeriodo,
  alternarDia,
  alternarOferta,
  condicoesDoRascunho,
  mudarOferta,
  mudarPeriodo,
  removerPeriodo,
  servicosDoModelo,
  trocarModelo,
  type RascunhoProposta,
} from "../lib/equipe";

/**
 * As CONDIÇÕES de uma proposta (a mesma tela da Web): o modelo (quem define), os serviços com preço e
 * duração NESTE vínculo e a grade semanal do vínculo. Convidar, contrapropor e propor nova condição,
 * dos dois lados — o servidor só aceita o que o lado pode propor.
 */
export function EditorProposta({
  servicos,
  modelosPermitidos,
  inicial,
  textoEnviar,
  enviando,
  erro,
  antes,
  aoEnviar,
  aoCancelar,
}: {
  servicos: readonly ServicoParaProposta[];
  modelosPermitidos: readonly ModeloVinculo[];
  inicial: RascunhoProposta;
  textoEnviar: string;
  enviando: boolean;
  erro: string | null;
  antes?: ReactNode;
  aoEnviar: (condicoes: Omit<ProporCondicoesEntrada, "emRespostaA">) => void;
  aoCancelar: () => void;
}) {
  const [rascunho, setRascunho] = useState(inicial);
  const [erroLocal, setErroLocal] = useState<string | null>(null);
  const visiveis = servicosDoModelo(servicos, rascunho.modelo);
  const grupos = (["empresa", "profissional"] as const).map((origem) => ({ origem, itens: visiveis.filter((servico) => servico.origem === origem) })).filter((grupo) => grupo.itens.length > 0);

  function enviar() {
    const resultado = condicoesDoRascunho(rascunho);
    if (!resultado.ok) return setErroLocal(resultado.erro);
    setErroLocal(null);
    aoEnviar(resultado.condicoes);
  }

  return (
    <View style={estilos.coluna}>
      {antes}
      <View style={estilos.bloco}>
        <Texto variante="corpoForte">Quem define serviços, preços e horários</Texto>
        {modelosPermitidos.map((modelo) => {
          const escolhido = rascunho.modelo === modelo;
          return (
            <Pressable
              key={modelo}
              accessibilityRole="radio"
              accessibilityState={{ selected: escolhido }}
              onPress={() => setRascunho((atual) => trocarModelo(atual, modelo, servicos))}
              style={[estilos.opcao, escolhido && estilos.opcaoEscolhida]}>
              <Texto variante="corpoMedio" cor={escolhido ? "marcaSuaveConteudo" : "conteudo"}>
                {NOME_MODELO_VINCULO[modelo]}
              </Texto>
              <Texto variante="pequeno" cor="conteudoSuave">
                {DESCRICAO_MODELO_VINCULO[modelo]}
              </Texto>
            </Pressable>
          );
        })}
      </View>

      <View style={estilos.bloco}>
        <Texto variante="corpoForte">Serviços neste vínculo</Texto>
        {grupos.length === 0 && (
          <Texto variante="pequeno" cor="conteudoSuave">
            Nenhum serviço disponível neste modelo. Cadastre serviços na Agenda para usá-los aqui.
          </Texto>
        )}
        {grupos.map((grupo) => (
          <View key={grupo.origem} style={estilos.bloco}>
            <Texto variante="miniForte" cor="conteudoSuave">
              {grupo.origem === "empresa" ? "DA EMPRESA" : "DO PROFISSIONAL"}
            </Texto>
            {grupo.itens.map((servico) => {
              const oferta = rascunho.ofertas.find((item) => item.servicoId === servico.id);
              return (
                <View key={servico.id} style={estilos.servico}>
                  <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: Boolean(oferta) }} onPress={() => setRascunho((atual) => alternarOferta(atual, servico))} style={estilos.linhaServico}>
                    <View style={[estilos.caixa, oferta && estilos.caixaMarcada]}>{oferta && <Icone nome="check" tamanho={14} cor="marcaConteudo" />}</View>
                    <View style={estilos.flex}>
                      <Texto variante="corpoMedio">{servico.nome}</Texto>
                      <Texto variante="pequeno" cor="conteudoSuave">
                        {servico.atividade} · base {formatarPrecoCentavos(servico.precoCentavos)} · {servico.duracaoMinutos} min
                      </Texto>
                    </View>
                  </Pressable>
                  {oferta && (
                    <View style={estilos.linha}>
                      <View style={estilos.campoCurto}>
                        <Texto variante="pequeno" cor="conteudoSuave">
                          Preço (R$)
                        </Texto>
                        <TextInput accessibilityLabel={`Preço de ${servico.nome}`} keyboardType="decimal-pad" value={oferta.preco} onChangeText={(texto) => setRascunho((atual) => mudarOferta(atual, servico.id, { preco: texto }))} style={estilos.entrada} />
                      </View>
                      <View style={estilos.campoCurto}>
                        <Texto variante="pequeno" cor="conteudoSuave">
                          Duração (min)
                        </Texto>
                        <TextInput
                          accessibilityLabel={`Duração de ${servico.nome}`}
                          keyboardType="number-pad"
                          value={String(oferta.duracaoMinutos)}
                          onChangeText={(texto) => setRascunho((atual) => mudarOferta(atual, servico.id, { duracaoMinutos: Number(texto.replace(/\D/g, "")) || 0 }))}
                          style={estilos.entrada}
                        />
                      </View>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        ))}
      </View>

      <View style={estilos.bloco}>
        <Texto variante="corpoForte">Horários neste vínculo</Texto>
        <Texto variante="pequeno" cor="conteudoSuave">
          Quando o profissional atende pela empresa. Um horário ocupado em qualquer lugar nunca é oferecido.
        </Texto>
        <View style={estilos.dias}>
          {[1, 2, 3, 4, 5, 6, 7].map((dia) => {
            const ligado = rascunho.periodos.some((periodo) => periodo.diaSemana === dia);
            return (
              <Pressable key={dia} accessibilityRole="button" accessibilityState={{ selected: ligado }} onPress={() => setRascunho((atual) => ({ ...atual, periodos: alternarDia(atual.periodos, dia) }))} style={[estilos.dia, ligado && estilos.diaLigado]}>
                <Texto variante="pequenoForte" cor={ligado ? "marcaConteudo" : "conteudoSuave"}>
                  {NOME_DIA_CURTO[dia]}
                </Texto>
              </Pressable>
            );
          })}
        </View>
        {[1, 2, 3, 4, 5, 6, 7]
          .filter((dia) => rascunho.periodos.some((periodo) => periodo.diaSemana === dia))
          .map((dia) => (
            <View key={dia} style={estilos.diaGrade}>
              <Texto variante="corpoForte" style={estilos.nomeDia}>
                {NOME_DIA_CURTO[dia]}
              </Texto>
              <View style={estilos.flex}>
                {rascunho.periodos.map((periodo, indice) =>
                  periodo.diaSemana !== dia ? null : (
                    <View key={indice} style={estilos.linha}>
                      <TextInput accessibilityLabel={`Início ${NOME_DIA_CURTO[dia]}`} value={periodo.inicio} maxLength={5} keyboardType="numbers-and-punctuation" onChangeText={(texto) => setRascunho((atual) => ({ ...atual, periodos: mudarPeriodo(atual.periodos, indice, "inicio", texto) }))} style={[estilos.entrada, estilos.hora]} />
                      <Texto cor="conteudoSuave">–</Texto>
                      <TextInput accessibilityLabel={`Fim ${NOME_DIA_CURTO[dia]}`} value={periodo.fim} maxLength={5} keyboardType="numbers-and-punctuation" onChangeText={(texto) => setRascunho((atual) => ({ ...atual, periodos: mudarPeriodo(atual.periodos, indice, "fim", texto) }))} style={[estilos.entrada, estilos.hora]} />
                      <Pressable accessibilityRole="button" accessibilityLabel="Remover horário" onPress={() => setRascunho((atual) => ({ ...atual, periodos: removerPeriodo(atual.periodos, indice) }))} style={estilos.icone}>
                        <Icone nome="lixeira" tamanho={18} />
                      </Pressable>
                    </View>
                  ),
                )}
                <Pressable accessibilityRole="button" onPress={() => setRascunho((atual) => ({ ...atual, periodos: adicionarPeriodo(atual.periodos, dia) }))} style={estilos.maisHorario}>
                  <Icone nome="mais" tamanho={16} cor="marca" />
                  <Texto variante="pequenoMedio" cor="marca">
                    Horário
                  </Texto>
                </Pressable>
              </View>
            </View>
          ))}
      </View>

      <SecaoFinanceiraDaProposta
        rascunho={rascunho}
        nomeDoServico={(servicoId) => servicos.find((servico) => servico.id === servicoId)?.nome ?? ""}
        aoMudar={(financeiro) => setRascunho((atual) => ({ ...atual, financeiro }))}
        aoMudarExcecao={(servicoId, excecao) => setRascunho((atual) => mudarOferta(atual, servicoId, { excecao }))}
      />

      <CampoTexto rotulo="Mensagem (opcional)" value={rascunho.mensagem} maxLength={500} multiline onChangeText={(texto) => setRascunho((atual) => ({ ...atual, mensagem: texto }))} />

      {(erroLocal ?? erro) && <Aviso tom="erro">{erroLocal ?? erro}</Aviso>}
      <View style={estilos.acoes}>
        <Botao rotulo="Cancelar" aparencia="secundario" onPress={aoCancelar} />
        <Botao rotulo={textoEnviar} carregando={enviando} textoCarregando="Enviando…" onPress={enviar} />
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  coluna: { gap: Espaco.cinco },
  bloco: { gap: Espaco.dois },
  flex: { flex: 1, minWidth: 0 },
  linha: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  opcao: { borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, gap: Espaco.meio, minHeight: ALTURA_TOQUE, padding: Espaco.tres },
  opcaoEscolhida: { backgroundColor: Cores.marcaSuave, borderColor: Cores.marca },
  servico: { borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, gap: Espaco.dois, padding: Espaco.tres },
  linhaServico: { alignItems: "center", flexDirection: "row", gap: Espaco.tres, minHeight: ALTURA_TOQUE },
  caixa: { alignItems: "center", borderColor: Cores.borda, borderRadius: 4, borderWidth: 2, height: 22, justifyContent: "center", width: 22 },
  caixaMarcada: { backgroundColor: Cores.marca, borderColor: Cores.marca },
  campoCurto: { gap: Espaco.um },
  entrada: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, color: Cores.conteudo, minHeight: ALTURA_TOQUE, minWidth: 96, paddingHorizontal: Espaco.dois },
  hora: { minWidth: 72, textAlign: "center" },
  dias: { flexDirection: "row", gap: Espaco.um },
  dia: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, flex: 1, justifyContent: "center", minHeight: ALTURA_TOQUE },
  diaLigado: { backgroundColor: Cores.marca, borderColor: Cores.marca },
  diaGrade: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.compacto, flexDirection: "row", gap: Espaco.dois, padding: Espaco.dois },
  nomeDia: { paddingTop: Espaco.tres, width: 36 },
  icone: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  maisHorario: { alignItems: "center", flexDirection: "row", gap: Espaco.um, minHeight: ALTURA_TOQUE },
  acoes: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois, justifyContent: "flex-end" },
});
