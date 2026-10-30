import type { SituacaoEncaixe } from "@jaa/contratos";

/*
 * CABE? — função PURA. Um trecho ocupado é um atendimento (com o intervalo da pessoa) ou um bloqueio.
 * - CONFLITO: o início cai dentro de algo ocupado (ou de um atendimento em andamento, que pode estar passando
 *   do previsto). Aí não há encaixe: duas pessoas não são atendidas ao mesmo tempo;
 * - RISCO: começa livre, mas não termina antes do próximo compromisso. O Jaaa orienta; quem administra decide;
 * - SEGURO: cabe inteiro.
 */

export type TrechoOcupado = { inicio: Date; fim: Date; emAndamento?: boolean };

export type AnaliseDeEncaixe = { situacao: SituacaoEncaixe; proximo: Date | null; minutosLivres: number | null };

const MINUTO = 60_000;

export function classificarEncaixe(entrada: { inicio: Date; duracaoMinutos: number; intervaloMinutos: number; ocupados: readonly TrechoOcupado[]; bloqueios: readonly TrechoOcupado[]; agora: Date }): AnaliseDeEncaixe {
  const inicio = entrada.inicio.getTime();
  const intervalo = entrada.intervaloMinutos * MINUTO;
  const trechos = [
    ...entrada.ocupados.map((trecho) => ({ inicio: trecho.inicio.getTime(), fim: Math.max(trecho.fim.getTime(), trecho.emAndamento ? entrada.agora.getTime() : 0) + intervalo })),
    ...entrada.bloqueios.map((trecho) => ({ inicio: trecho.inicio.getTime(), fim: trecho.fim.getTime() })),
  ];
  const proximo = Math.min(...trechos.filter((trecho) => trecho.inicio > inicio).map((trecho) => trecho.inicio));
  const temProximo = Number.isFinite(proximo);
  const minutosLivres = temProximo ? Math.floor((proximo - inicio) / MINUTO) : null;
  const dados = { proximo: temProximo ? new Date(proximo) : null, minutosLivres };
  if (trechos.some((trecho) => trecho.inicio <= inicio && inicio < trecho.fim)) return { situacao: "conflito", ...dados };
  if (temProximo && inicio + (entrada.duracaoMinutos + entrada.intervaloMinutos) * MINUTO > proximo) return { situacao: "risco", ...dados };
  return { situacao: "seguro", ...dados };
}
