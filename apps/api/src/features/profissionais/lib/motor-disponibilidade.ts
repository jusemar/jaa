import {
  PASSO_HORARIOS_AGENDA_MINUTOS,
  dataLocalDoInstante,
  instanteDoHorarioLocal,
  minutosDoDia,
  somarDias,
  type BloqueioAgenda,
  type DataLocal,
  type PeriodoAtendimento,
} from "@jaa/contratos";

/*
 * MOTOR DE DISPONIBILIDADE — função PURA (sem banco, sem relógio próprio): recebe tudo o que importa e
 * devolve os horários de início em que o serviço inteiro pode acontecer numa DATA LOCAL do profissional.
 *
 * Regras, nesta ordem:
 * 1. a data está na JANELA: de hoje (no fuso do perfil) até hoje + `janelaMaximaDias`;
 * 2. a GRADE SEMANAL da atividade (`periodos_atendimento`) daquele dia da semana; o serviço CABE inteiro
 *    num período (90 min num período que acaba às 18:00 → o último início é 16:30);
 * 3. BLOQUEIOS: dia inteiro (ou período de dias) zera a data; bloqueio de horário não pode ser tocado
 *    pelo atendimento (fim exclusivo: atendimento até 14:00 convive com bloqueio que começa às 14:00);
 * 4. ANTECEDÊNCIA: o início é pelo menos `agora + antecedência` (comparando INSTANTES, não horas soltas);
 * 5. OCUPAÇÕES (atendimentos já marcados — na fase de reservas): cada uma bloqueia de seu início até
 *    seu fim + intervalo; e o novo atendimento também precisa do intervalo depois dele. Ou seja, dois
 *    atendimentos ficam separados por pelo menos `intervaloMinutos` (corte 10:00–11:00 + 15 → o
 *    próximo começa às 11:15 ou depois; e um que termine às 09:45 só se 10:00 tiver ficado livre).
 *    As ocupações são da PESSOA (todas as atividades dela), não só desta atividade.
 *
 * Os inícios andam em passos fixos a partir do INÍCIO de cada período contínuo (cada período com a sua
 * própria grade): o passo do profissional (`passoMinutos`: 15, 30 ou 60, da configuração da agenda) ou,
 * sem ele, `PASSO_HORARIOS_AGENDA_MINUTOS` (15).
 * Grade, bloqueios e passos são horas de RELÓGIO local; a conversão para instante usa o fuso daquele
 * momento (`instanteDoHorarioLocal`), nunca "UTC + 3 h" fixo.
 */

export interface OcupacaoAgenda {
  // Atendimento já marcado, SEM o intervalo (o motor soma o intervalo nos dois lados da conta).
  inicio: Date;
  fim: Date;
}

export interface EntradaDisponibilidade {
  data: DataLocal;
  fusoHorario: string;
  agora: Date;
  duracaoMinutos: number;
  intervaloMinutos: number;
  antecedenciaMinimaMinutos: number;
  janelaMaximaDias: number;
  periodos: readonly PeriodoAtendimento[];
  bloqueios: ReadonlyArray<Pick<BloqueioAgenda, "dataInicio" | "dataFim" | "horaInicio" | "horaFim">>;
  ocupacoes: readonly OcupacaoAgenda[];
  passoMinutos?: number;
}

export interface HorarioCalculado {
  hora: string;
  inicio: Date;
}

const MINUTO_MS = 60_000;

/** Primeira e última data que podem ser consultadas: hoje (local) até hoje + janela, inclusive. */
export function janelaDeDatas(agora: Date, fusoHorario: string, janelaMaximaDias: number): { primeiraData: DataLocal; ultimaData: DataLocal } {
  const hoje = dataLocalDoInstante(agora, fusoHorario);
  return { primeiraData: hoje, ultimaData: somarDias(hoje, janelaMaximaDias) };
}

// ISO 8601: 1 = segunda … 7 = domingo (o mesmo de `periodos_atendimento.dia_semana`).
function diaDaSemana(data: DataLocal): number {
  const domingoZero = new Date(`${data}T12:00:00Z`).getUTCDay();
  return domingoZero === 0 ? 7 : domingoZero;
}

const horaDoMinuto = (minuto: number) => `${String(Math.floor(minuto / 60)).padStart(2, "0")}:${String(minuto % 60).padStart(2, "0")}`;

const cruzam = (inicioA: number, fimA: number, inicioB: number, fimB: number) => inicioA < fimB && inicioB < fimA;

export function calcularHorariosDisponiveis(entrada: EntradaDisponibilidade): HorarioCalculado[] {
  const passo = entrada.passoMinutos ?? PASSO_HORARIOS_AGENDA_MINUTOS;
  const { data, fusoHorario, duracaoMinutos, intervaloMinutos } = entrada;
  if (!Number.isInteger(passo) || passo <= 0 || duracaoMinutos <= 0) return [];

  const { primeiraData, ultimaData } = janelaDeDatas(entrada.agora, fusoHorario, entrada.janelaMaximaDias);
  if (data < primeiraData || data > ultimaData) return [];

  const doDia = entrada.bloqueios.filter((bloqueio) => bloqueio.dataInicio <= data && data <= bloqueio.dataFim);
  if (doDia.some((bloqueio) => bloqueio.horaInicio === null || bloqueio.horaFim === null)) return [];
  const trechosBloqueados = doDia.map((bloqueio) => ({ inicio: minutosDoDia(bloqueio.horaInicio ?? "00:00"), fim: minutosDoDia(bloqueio.horaFim ?? "24:00") }));

  const primeiroInicioPermitido = entrada.agora.getTime() + entrada.antecedenciaMinimaMinutos * MINUTO_MS;
  const ocupado = entrada.ocupacoes.map((ocupacao) => ({ inicio: ocupacao.inicio.getTime(), fim: ocupacao.fim.getTime() + intervaloMinutos * MINUTO_MS }));

  const dia = diaDaSemana(data);
  const periodos = entrada.periodos
    .filter((periodo) => periodo.diaSemana === dia)
    .map((periodo) => ({ inicio: minutosDoDia(periodo.inicio), fim: minutosDoDia(periodo.fim) }))
    .sort((a, b) => a.inicio - b.inicio);

  const horarios: HorarioCalculado[] = [];
  for (const periodo of periodos) {
    // A grade de CADA período começa no início real dele (08:30 com passo 60 → 08:30, 09:30…), sem herdar
    // o alinhamento de outro período nem do relógio.
    for (let minuto = periodo.inicio; minuto + duracaoMinutos <= periodo.fim; minuto += passo) {
      const fimDoAtendimento = minuto + duracaoMinutos;
      if (trechosBloqueados.some((trecho) => cruzam(minuto, fimDoAtendimento, trecho.inicio, trecho.fim))) continue;
      const inicio = instanteDoHorarioLocal(data, minuto, fusoHorario);
      if (inicio.getTime() < primeiroInicioPermitido) continue;
      const fimComIntervalo = inicio.getTime() + (duracaoMinutos + intervaloMinutos) * MINUTO_MS;
      if (ocupado.some((ocupacao) => cruzam(inicio.getTime(), fimComIntervalo, ocupacao.inicio, ocupacao.fim))) continue;
      horarios.push({ hora: horaDoMinuto(minuto), inicio });
    }
  }
  return horarios;
}
