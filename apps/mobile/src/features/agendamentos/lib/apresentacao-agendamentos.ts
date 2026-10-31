import {
  ROTULO_STATUS_AGENDAMENTO,
  dataLocalDoInstante,
  horarioLocal,
  rotuloData,
  type AcaoAgendamento,
  type Agendamento,
  type EventoHistoricoOperacional,
  type StatusAgendamento,
} from "@jaa/contratos";

/*
 * AGENDAMENTOS — textos de TELA, puros e testáveis. Nenhuma regra: o que pode ser feito vem pronto do
 * servidor (`acoes`). Datas e horas sempre no fuso do agendamento (o combinado com o profissional).
 * As MESMAS da Web (`apps/web/.../apresentacao-agendamentos.ts`): os apps não importam código um do
 * outro, então o arquivo é copiado; mudou lá, muda aqui.
 */

export { ROTULO_STATUS_AGENDAMENTO };

export const TOM_STATUS: Record<StatusAgendamento, "marca" | "neutro" | "atencao"> = {
  confirmado: "marca",
  cancelado: "neutro",
  concluido: "neutro",
  nao_compareceu: "atencao",
};

export const ROTULO_ACAO: Record<AcaoAgendamento, string> = {
  cancelar: "Cancelar",
  reagendar: "Reagendar",
  concluir: "Concluído",
  nao_compareceu: "Não compareceu",
};

/** "ter, 20/10 · 10:00–11:00". */
export function quandoAgendamento(agendamento: Pick<Agendamento, "data" | "hora" | "fim" | "fusoHorario">): string {
  return `${rotuloData(agendamento.data)} · ${agendamento.hora}–${horarioLocal(new Date(agendamento.fim), agendamento.fusoHorario).hora}`;
}

/** Com quem: para o cliente, o profissional; para o profissional, o cliente. */
export function outraParte(agendamento: Pick<Agendamento, "papel" | "cliente" | "profissional">) {
  return agendamento.papel === "cliente" ? agendamento.profissional : agendamento.cliente;
}

const dataHora = (iso: string, fuso: string) => {
  const instante = new Date(iso);
  const data = dataLocalDoInstante(instante, fuso);
  return `${data.slice(8, 10)}/${data.slice(5, 7)} às ${horarioLocal(instante, fuso).hora}`;
};

const PELO = { cliente: "pelo cliente", profissional: "pelo profissional", empresa: "pela empresa" } as const;

/** Uma linha por evento: o que aconteceu, por qual lado e quando. */
export function descreverEvento(evento: Omit<EventoHistoricoOperacional, "detalhe"> & { detalhe?: string | null }, fuso: string): { titulo: string; quando: string } {
  const quando = dataHora(evento.em, fuso);
  switch (evento.evento) {
    case "confirmado":
      return { titulo: `Agendado ${PELO[evento.por]}`, quando };
    case "reagendado": {
      const de = evento.anterior ? `${rotuloData(evento.anterior.data)} ${evento.anterior.hora}` : "";
      const para = evento.novo ? `${rotuloData(evento.novo.data)} ${evento.novo.hora}` : "";
      return { titulo: `Reagendado ${PELO[evento.por]}: ${de} → ${para}`, quando };
    }
    case "cancelado":
      return { titulo: `Cancelado ${PELO[evento.por]}`, quando };
    case "concluido":
      return { titulo: "Marcado como concluído", quando };
    case "nao_compareceu":
      return { titulo: "Marcado como não compareceu", quando };
    case "chegou":
      return { titulo: evento.por === "cliente" ? "Cliente avisou que chegou" : `Chegada registrada ${PELO[evento.por]}`, quando };
    case "iniciado":
      return { titulo: `Atendimento iniciado ${PELO[evento.por]}`, quando };
    case "servico_extra":
      return { titulo: `Serviço extra: ${evento.detalhe ?? ""}`, quando };
    case "profissional_trocado":
      return { titulo: `Profissional trocado. ${evento.detalhe ?? ""}`, quando };
    case "risco_aceito":
      return { titulo: "Encaixe confirmado com aviso de atraso", quando };
    case "desconto_aplicado":
      return { titulo: evento.detalhe ?? "Desconto aplicado", quando };
  }
}

/**
 * "Cancelamento e reagendamento disponíveis até 08:00." (mesmo dia do atendimento), "…até 19/10 às
 * 10:00." ou "…até o horário do atendimento." — só quando o SERVIDOR diz que ainda dá (o prazo vem
 * pronto em `alteracaoClienteAte`; aqui só se escreve). Depois do prazo: null, sem promessa.
 */
export function textoPrazoAlteracao(agendamento: Pick<Agendamento, "alteracaoClienteAte" | "data" | "fusoHorario">): string | null {
  const prazo = agendamento.alteracaoClienteAte;
  if (!prazo) return null;
  if (prazo.ateOInicio) return "Cancelamento e reagendamento disponíveis até o horário do atendimento.";
  const instante = new Date(prazo.instante);
  const quando = dataLocalDoInstante(instante, agendamento.fusoHorario) === agendamento.data ? horarioLocal(instante, agendamento.fusoHorario).hora : dataHora(prazo.instante, agendamento.fusoHorario);
  return `Cancelamento e reagendamento disponíveis até ${quando}.`;
}

/** "Cancelado pelo cliente em 15/10 às 14:32"; null se não foi cancelado. */
export function textoCancelamento(agendamento: Pick<Agendamento, "cancelamento" | "fusoHorario">): string | null {
  if (!agendamento.cancelamento) return null;
  return `Cancelado ${PELO[agendamento.cancelamento.por]} em ${dataHora(agendamento.cancelamento.em, agendamento.fusoHorario)}`;
}
