import { DIAS_SEMANA, type DiaSemana, type EstadoFuncionamento, type FuncionamentoPublico } from "@jaa/contratos";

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

/*
 * VIRADA DO HORÁRIO com o cardápio aberto: em vez de consultar a API periodicamente, relê a oferta UMA vez,
 * logo depois do próximo fechamento/abertura informado pelo servidor. A hora vem no fuso da loja e é lida
 * no relógio do aparelho (quem está no cardápio está, em regra, no mesmo fuso). Quem decide continua sendo
 * o servidor: se ao reler nada mudou (fuso ou relógio diferentes), espera mais e relê de novo.
 */
const FOLGA_MS = 5_000;
const ESPERA_MAXIMA_MS = 6 * 60 * 60_000;
const NOVA_TENTATIVA_MS = 60_000;
const SEM_PREVISAO_MS = 15 * 60_000;

export function momentoDaProximaVirada(estado: EstadoFuncionamento, agora: Date): Date | null {
  if (!estado.controlado) return null;
  const hora = estado.abertoAgora ? estado.fechaAs : (estado.proximaAbertura?.hora ?? null);
  if (hora === null) return null;
  const [h = 0, m = 0] = hora.split(":").map(Number);
  const alvo = new Date(agora);
  alvo.setHours(0, 0, 0, 0);
  alvo.setDate(alvo.getDate() + (estado.abertoAgora ? 0 : (estado.proximaAbertura?.diasAFrente ?? 0)));
  // setHours(24) já cai na meia-noite seguinte.
  alvo.setHours(h, m, 0, 0);
  // Aberta e com o fechamento "antes" de agora: o período passa da meia-noite e fecha amanhã.
  if (estado.abertoAgora && alvo.getTime() <= agora.getTime()) alvo.setDate(alvo.getDate() + 1);
  return alvo;
}

// Quanto esperar até reler a oferta (ms). Sempre limitado: nunca uma releitura atrás da outra.
export function esperaAteReler(estado: EstadoFuncionamento, agora: Date): number {
  const alvo = momentoDaProximaVirada(estado, agora);
  if (!alvo) return ESPERA_MAXIMA_MS;
  const espera = alvo.getTime() - agora.getTime() + FOLGA_MS;
  if (espera > 0) return Math.min(espera, ESPERA_MAXIMA_MS);
  // A virada já passou no relógio do aparelho e o servidor ainda não virou: pequena diferença de relógio
  // tenta de novo em 1 min; diferença grande (outro fuso) não vira consulta a cada minuto.
  return -espera < 5 * 60_000 ? NOVA_TENTATIVA_MS : SEM_PREVISAO_MS;
}
