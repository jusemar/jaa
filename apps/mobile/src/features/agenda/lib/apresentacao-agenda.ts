import { formatarDuracaoMinutos, minutosDoDia, somarDias, type AgendaDoDia, type Agendamento } from "@jaa/contratos";

/*
 * ÁREA AGENDA — textos e arrumação de TELA, puros e testáveis. Nenhuma regra: as ações vêm prontas do
 * servidor (`acoes`) e os horários livres não são calculados aqui. As MESMAS da Web
 * (`apps/web/.../apresentacao-agenda.ts`): arquivo copiado; mudou lá, muda aqui.
 */

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

const diaEMes = (data: string) => `${Number(data.slice(8, 10))} de ${MESES[Number(data.slice(5, 7)) - 1]}`;

/** "Hoje — 16 de outubro", "Amanhã — 17 de outubro", "Ontem — 15 de outubro" ou "sexta, 18 de outubro". */
export function tituloDoDia(data: string, hoje: string): string {
  if (data === hoje) return `Hoje — ${diaEMes(data)}`;
  if (data === somarDias(hoje, 1)) return `Amanhã — ${diaEMes(data)}`;
  if (data === somarDias(hoje, -1)) return `Ontem — ${diaEMes(data)}`;
  const semana = DIAS[new Date(`${data}T12:00:00Z`).getUTCDay()] ?? "";
  return `${semana}, ${diaEMes(data)}`;
}

export type BloqueioDoDia = AgendaDoDia["bloqueios"][number];

export type ItemDoDia = { tipo: "agendamento"; agendamento: Agendamento } | { tipo: "bloqueio"; bloqueio: BloqueioDoDia };

/**
 * O dia em ordem de horário: agendamentos e bloqueios de HORÁRIO misturados. Bloqueios do dia inteiro
 * (ou de vários dias) ficam à parte, como faixa no topo — eles valem para o dia todo.
 */
export function arrumarDia(agenda: Pick<AgendaDoDia, "agendamentos" | "bloqueios">): { diaInteiro: BloqueioDoDia[]; itens: ItemDoDia[] } {
  const diaInteiro = agenda.bloqueios.filter((bloqueio) => bloqueio.horaInicio === null);
  const itens: (ItemDoDia & { minuto: number })[] = [
    ...agenda.agendamentos.map((agendamento) => ({ tipo: "agendamento" as const, agendamento, minuto: minutosDoDia(agendamento.hora) })),
    ...agenda.bloqueios.filter((bloqueio) => bloqueio.horaInicio !== null).map((bloqueio) => ({ tipo: "bloqueio" as const, bloqueio, minuto: minutosDoDia(bloqueio.horaInicio ?? "00:00") })),
  ];
  itens.sort((a, b) => a.minuto - b.minuto || (a.tipo === "bloqueio" ? -1 : 1));
  return { diaInteiro, itens: itens.map((item): ItemDoDia => (item.tipo === "agendamento" ? { tipo: item.tipo, agendamento: item.agendamento } : { tipo: item.tipo, bloqueio: item.bloqueio })) };
}

/** "Bloqueado — Compromisso" / "Dia bloqueado — Férias" (o motivo é só do profissional). */
export function textoBloqueio(bloqueio: BloqueioDoDia): string {
  const titulo = bloqueio.horaInicio === null ? "Dia bloqueado" : "Bloqueado";
  return bloqueio.motivo ? `${titulo} — ${bloqueio.motivo}` : titulo;
}

/**
 * "Barba · 30 min · R$ 20,00" — sem formatar preço aqui (a tela passa o formatador de dinheiro). Duração
 * e preço não quebram por dentro (nada de "R$" numa linha e "20,00" na outra em tela estreita).
 */
export function linhaServico(agendamento: Pick<Agendamento, "servico">, formatarPreco: (centavos: number) => string): string {
  const inteiro = (texto: string) => texto.replace(/ /g, "\u00a0");
  return `${agendamento.servico.nome} · ${inteiro(formatarDuracaoMinutos(agendamento.servico.duracaoMinutos))} · ${inteiro(formatarPreco(agendamento.servico.precoCentavos))}`;
}

/** "AAAA-MM" de uma data, e o mês vizinho. */
export const mesDe = (data: string) => data.slice(0, 7);

export function mesVizinho(mes: string, passo: 1 | -1): string {
  let ano = Number(mes.slice(0, 4));
  let numero = Number(mes.slice(5, 7)) + passo;
  if (numero === 13) {
    numero = 1;
    ano += 1;
  } else if (numero === 0) {
    numero = 12;
    ano -= 1;
  }
  return `${ano}-${String(numero).padStart(2, "0")}`;
}
