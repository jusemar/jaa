import { FUSOS_HORARIOS_BRASIL, bloqueioAgendaEntradaSchema, rotuloAntecedencia, rotuloIntervalo, textoJanelaAgendamento, type AgendaDoDono, type BloqueioAgendaEntrada } from "@jaa/contratos";

/*
 * AGENDA PROFISSIONAL — regras de TELA, puras e testáveis: as escolhas dos seletores e o formulário de
 * bloqueio. A API valida tudo de novo (inclusive "não pode ser no passado", no fuso do perfil).
 * As MESMAS da Web (`apps/web/.../agenda-profissional.ts`): os apps não importam código um do outro,
 * então o arquivo é copiado; mudou lá, muda aqui.
 */

/** As opções do seletor, incluindo o valor salvo quando ele não é uma delas (nunca some da tela). */
export function opcoesComAtual(opcoes: readonly number[], atual: number): number[] {
  return [...new Set([...opcoes, atual])].sort((a, b) => a - b);
}

export const rotuloJanela = (dias: number) => (dias === 1 ? "1 dia" : `${dias} dias`);

/** Fusos do Brasil, mais o salvo quando for outro nome IANA válido. */
export function opcoesFuso(atual: string): { fuso: string; rotulo: string }[] {
  const lista: { fuso: string; rotulo: string }[] = FUSOS_HORARIOS_BRASIL.map((item) => ({ ...item }));
  return lista.some((item) => item.fuso === atual) ? lista : [...lista, { fuso: atual, rotulo: atual }];
}

// O que está nos campos do formulário de bloqueio (datas já em AAAA-MM-DD; vazio = não preenchido).
export interface RascunhoBloqueio {
  tipo: "dia" | "horario";
  dataInicio: string;
  dataFim: string;
  horaInicio: string;
  horaFim: string;
  motivo: string;
}

export const RASCUNHO_BLOQUEIO_VAZIO: RascunhoBloqueio = { tipo: "dia", dataInicio: "", dataFim: "", horaInicio: "", horaFim: "", motivo: "" };

/** Campos → entrada da API. Dia inteiro ignora as horas; horário vale para uma data só. */
export function entradaDoBloqueio(rascunho: RascunhoBloqueio): { ok: true; entrada: BloqueioAgendaEntrada } | { ok: false; erro: string } {
  if (rascunho.dataInicio === "") return { ok: false, erro: "Escolha a data." };
  if (rascunho.tipo === "horario" && (rascunho.horaInicio === "" || rascunho.horaFim === "")) return { ok: false, erro: "Informe o início e o fim do horário." };
  const entrada: BloqueioAgendaEntrada = {
    dataInicio: rascunho.dataInicio,
    ...(rascunho.tipo === "dia" && rascunho.dataFim !== "" ? { dataFim: rascunho.dataFim } : {}),
    ...(rascunho.tipo === "horario" ? { horaInicio: rascunho.horaInicio, horaFim: rascunho.horaFim } : {}),
    ...(rascunho.motivo.trim() !== "" ? { motivo: rascunho.motivo } : {}),
  };
  const lido = bloqueioAgendaEntradaSchema.safeParse(entrada);
  return lido.success ? { ok: true, entrada } : { ok: false, erro: lido.error.issues[0]?.message ?? "Bloqueio inválido." };
}

/** Linha do Resumo: "1 hora de antecedência · hoje e os próximos 30 dias · sem intervalo · 2 bloqueios". */
export function resumoAgenda(agenda: Pick<AgendaDoDono, "antecedenciaMinimaMinutos" | "janelaMaximaDias" | "intervaloMinutos" | "bloqueios">): string {
  const antecedencia = agenda.antecedenciaMinimaMinutos === 0 ? "sem antecedência" : `${rotuloAntecedencia(agenda.antecedenciaMinimaMinutos)} de antecedência`;
  const intervalo = agenda.intervaloMinutos === 0 ? "sem intervalo" : `intervalo de ${rotuloIntervalo(agenda.intervaloMinutos)}`;
  const bloqueios = agenda.bloqueios.length === 0 ? [] : [agenda.bloqueios.length === 1 ? "1 bloqueio" : `${agenda.bloqueios.length} bloqueios`];
  return [antecedencia, textoJanelaAgendamento(agenda.janelaMaximaDias), intervalo, ...bloqueios].join(" · ");
}
