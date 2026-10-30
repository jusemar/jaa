import { acoesPermitidas, dataLocalDoInstante, limiteAlteracaoCliente, podeAlterarAgendamento, horarioLocal, type Agendamento, type EventoHistoricoAgendamento, type PapelNoAgendamento } from "@jaa/contratos";
import type { AgendamentoComPartes, listarHistorico } from "../repositorios/repositorio-agendamentos.js";

/*
 * O agendamento como cada LADO o vê — o MESMO formato para cliente e profissional, só com dados que já
 * são públicos das duas partes. Dia e hora LOCAIS saem do fuso gravado no agendamento (o combinado).
 */

const local = (instante: Date, fuso: string) => ({ data: dataLocalDoInstante(instante, fuso), hora: horarioLocal(instante, fuso).hora });

export function serializarAgendamento({ agendamento, profissional, cliente, empresa }: AgendamentoComPartes, papel: PapelNoAgendamento, agora: Date): Agendamento {
  return {
    id: agendamento.id,
    status: agendamento.status,
    inicio: agendamento.inicio.toISOString(),
    fim: agendamento.fim.toISOString(),
    ...local(agendamento.inicio, agendamento.fusoHorario),
    fusoHorario: agendamento.fusoHorario,
    servico: { nome: agendamento.servicoNome, precoCentavos: agendamento.precoCentavos, duracaoMinutos: agendamento.duracaoMinutos },
    atividade: { nome: agendamento.atividadeNome },
    profissional,
    cliente,
    // Marcado por uma empresa (vínculo): qual — o profissional e o cliente sabem por onde foi.
    empresa: empresa?.identidadeId ? { identidadeId: empresa.identidadeId, nomeExibicao: empresa.nomeExibicao ?? "", nomeUsuario: empresa.nomeUsuario ?? "" } : null,
    observacao: agendamento.observacao,
    criadoEm: agendamento.criadoEm.toISOString(),
    papel,
    cancelamento: agendamento.canceladoEm && agendamento.canceladoPor ? { por: agendamento.canceladoPor, em: agendamento.canceladoEm.toISOString() } : null,
    acoes: acoesPermitidas(agendamento, papel, agora),
    // Para o cliente, enquanto ainda pode alterar: até quando. Depois do prazo, nada (não promete o que já não vale).
    alteracaoClienteAte:
      papel === "cliente" && podeAlterarAgendamento(agendamento, "cliente", agora)
        ? { instante: limiteAlteracaoCliente(agendamento).toISOString(), ateOInicio: agendamento.antecedenciaAlteracaoClienteMinutos === 0 }
        : null,
  };
}

/** Eventos em ordem; quem fez aparece só como LADO (cliente/profissional), nunca por id interno. */
export function serializarHistorico(eventos: Awaited<ReturnType<typeof listarHistorico>>, fuso: string): EventoHistoricoAgendamento[] {
  return eventos.map((evento) => ({
    evento: evento.evento,
    em: evento.criadoEm.toISOString(),
    por: evento.autorPapel,
    anterior: evento.inicioAnterior ? local(evento.inicioAnterior, fuso) : null,
    novo: evento.inicioNovo ? local(evento.inicioNovo, fuso) : null,
  }));
}
