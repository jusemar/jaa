import { ROTULO_STATUS_AGENDAMENTO, formatarDuracaoMinutos, horarioLocal, type Agendamento, type StatusAgendamento } from "@jaa/contratos";
import { SeloEstado } from "@/features/atendimentos/components/selo-estado";
import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Icone } from "@/components/ui/icone";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, SombraCartao, type Cor } from "@/constants/theme";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { textoIntervalo } from "../lib/apresentacao-agenda";

/*
 * LINGUAGEM VISUAL DA AGENDA no app — a mesma da Web (`apps/web/src/features/agenda/components/visual-agenda.tsx`),
 * vinda do protótipo aprovado, SÓ para a aba Agenda. Mesmos tokens do Jaaa (`theme.ts`); muda a
 * composição: título grande, abas em controle segmentado, cartões de canto mais arredondado, a linha do
 * agendamento com a hora em destaque e uma barra de estado, selos com contorno e vazio tracejado.
 * Nenhum componente compartilhado mudou: Conversas, Perfil e o detalhe do agendamento continuam iguais.
 */

// Canto dos cartões da Agenda (o `rounded-2xl` do protótipo); o resto do app segue `Raio`.
const RAIO_CARTAO_AGENDA = 16;
const RAIO_CONTROLE_AGENDA = 10;

export function TituloAgenda({ children }: { children: ReactNode }) {
  return (
    <Texto accessibilityRole="header" style={estilos.titulo}>
      {children}
    </Texto>
  );
}

/** Abas em CONTROLE SEGMENTADO: fundo suave, a escolhida em superfície branca. Rola se não couber. */
export function AbasAgenda<T extends string>({ rotulo, opcoes, valor, aoMudar }: { rotulo: string; opcoes: readonly (readonly [T, string])[]; valor: T; aoMudar: (valor: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" accessibilityLabel={rotulo} contentContainerStyle={estilos.abas} style={estilos.trilhoAbas}>
      {opcoes.map(([id, texto]) => {
        const atual = valor === id;
        return (
          <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: atual }} onPress={() => aoMudar(id)} style={[estilos.aba, atual && estilos.abaAtual]}>
            <Texto variante={atual ? "corpoForte" : "corpoMedio"} cor={atual ? "conteudo" : "conteudoSuave"}>
              {texto}
            </Texto>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const SELO: Record<StatusAgendamento, { fundo: Cor; borda: Cor; texto: Cor }> = {
  confirmado: { fundo: "marcaSuave", borda: "marca", texto: "marcaSuaveConteudo" },
  concluido: { fundo: "superficieSuave", borda: "borda", texto: "conteudo" },
  cancelado: { fundo: "perigoSuave", borda: "perigo", texto: "perigo" },
  nao_compareceu: { fundo: "ouroSuave", borda: "aviso", texto: "aviso" },
};

export function SeloStatusAgenda({ status }: { status: StatusAgendamento }) {
  const tom = SELO[status];
  return (
    <View style={[estilos.selo, { backgroundColor: Cores[tom.fundo], borderColor: Cores[tom.borda] }]}>
      <Texto variante="pequenoMedio" cor={tom.texto}>
        {ROTULO_STATUS_AGENDAMENTO[status]}
      </Texto>
    </View>
  );
}

/**
 * Um agendamento na Agenda: a hora em destaque (e até quando), a barra de estado, o cliente, o selo e
 * serviço · duração · preço. Tocar abre/fecha o detalhe logo abaixo (`aberto` + `children`).
 */
export function LinhaAgendamento({ agendamento, aberto, aoTocar, children }: { agendamento: Agendamento; aberto: boolean; aoTocar: () => void; children?: ReactNode }) {
  const inativo = agendamento.status === "cancelado" || agendamento.status === "nao_compareceu";
  const ate = horarioLocal(new Date(agendamento.fim), agendamento.fusoHorario).hora;
  return (
    <View style={[estilos.cartao, aberto && estilos.cartaoAberto]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: aberto }}
        accessibilityLabel={`${agendamento.hora} até ${ate}, ${agendamento.cliente.nomeExibicao}, ${agendamento.servico.nome}, ${ROTULO_STATUS_AGENDAMENTO[agendamento.status]}`}
        onPress={aoTocar}
        style={({ pressed }) => [estilos.linha, pressed && estilos.pressionado]}
      >
        <View style={estilos.colunaHora}>
          <Texto style={estilos.hora}>{agendamento.hora}</Texto>
          <Texto variante="mini" cor="conteudoSuave">
            até {ate}
          </Texto>
        </View>
        <View style={[estilos.barra, { backgroundColor: inativo ? Cores.borda : Cores.marca }]} />
        <View style={estilos.flex}>
          <View style={estilos.nome}>
            <Texto variante="corpoForte" cor={agendamento.status === "cancelado" ? "conteudoSuave" : "conteudo"} numberOfLines={1} style={agendamento.status === "cancelado" ? estilos.riscado : undefined}>
              {agendamento.cliente.nomeExibicao}
            </Texto>
            {/* Um selo só, com texto + ícone + cor: agendado, cliente chegou, em atendimento, concluído… */}
            <SeloEstado agendamento={agendamento} />
          </View>
          <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1}>
            {agendamento.servico.nome} · {formatarDuracaoMinutos(agendamento.servico.duracaoMinutos)} · {formatarPrecoCentavos(agendamento.servico.precoCentavos)}
          </Texto>
          {/* Agenda unificada da empresa: quem atende (ou "agenda da empresa", nos diretos). */}
          {agendamento.empresa !== undefined && agendamento.papel !== "profissional" && (
            <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1}>
              Com {agendamento.profissional.nomeExibicao}
            </Texto>
          )}
          {agendamento.observacao && (
            <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1} style={estilos.observacao}>
              “{agendamento.observacao}”
            </Texto>
          )}
        </View>
      </Pressable>
      {aberto && children}
    </View>
  );
}

export function VazioAgenda({ titulo, texto, acao }: { titulo?: string; texto: string; acao?: ReactNode }) {
  return (
    <View style={estilos.vazio}>
      {titulo && <Texto variante="corpoForte">{titulo}</Texto>}
      <Texto cor="conteudoSuave" style={estilos.centro}>
        {texto}
      </Texto>
      {acao}
    </View>
  );
}

export const OPCOES_ITENS_POR_PAGINA = [10, 20, 50] as const;

/**
 * Paginação para TOQUE: "Mostrando 11–20 de 25", itens por página em três opções (10/20/50) e
 * anterior · "Página 2 de 3" · próxima — sem números espremidos.
 */
export function PaginacaoAgenda({
  pagina,
  totalPaginas,
  total,
  porPagina,
  quantosNaPagina,
  aoMudarPagina,
  aoMudarPorPagina,
}: {
  pagina: number;
  totalPaginas: number;
  total: number;
  porPagina: number;
  quantosNaPagina: number;
  aoMudarPagina: (pagina: number) => void;
  aoMudarPorPagina: (porPagina: number) => void;
}) {
  const podeVoltar = pagina > 0;
  const podeAvancar = pagina < totalPaginas - 1;
  return (
    <View style={estilos.paginacao} accessibilityLabel="Paginação dos agendamentos">
      <View style={estilos.linhaPaginacao}>
        <Texto variante="pequeno" cor="conteudoSuave" accessibilityLiveRegion="polite" style={estilos.flex}>
          {textoIntervalo(pagina, porPagina, quantosNaPagina, total)}
        </Texto>
        <View accessibilityRole="radiogroup" accessibilityLabel="Itens por página" style={estilos.porPagina}>
          {OPCOES_ITENS_POR_PAGINA.map((opcao) => (
            <Pressable key={opcao} accessibilityRole="radio" accessibilityState={{ checked: porPagina === opcao }} accessibilityLabel={`${opcao} por página`} onPress={() => aoMudarPorPagina(opcao)} style={[estilos.opcao, porPagina === opcao && estilos.opcaoAtual]}>
              <Texto variante="pequenoForte" cor={porPagina === opcao ? "marcaConteudo" : "conteudo"}>
                {opcao}
              </Texto>
            </Pressable>
          ))}
        </View>
      </View>
      {totalPaginas > 1 && (
        <View style={estilos.linhaPaginacao}>
          <Pressable accessibilityRole="button" accessibilityLabel="Página anterior" accessibilityState={{ disabled: !podeVoltar }} disabled={!podeVoltar} onPress={() => aoMudarPagina(pagina - 1)} style={[estilos.seta, !podeVoltar && estilos.desabilitado]}>
            <Icone nome="voltar" tamanho={18} cor="conteudo" />
          </Pressable>
          <Texto variante="corpoMedio" style={[estilos.flex, estilos.centro]}>
            Página {pagina + 1} de {totalPaginas}
          </Texto>
          <Pressable accessibilityRole="button" accessibilityLabel="Próxima página" accessibilityState={{ disabled: !podeAvancar }} disabled={!podeAvancar} onPress={() => aoMudarPagina(pagina + 1)} style={[estilos.seta, !podeAvancar && estilos.desabilitado]}>
            <Icone nome="seta" tamanho={18} cor="conteudo" />
          </Pressable>
        </View>
      )}
    </View>
  );
}

export const estilosAgenda = StyleSheet.create({
  cartao: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: RAIO_CARTAO_AGENDA, borderWidth: 1 },
  bloqueioDia: { alignItems: "center", backgroundColor: Cores.perigoSuave, borderRadius: 12, flexDirection: "row", gap: Espaco.tres, minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.quatro, paddingVertical: Espaco.tres },
});

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  centro: { textAlign: "center" },
  titulo: { color: Cores.conteudo, fontSize: 24, fontWeight: "700", letterSpacing: -0.2, lineHeight: 30 },
  trilhoAbas: { flexGrow: 0 },
  abas: { backgroundColor: Cores.superficieSuave, borderRadius: RAIO_CONTROLE_AGENDA, flexGrow: 1, gap: Espaco.um, padding: Espaco.um },
  aba: { alignItems: "center", borderRadius: 8, flexGrow: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres },
  abaAtual: { backgroundColor: Cores.superficie, ...SombraCartao },
  selo: { borderRadius: 6, borderWidth: 1, paddingHorizontal: Espaco.dois, paddingVertical: 2 },
  cartao: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: RAIO_CARTAO_AGENDA, borderWidth: 1, gap: Espaco.tres, padding: Espaco.quatro },
  cartaoAberto: { borderColor: Cores.marca },
  linha: { flexDirection: "row", gap: Espaco.tres },
  pressionado: { opacity: 0.7 },
  colunaHora: { alignItems: "center", width: 56 },
  hora: { color: Cores.conteudo, fontSize: 18, fontWeight: "700", lineHeight: 22 },
  barra: { borderRadius: 999, width: 4 },
  nome: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  riscado: { textDecorationLine: "line-through" },
  observacao: { fontStyle: "italic" },
  vazio: { alignItems: "center", borderColor: Cores.borda, borderRadius: RAIO_CARTAO_AGENDA, borderStyle: "dashed", borderWidth: 1, gap: Espaco.dois, padding: Espaco.seis },
  paginacao: { borderTopColor: Cores.borda, borderTopWidth: StyleSheet.hairlineWidth, gap: Espaco.tres, paddingTop: Espaco.tres },
  linhaPaginacao: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  porPagina: { flexDirection: "row", gap: Espaco.um },
  opcao: { alignItems: "center", borderColor: Cores.borda, borderRadius: 8, borderWidth: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, minWidth: ALTURA_TOQUE, paddingHorizontal: Espaco.dois },
  opcaoAtual: { backgroundColor: Cores.marca, borderColor: Cores.marca },
  seta: { alignItems: "center", borderColor: Cores.borda, borderRadius: 8, borderWidth: 1, height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  desabilitado: { opacity: 0.4 },
});
