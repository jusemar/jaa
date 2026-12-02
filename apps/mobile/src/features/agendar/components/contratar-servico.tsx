import { ScrollView, View } from "react-native";
import { Aviso, Carregando } from "@/components/ui/superficies";
import { useContratarServico, type PrestadorDaConversa } from "../hooks/use-contratar-servico";
import { QUALQUER, cardsDoCarrossel } from "../lib/contratar-servico";
import { estilos } from "./contratar/estilos";
import { AgendamentoConfirmado, Etapa, FilaDeHoje, ListaDeServicos, ResumoDoAgendamento } from "./contratar/partes";
import { CarrosselDeProfissionais, FaixaDeDias, HorariosPorPeriodo } from "./contratar/trilhos";

export type { PrestadorDaConversa } from "../hooks/use-contratar-servico";

/**
 * CONTRATAR UM SERVIÇO no lugar das mensagens, como na Web, numa coluna (celular): serviços (com pesquisa), com
 * quem (só se houver profissional vinculado; a empresa nunca é card), dia, horários por período, resumo. O cabeçalho
 * é o da própria conversa e o campo de mensagens sai enquanto se agenda. Estado e dados: `useContratarServico`.
 */
export function ContratarServico({ prestador, aoVoltar }: { prestador: PrestadorDaConversa; aoVoltar: () => void }) {
  const fluxo = useContratarServico(prestador);
  const { servico, escolha, horario, data } = fluxo;
  const cards = servico ? cardsDoCarrossel(servico) : [];
  return (
    <View style={estilos.tela}>
      <ScrollView style={estilos.flex} contentContainerStyle={estilos.conteudo} keyboardShouldPersistTaps="handled">
        {!fluxo.carregado && <Carregando texto="Carregando serviços…" />}
        {fluxo.carregado && fluxo.servicos.length === 0 && <Aviso>{prestador.nomeExibicao} não tem serviços para agendar no momento.</Aviso>}
        {fluxo.confirmado ? (
          <AgendamentoConfirmado agendamento={fluxo.confirmado} aoVoltar={aoVoltar} />
        ) : (
          fluxo.servicos.length > 0 && (
            <>
              <Etapa titulo="O que vamos fazer hoje?" auxiliar="Escolha seu serviço.">
                <ListaDeServicos servicos={fluxo.servicos} escolhido={servico?.servicoId ?? null} aoEscolher={fluxo.escolherServico} />
              </Etapa>
              {servico && cards.length > 0 && (
                <Etapa titulo="Com quem deseja agendar?">
                  <CarrosselDeProfissionais cards={cards} escolhido={escolha} aoEscolher={fluxo.escolherProfissional} />
                </Etapa>
              )}
              {servico && escolha && fluxo.janela && (
                <Etapa titulo="Escolha o dia">
                  <FaixaDeDias dias={fluxo.faixa} comHorario={fluxo.diasComHorario} selecionado={data} diaSoParaFila={fluxo.diaSoParaFila} aoEscolher={fluxo.escolherDia} />
                </Etapa>
              )}
              {fluxo.aviso && <Aviso tom="atencao">{fluxo.aviso}</Aviso>}
              {/* Fila só com HOJE escolhido (sem horário livre); qualquer outro dia a esconde. */}
              {servico && escolha && data && fluxo.filaVisivel && <FilaDeHoje naFila={fluxo.naFila} enviando={fluxo.enviando} aoEntrar={() => void fluxo.entrarNaFilaDeHoje()} />}
              {servico && escolha && data && !fluxo.filaVisivel && (
                <Etapa titulo="Horários disponíveis">
                  {fluxo.listaHorarios === null && <Carregando texto="Consultando horários…" />}
                  {fluxo.listaHorarios?.length === 0 && <Aviso>Sem horários neste dia. Escolha outro dia.</Aviso>}
                  {fluxo.listaHorarios && fluxo.listaHorarios.length > 0 && <HorariosPorPeriodo key={`${servico.servicoId}|${escolha}|${data}`} horarios={fluxo.listaHorarios} escolhido={horario} escolha={escolha} aoEscolher={fluxo.escolherHorario} />}
                </Etapa>
              )}
              {servico && horario && data && <ResumoDoAgendamento servico={servico} horario={horario} data={data} profissionalEspecifico={escolha !== QUALQUER} enviando={fluxo.enviando} aoConfirmar={(extras) => void fluxo.confirmar(extras)} />}
            </>
          )
        )}
      </ScrollView>
    </View>
  );
}
