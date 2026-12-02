import { NOME_PERIODICIDADE_ACERTO, NOME_QUEM_CONCEDE_DESCONTO, NOME_TIPO_COMISSAO, PERIODICIDADES_ACERTO, QUEM_CONCEDE_DESCONTO, TIPOS_COMISSAO } from "@jaa/contratos";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import type { RascunhoProposta } from "@/features/equipe/lib/equipe";
import type { RascunhoFinanceiro, RascunhoRegra } from "../lib/financeiro";

/** Uma escolha entre poucas opções, em pílulas. */
export function Opcoes<T extends string>({ rotulo, valor, opcoes, aoMudar }: { rotulo: string; valor: T; opcoes: readonly (readonly [T, string])[]; aoMudar: (novo: T) => void }) {
  return (
    <View style={estilos.bloco}>
      <Texto variante="corpoMedio">{rotulo}</Texto>
      <View accessibilityRole="radiogroup" style={estilos.linha}>
        {opcoes.map(([id, nome]) => (
          <Pressable key={id} accessibilityRole="radio" accessibilityState={{ selected: valor === id }} onPress={() => aoMudar(id)} style={[estilos.chip, valor === id && estilos.chipAtivo]}>
            <Texto variante="pequeno" cor={valor === id ? "marcaConteudo" : "conteudo"}>
              {nome}
            </Texto>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function CamposDaRegra({ regra, aoMudar }: { regra: RascunhoRegra; aoMudar: (regra: RascunhoRegra) => void }) {
  return (
    <View style={estilos.bloco}>
      <Opcoes rotulo="Comissão da empresa" valor={regra.tipo} opcoes={TIPOS_COMISSAO.map((tipo) => [tipo, NOME_TIPO_COMISSAO[tipo]] as const)} aoMudar={(tipo) => aoMudar({ ...regra, tipo })} />
      {regra.tipo === "percentual" && <CampoTexto rotulo="Percentual (%)" keyboardType="decimal-pad" placeholder="20" value={regra.percentual} onChangeText={(percentual) => aoMudar({ ...regra, percentual })} />}
      {regra.tipo === "fixo" && <CampoTexto rotulo="Valor (R$)" keyboardType="decimal-pad" placeholder="30,00" value={regra.fixo} onChangeText={(fixo) => aoMudar({ ...regra, fixo })} />}
    </View>
  );
}

/** O DINHEIRO da proposta, na mesma negociação do vínculo (a mesma seção da Web). Vale depois do aceite, para frente. */
export function SecaoFinanceiraDaProposta({
  rascunho,
  nomeDoServico,
  aoMudar,
  aoMudarExcecao,
}: {
  rascunho: RascunhoProposta;
  nomeDoServico: (servicoId: string) => string;
  aoMudar: (financeiro: RascunhoFinanceiro) => void;
  aoMudarExcecao: (servicoId: string, excecao: RascunhoRegra | null) => void;
}) {
  const { financeiro, financeiroObrigatorio } = rascunho;
  const ligado = financeiroObrigatorio || financeiro.combinar;
  return (
    <View style={estilos.secao}>
      <Texto variante="corpoForte">Comissão e recebimento</Texto>
      <Texto variante="pequeno" cor="conteudoSuave">
        O Jaaa só organiza o que foi combinado: nenhum valor passa por aqui. Vale depois do aceite, para os atendimentos concluídos a partir daí.
      </Texto>
      {!financeiroObrigatorio && (
        <View style={estilos.interruptor}>
          <Texto style={estilos.flex}>Combinar agora</Texto>
          <Switch accessibilityLabel="Combinar agora" value={financeiro.combinar} onValueChange={(combinar) => aoMudar({ ...financeiro, combinar })} />
        </View>
      )}
      {ligado && (
        <>
          <CamposDaRegra regra={financeiro.regra} aoMudar={(regra) => aoMudar({ ...financeiro, regra })} />
          {/* Sem escolha: no atendimento pela empresa, quem recebe do cliente é a empresa (regra do servidor). */}
          <View style={estilos.informativo}>
            <Texto variante="pequenoForte">Quem recebe do cliente: a empresa.</Texto>
            <Texto variante="pequeno" cor="conteudoSuave">
              O profissional recebe a parte dele depois, conforme estas condições.
              {financeiro.recebedor === "profissional" ? " Hoje vale a condição anterior (o profissional recebe do cliente); se esta proposta for aceita, o recebimento passa para a empresa." : ""}
            </Texto>
          </View>
          <Opcoes rotulo="Quem pode dar desconto" valor={financeiro.descontoQuem} opcoes={QUEM_CONCEDE_DESCONTO.map((quem) => [quem, NOME_QUEM_CONCEDE_DESCONTO[quem]] as const)} aoMudar={(descontoQuem) => aoMudar({ ...financeiro, descontoQuem })} />
          <CampoTexto rotulo="Até quanto sem pedir aceite (%)" keyboardType="decimal-pad" value={financeiro.descontoLimite} onChangeText={(descontoLimite) => aoMudar({ ...financeiro, descontoLimite })} />
          <Opcoes rotulo="Referência de acerto" valor={financeiro.periodicidade} opcoes={PERIODICIDADES_ACERTO.map((periodicidade) => [periodicidade, NOME_PERIODICIDADE_ACERTO[periodicidade]] as const)} aoMudar={(periodicidade) => aoMudar({ ...financeiro, periodicidade })} />
          {rascunho.ofertas.length > 0 && <Texto variante="corpoMedio">Comissão diferente por serviço</Texto>}
          {rascunho.ofertas.map((oferta) => (
            <View key={oferta.servicoId} style={estilos.excecao}>
              <View style={estilos.interruptor}>
                <Texto style={estilos.flex}>{nomeDoServico(oferta.servicoId)}</Texto>
                <Switch accessibilityLabel={`Comissão diferente em ${nomeDoServico(oferta.servicoId)}`} value={Boolean(oferta.excecao)} onValueChange={(ligada) => aoMudarExcecao(oferta.servicoId, ligada ? { tipo: "percentual", percentual: "", fixo: "" } : null)} />
              </View>
              {oferta.excecao && <CamposDaRegra regra={oferta.excecao} aoMudar={(regra) => aoMudarExcecao(oferta.servicoId, regra)} />}
            </View>
          ))}
        </>
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  informativo: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.compacto, gap: 2, padding: Espaco.dois },
  bloco: { gap: Espaco.um },
  chip: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres },
  chipAtivo: { backgroundColor: Cores.marca, borderColor: Cores.marca },
  excecao: { borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, gap: Espaco.dois, padding: Espaco.dois },
  flex: { flex: 1 },
  interruptor: { alignItems: "center", flexDirection: "row", gap: Espaco.dois, minHeight: ALTURA_TOQUE },
  linha: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  secao: { gap: Espaco.dois },
});
