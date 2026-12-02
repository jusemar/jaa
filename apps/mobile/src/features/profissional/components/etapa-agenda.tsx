import {
  LEMBRETES_AGENDAMENTO_MINUTOS,
  LIMITES_AGENDA,
  OPCOES_ALTERACAO_CLIENTE_MINUTOS,
  OPCOES_ANTECEDENCIA_MINUTOS,
  OPCOES_INTERVALO_MINUTOS,
  OPCOES_JANELA_DIAS,
  OPCOES_PASSO_HORARIOS_MINUTOS,
  descreverBloqueio,
  formatarDuracaoMinutos,
  rotuloAlteracaoCliente,
  rotuloAntecedencia,
  rotuloIntervalo,
  textoJanelaAgendamento,
  rotuloLembrete,
  rotuloPassoHorarios,
  type AgendaDaIdentidade,
  type ConfiguracaoAgendaEntrada,
  type LembreteAgendamentoMinutos,
  type RespostaAgendaDaIdentidade,
} from "@jaa/contratos";
import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Aviso, Cartao, Secao } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { dataDoCampo, mascararData } from "@/features/pedidos/lib/paginacao-pedidos";
import { adicionarBloqueio, removerBloqueio, salvarFusoDaAgenda, salvarRegrasDaAgenda } from "@/features/agenda/lib/api-agenda";
import type { RespostaApi } from "@/lib/api";
import { RASCUNHO_BLOQUEIO_VAZIO, entradaDoBloqueio, opcoesComAtual, opcoesFuso, rotuloJanela } from "../lib/agenda-profissional";
import { mascararHora, resumoHorarios } from "../lib/apresentacao-perfil-profissional";
import { Divisoria, Escolha, GrupoEscolhas, type OpcoesAplicar } from "./pecas";

/*
 * CONFIGURAÇÃO DA AGENDA — a mesma da Web, em peças que a aba Agenda mostra uma por vez (Regras,
 * Bloqueios, Lembretes). Os HORÁRIOS DE ATENDIMENTO não moram aqui: são de cada atividade (aba
 * Atividades); daqui só se vê o resumo e o caminho até lá. Tudo pela agenda da identidade (`/agenda/...`),
 * a mesma com ou sem Perfil Profissional.
 * Escolhas por toque (chips); datas digitadas como DD/MM/AAAA e horas como HH:MM, como no resto do app.
 */

export interface PropsAgenda {
  agenda: AgendaDaIdentidade;
  // Devolve a agenda nova (ou null se recusada) — serve onde se espera `AplicarMutacao`.
  aplicar: (requisicao: Promise<RespostaApi<RespostaAgendaDaIdentidade>>, opcoes?: OpcoesAplicar) => Promise<AgendaDaIdentidade | null>;
  pendente: string | null;
}

/** Regras de agendamento (e o fuso em que horários e bloqueios valem), com o resumo dos horários. */
export function SecaoRegrasAgenda({ agenda, aplicar, pendente, aoIrParaAtividades }: PropsAgenda & { aoIrParaAtividades?: (() => void) | undefined }) {
  const ocupado = pendente !== null;
  const salvarRegra = (entrada: ConfiguracaoAgendaEntrada) => void aplicar(salvarRegrasDaAgenda(entrada), { sucesso: "Agenda salva", chave: "agenda-regras" });

  return (
    <>
      <Aviso>Estas regras valem para os serviços que os clientes podem agendar. Os dias e horários em que você atende ficam em cada categoria, na aba Serviços.</Aviso>

      <Secao titulo="Horários de atendimento" descricao="Quando você atende em cada categoria de serviços. A agenda só oferece horários dentro deles.">
        <Cartao style={estilos.cartao}>
          {agenda.atividades.length === 0 && <Texto cor="conteudoSuave">Cadastre um serviço para definir seus horários.</Texto>}
          {agenda.atividades.map((atividade) => (
            <View key={atividade.id}>
              <Texto variante="corpoForte">{atividade.nome}</Texto>
              <Texto cor="conteudoSuave">{resumoHorarios(atividade.periodos).join(" · ")}</Texto>
            </View>
          ))}
          {aoIrParaAtividades && <Botao rotulo="Alterar horários" aparencia="secundario" compacto onPress={aoIrParaAtividades} />}
          <Divisoria />
          <GrupoEscolhas titulo="Fuso horário" dica="Seus horários e bloqueios valem neste fuso.">
            {opcoesFuso(agenda.fusoHorario).map((item) => (
              <Escolha
                key={item.fuso}
                papel="radio"
                marcada={agenda.fusoHorario === item.fuso}
                rotulo={item.rotulo}
                desabilitada={ocupado}
                aoAlternar={() => item.fuso !== agenda.fusoHorario && void aplicar(salvarFusoDaAgenda(item.fuso), { sucesso: "Fuso salvo", chave: "agenda-fuso" })}
              />
            ))}
          </GrupoEscolhas>
        </Cartao>
      </Secao>

      {/* Três intenções diferentes, cada uma no seu cartão: quando marcar, como os horários se organizam
          e até quando o cliente muda. Cada escolha salva na hora, como antes. */}
      <Secao titulo="Regras de agendamento">
        <GrupoRegras titulo="Quando podem agendar" descricao="Limites para o cliente marcar pelo Jaaa.">
          <Regra titulo="Antecedência mínima" dica="Com quanto tempo antes o cliente precisa marcar.">
            {opcoesComAtual(OPCOES_ANTECEDENCIA_MINUTOS, agenda.antecedenciaMinimaMinutos).map((minutos) => (
              <Escolha key={minutos} papel="radio" marcada={agenda.antecedenciaMinimaMinutos === minutos} rotulo={rotuloAntecedencia(minutos)} desabilitada={ocupado} aoAlternar={() => salvarRegra({ antecedenciaMinimaMinutos: minutos })} />
            ))}
          </Regra>
          <Divisoria />
          <Regra titulo="Aceitar marcação até" dica={`O cliente pode escolher ${textoJanelaAgendamento(agenda.janelaMaximaDias)}.`}>
            {opcoesComAtual(OPCOES_JANELA_DIAS, agenda.janelaMaximaDias).map((dias) => (
              <Escolha key={dias} papel="radio" marcada={agenda.janelaMaximaDias === dias} rotulo={rotuloJanela(dias)} desabilitada={ocupado} aoAlternar={() => salvarRegra({ janelaMaximaDias: dias })} />
            ))}
          </Regra>
        </GrupoRegras>

        <GrupoRegras titulo="Organização dos horários" descricao="Duas coisas diferentes: quando um atendimento pode começar e a folga depois dele.">
          {/* Os INÍCIOS oferecidos (08:00, 08:30…), não a duração nem o intervalo depois do atendimento. */}
          <View style={estilos.regra}>
            <Texto variante="corpoForte">Horários de início</Texto>
            <View accessibilityRole="radiogroup" accessibilityLabel="Horários de início" style={estilos.segmentado}>
              {OPCOES_PASSO_HORARIOS_MINUTOS.map((minutos) => {
                const marcado = agenda.passoHorariosMinutos === minutos;
                return (
                  <Pressable
                    key={minutos}
                    accessibilityRole="radio"
                    accessibilityLabel={rotuloPassoHorarios(minutos)}
                    accessibilityState={{ checked: marcado, disabled: ocupado }}
                    disabled={ocupado}
                    onPress={() => !marcado && salvarRegra({ passoHorariosMinutos: minutos })}
                    style={({ pressed }) => [estilos.segmento, marcado && estilos.segmentoMarcado, (pressed || ocupado) && estilos.apagado]}
                  >
                    {marcado && <Icone nome="check" tamanho={16} cor="marcaConteudo" />}
                    <Texto variante={marcado ? "corpoForte" : "corpoMedio"} cor={marcado ? "marcaConteudo" : "conteudo"}>
                      {formatarDuracaoMinutos(minutos)}
                    </Texto>
                  </Pressable>
                );
              })}
            </View>
            <Texto cor="conteudoSuave">Define de quanto em quanto tempo podem começar novos atendimentos, contando do início do seu expediente.</Texto>
          </View>
          <Divisoria />
          <Regra titulo="Intervalo entre atendimentos" dica="Tempo livre entre o fim de um atendimento e o início do próximo.">
            {opcoesComAtual(OPCOES_INTERVALO_MINUTOS, agenda.intervaloMinutos).map((minutos) => (
              <Escolha key={minutos} papel="radio" marcada={agenda.intervaloMinutos === minutos} rotulo={rotuloIntervalo(minutos)} desabilitada={ocupado} aoAlternar={() => salvarRegra({ intervaloMinutos: minutos })} />
            ))}
          </Regra>
        </GrupoRegras>

        {/* Outra coisa que a antecedência para MARCAR: até quando o cliente muda o que já marcou. */}
        <GrupoRegras titulo="Cancelamento e reagendamento" descricao="Até quando o cliente muda o que já marcou.">
          <Regra titulo="Cliente pode cancelar ou reagendar" dica="Depois desse prazo, o cliente não cancela nem reagenda pelo Jaaa. Vale para novos agendamentos.">
            {opcoesComAtual(OPCOES_ALTERACAO_CLIENTE_MINUTOS, agenda.antecedenciaAlteracaoClienteMinutos).map((minutos) => (
              <Escolha
                key={minutos}
                papel="radio"
                marcada={agenda.antecedenciaAlteracaoClienteMinutos === minutos}
                rotulo={rotuloAlteracaoCliente(minutos)}
                desabilitada={ocupado}
                aoAlternar={() => salvarRegra({ antecedenciaAlteracaoClienteMinutos: minutos })}
              />
            ))}
          </Regra>
        </GrupoRegras>
      </Secao>
    </>
  );
}

/** Lembretes do Jaaa para o CLIENTE antes do atendimento (nunca uma mensagem sua na conversa). */
export function SecaoLembretesAgenda({ agenda, aplicar, pendente }: PropsAgenda) {
  const ocupado = pendente !== null;
  const salvarRegra = (entrada: ConfiguracaoAgendaEntrada) => void aplicar(salvarRegrasDaAgenda(entrada), { sucesso: "Agenda salva", chave: "agenda-regras" });
  return (
      <Secao titulo="Lembretes" descricao="O Jaaa lembra o cliente do atendimento. Você recebe só os avisos de novos agendamentos, remarcações e cancelamentos.">
        <Cartao>
          <GrupoEscolhas titulo="Lembrar o cliente">
            {LEMBRETES_AGENDAMENTO_MINUTOS.map((minutos) => {
              const ligado = agenda.lembretesMinutos.includes(minutos);
              const lembretes = agenda.lembretesMinutos.filter((valor): valor is LembreteAgendamentoMinutos => LEMBRETES_AGENDAMENTO_MINUTOS.some((opcao) => opcao === valor));
              return (
                <Escolha
                  key={minutos}
                  papel="checkbox"
                  marcada={ligado}
                  rotulo={rotuloLembrete(minutos)}
                  desabilitada={ocupado}
                  aoAlternar={() => salvarRegra({ lembretesMinutos: ligado ? lembretes.filter((valor) => valor !== minutos) : [...lembretes, minutos] })}
                />
              );
            })}
          </GrupoEscolhas>
        </Cartao>
      </Secao>
  );
}

// Campos como DIGITADOS: datas DD/MM/AAAA (viram AAAA-MM-DD só na hora de salvar).
interface Campos {
  tipo: "dia" | "horario";
  data: string;
  ate: string;
  horaInicio: string;
  horaFim: string;
  motivo: string;
}

const CAMPOS_VAZIOS: Campos = { tipo: "dia", data: "", ate: "", horaInicio: "", horaFim: "", motivo: "" };

/** Bloqueios e folgas: dia inteiro, vários dias (férias) ou só um horário, com motivo que só você vê. */
export function SecaoBloqueios({ agenda, aplicar, pendente }: PropsAgenda) {
  const { bloqueios } = agenda;
  const [campos, setCampos] = useState<Campos>(CAMPOS_VAZIOS);
  const [erro, setErro] = useState<string | null>(null);
  const cheio = bloqueios.length >= LIMITES_AGENDA.maximoBloqueiosFuturos;
  const mudar = (campo: keyof Campos, mascara: (texto: string) => string = (texto) => texto) => (texto: string) => {
    setCampos({ ...campos, [campo]: mascara(texto) });
    setErro(null);
  };

  async function bloquear() {
    if (campos.data !== "" && dataDoCampo(campos.data) === "") return setErro("Data no formato DD/MM/AAAA.");
    if (campos.tipo === "dia" && campos.ate !== "" && dataDoCampo(campos.ate) === "") return setErro("Data final no formato DD/MM/AAAA.");
    const lido = entradaDoBloqueio({
      ...RASCUNHO_BLOQUEIO_VAZIO,
      tipo: campos.tipo,
      dataInicio: dataDoCampo(campos.data),
      dataFim: dataDoCampo(campos.ate),
      horaInicio: campos.horaInicio,
      horaFim: campos.horaFim,
      motivo: campos.motivo,
    });
    if (!lido.ok) return setErro(lido.erro);
    if (await aplicar(adicionarBloqueio(lido.entrada), { sucesso: "Bloqueio salvo", chave: "agenda-bloquear" })) setCampos({ ...CAMPOS_VAZIOS, tipo: campos.tipo });
  }

  return (
    <Secao titulo="Bloqueios e folgas" descricao="Datas em que você não atende, sem mudar seus horários semanais.">
      {bloqueios.length === 0 && <Texto cor="conteudoSuave">Nenhum bloqueio de hoje em diante.</Texto>}
      {bloqueios.map((bloqueio) => (
        <View key={bloqueio.id} style={estilos.bloqueio}>
          <View style={estilos.flex}>
            <Texto variante="corpoMedio">{descreverBloqueio(bloqueio)}</Texto>
            {bloqueio.motivo && <Texto cor="conteudoSuave">{bloqueio.motivo}</Texto>}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remover bloqueio de ${descreverBloqueio(bloqueio)}`}
            disabled={pendente !== null}
            hitSlop={4}
            onPress={() => void aplicar(removerBloqueio(bloqueio.id), { sucesso: "Bloqueio removido", chave: `agenda-remover-${bloqueio.id}` })}
            style={estilos.botaoIcone}
          >
            <Icone nome="lixeira" tamanho={20} />
          </Pressable>
        </View>
      ))}

      {cheio ? (
        <Texto cor="conteudoSuave">Você chegou ao máximo de {LIMITES_AGENDA.maximoBloqueiosFuturos} bloqueios. Remova um para incluir outro.</Texto>
      ) : (
        <Cartao style={estilos.cartao}>
          <Texto variante="corpoForte">Novo bloqueio</Texto>
          <View style={estilos.escolhas} accessibilityRole="radiogroup" accessibilityLabel="O que bloquear">
            <Escolha papel="radio" marcada={campos.tipo === "dia"} rotulo="Dia inteiro" aoAlternar={() => setCampos({ ...campos, tipo: "dia" })} />
            <Escolha papel="radio" marcada={campos.tipo === "horario"} rotulo="Só um horário" aoAlternar={() => setCampos({ ...campos, tipo: "horario" })} />
          </View>
          <CampoTexto rotulo={campos.tipo === "dia" ? "De" : "Data"} placeholder="DD/MM/AAAA" keyboardType="number-pad" maxLength={10} value={campos.data} onChangeText={mudar("data", mascararData)} />
          {campos.tipo === "dia" ? (
            <CampoTexto rotulo="Até (opcional)" dica="Para vários dias seguidos, como férias." placeholder="DD/MM/AAAA" keyboardType="number-pad" maxLength={10} value={campos.ate} onChangeText={mudar("ate", mascararData)} />
          ) : (
            <View style={estilos.dupla}>
              <View style={estilos.flex}>
                <CampoTexto rotulo="Das" placeholder="14:00" keyboardType="number-pad" maxLength={5} value={campos.horaInicio} onChangeText={mudar("horaInicio", mascararHora)} />
              </View>
              <View style={estilos.flex}>
                <CampoTexto rotulo="Até" placeholder="15:30" keyboardType="number-pad" maxLength={5} value={campos.horaFim} onChangeText={mudar("horaFim", mascararHora)} />
              </View>
            </View>
          )}
          <CampoTexto rotulo="Motivo (opcional, só você vê)" placeholder="Ex.: consulta médica" maxLength={LIMITES_AGENDA.motivoMaximo} value={campos.motivo} onChangeText={mudar("motivo")} />
          {erro && (
            <Texto variante="pequeno" cor="perigo" accessibilityRole="alert">
              {erro}
            </Texto>
          )}
          <Botao rotulo="Bloquear" carregando={pendente === "agenda-bloquear"} textoCarregando="Salvando…" disabled={pendente !== null} onPress={() => void bloquear()} />
        </Cartao>
      )}
    </Secao>
  );
}

/** Um grupo das regras, no seu cartão: título, explicação curta e as escolhas. */
function GrupoRegras({ titulo, descricao, children }: { titulo: string; descricao: string; children: ReactNode }) {
  return (
    <Cartao style={estilos.cartaoRegras}>
      <View style={estilos.cabecalhoGrupo}>
        <Texto variante="subtitulo" accessibilityRole="header">
          {titulo}
        </Texto>
        <Texto cor="conteudoSuave">{descricao}</Texto>
      </View>
      {children}
    </Cartao>
  );
}

/** Uma regra: título, explicação em tamanho de leitura (não miúda) e as opções em chips. */
function Regra({ titulo, dica, children }: { titulo: string; dica: string; children: ReactNode }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={titulo} style={estilos.regra}>
      <Texto variante="corpoForte">{titulo}</Texto>
      <Texto cor="conteudoSuave">{dica}</Texto>
      <View style={estilos.escolhas}>{children}</View>
    </View>
  );
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  cartaoRegras: { gap: Espaco.quatro, padding: Espaco.quatro },
  cabecalhoGrupo: { gap: Espaco.um },
  regra: { gap: Espaco.dois },
  // Três opções do mesmo tamanho numa faixa: a marcada em verde forte com ✓ (não só cor).
  segmentado: { backgroundColor: Cores.superficieSuave, borderColor: Cores.borda, borderRadius: Raio.bloco, borderWidth: 1, flexDirection: "row", gap: Espaco.um, padding: Espaco.um },
  segmento: { alignItems: "center", borderRadius: Raio.compacto, flex: 1, flexDirection: "row", gap: Espaco.um, justifyContent: "center", minHeight: 48 },
  segmentoMarcado: { backgroundColor: Cores.marcaForte },
  apagado: { opacity: 0.6 },
  cartao: { gap: Espaco.tres, padding: Espaco.quatro },
  escolhas: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  dupla: { flexDirection: "row", gap: Espaco.tres },
  bloqueio: { alignItems: "center", backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, flexDirection: "row", gap: Espaco.dois, paddingLeft: Espaco.tres },
  botaoIcone: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
});
