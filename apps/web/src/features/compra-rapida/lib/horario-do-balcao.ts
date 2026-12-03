import { DIAS_SEMANA, type DiaSemana, type FuncionamentoPublico } from "@jaa/contratos";

/*
 * O HORÁRIO no cabeçalho do balcão: uma frase curta tirada do estado calculado pelo servidor
 * (`funcionamento.estado`, a mesma regra que aceita ou recusa o pedido) e a semana para consulta.
 * Nada aqui decide se a loja está aberta: só diz, em poucas palavras, o que o servidor decidiu.
 */

export const NOME_DIA_COMPLETO: Record<DiaSemana, string> = {
  1: "Segunda-feira",
  2: "Terça-feira",
  3: "Quarta-feira",
  4: "Quinta-feira",
  5: "Sexta-feira",
  6: "Sábado",
  7: "Domingo",
};

// "14:00" → "14h"; "14:30" → "14h30"; "24:00"/"00:00" → "meia-noite".
export function horaCurta(hora: string): string {
  if (hora === "24:00" || hora === "00:00") return "meia-noite";
  const [h = "0", m = "00"] = hora.split(":");
  return `${Number(h)}h${m === "00" ? "" : m}`;
}

export interface SituacaoDoHorario {
  aberto: boolean;
  // "Aberto até 23h", "Aberto 24 horas", "Fechado · abre amanhã às 7h"…; "Aberto" sem controle de horário.
  texto: string;
  // Há uma semana cadastrada para consultar?
  temSemana: boolean;
}

export function situacaoDoHorario({ estado, semana }: Pick<FuncionamentoPublico, "estado" | "semana">): SituacaoDoHorario {
  const temSemana = estado.controlado && semana.length > 0;
  if (!estado.controlado) return { aberto: estado.abertoAgora, texto: estado.abertoAgora ? "Aberto" : "Fechado", temSemana: false };
  if (estado.abertoAgora) {
    const fecha = estado.fechaAs ? horaCurta(estado.fechaAs) : null;
    return { aberto: true, texto: fecha === null ? "Aberto 24 horas" : fecha === "meia-noite" ? "Aberto até meia-noite" : `Aberto até ${fecha}`, temSemana };
  }
  const abertura = estado.proximaAbertura;
  if (!abertura) return { aberto: false, texto: "Fechado", temSemana };
  const quando = abertura.diasAFrente === 0 ? "" : abertura.diasAFrente === 1 ? " amanhã" : ` ${NOME_DIA_COMPLETO[abertura.diaSemana as DiaSemana].toLowerCase()}`;
  return { aberto: false, texto: `Fechado · abre${quando} às ${horaCurta(abertura.hora)}`, temSemana };
}

export interface DiaDaSemanaExibido {
  dia: DiaSemana;
  nome: string;
  // "7h – 23h", vários períodos separados; vazio = fechado o dia todo.
  faixas: string[];
  hoje: boolean;
}

// A semana de segunda a domingo, com os períodos de cada dia em ordem, para a consulta compacta.
export function semanaParaExibir(semana: FuncionamentoPublico["semana"], hoje: DiaSemana): DiaDaSemanaExibido[] {
  return DIAS_SEMANA.map((dia) => ({
    dia,
    nome: NOME_DIA_COMPLETO[dia],
    faixas: semana
      .filter((periodo) => periodo.diaSemana === dia)
      .sort((a, b) => a.inicio.localeCompare(b.inicio))
      .map((periodo) => `${horaCurta(periodo.inicio)} – ${horaCurta(periodo.fim)}`),
    hoje: dia === hoje,
  }));
}
