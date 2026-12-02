import {
  EVENTOS_AGENDAMENTO,
  acoesOperacionais,
  acoesPermitidas,
  ladoPodeConcederDesconto,
  dataLocalDoInstante,
  etapaDoAtendimento,
  limiteAlteracaoCliente,
  minutosDeAtraso,
  podeAlterarAgendamento,
  horarioLocal,
  type Agendamento,
  type EventoAgendamento,
  type EventoHistoricoAgendamento,
  type EventoHistoricoOperacional,
  type OperacaoAtendimento,
  type PapelNoAgendamento,
} from "@jaa/contratos";
import type { AgendamentoComPartes, listarHistorico } from "../repositorios/repositorio-agendamentos.js";

/*
 * O agendamento como cada LADO o vê — o MESMO formato para cliente e profissional, só com dados que já
 * são públicos das duas partes. Dia e hora LOCAIS saem do fuso gravado no agendamento (o combinado).
 */

const local = (instante: Date, fuso: string) => ({ data: dataLocalDoInstante(instante, fuso), hora: horarioLocal(instante, fuso).hora });

function operacaoDoAtendimento(linha: AgendamentoComPartes, papel: PapelNoAgendamento, agora: Date): OperacaoAtendimento {
  const { agendamento, extras, ofertaPendente } = linha;
  const etapa = etapaDoAtendimento(agendamento);
  const totalCentavos = agendamento.precoCentavos + extras.filter((extra) => extra.situacao === "autorizado").reduce((total, extra) => total + extra.precoCentavos, 0);
  const { descontoAtivo, regrasDesconto, pagamentoRegistrado } = linha;
  const descontoAplicado = descontoAtivo?.situacao === "aplicado" ? descontoAtivo.valorCentavos : 0;
  const novo = ofertaPendente?.novoInicio ? local(new Date(ofertaPendente.novoInicio), agendamento.fusoHorario) : null;
  return {
    etapa,
    // Cliente sem conta (0078): retorno é só para quem tem conta (o servidor recusa); o resto da operação vale igual.
    acoes: acoesOperacionais(agendamento, papel, agora).filter((acao) => agendamento.clienteIdentidadeId !== null || acao !== "agendar_retorno"),
    chegadaEm: agendamento.chegadaEm?.toISOString() ?? null,
    chegadaPor: agendamento.chegadaPor,
    inicioRealEm: agendamento.inicioRealEm?.toISOString() ?? null,
    inicioRealPor: agendamento.inicioRealPor,
    conclusaoRealEm: agendamento.conclusaoRealEm?.toISOString() ?? null,
    atrasoMinutos: minutosDeAtraso(agendamento, agora),
    encaixe: agendamento.encaixe,
    riscoAceito: agendamento.riscoAceitoEm !== null,
    aceitaOutroProfissional: agendamento.aceitaOutroProfissional,
    profissionalOriginal: linha.profissionalOriginalNome,
    motivoCancelamento: agendamento.motivoCancelamento,
    extras,
    totalCentavos,
    ofertaPendente: ofertaPendente ? { id: ofertaPendente.id, tipo: ofertaPendente.tipo, novaData: novo?.data ?? null, novaHora: novo?.hora ?? null, profissionalNome: ofertaPendente.profissionalNome } : null,
    retornoDeId: agendamento.retornoDeId,
    // Só para quem administra e só depois de concluído: o que já vem preenchido em "Agendar retorno".
    retorno: papel !== "cliente" && etapa === "concluido" && agendamento.clienteIdentidadeId !== null ? { ofertaId: linha.ofertaRetornoId, servicoId: agendamento.servicoOferecidoId, empresaId: linha.vinculo?.empresaId ?? null } : null,
    // O que o cliente paga é dele também; o snapshot manda depois de concluído.
    descontoCentavos: pagamentoRegistrado?.descontoCentavos ?? descontoAplicado,
    cobradoCentavos: pagamentoRegistrado?.cobradoCentavos ?? Math.max(totalCentavos - descontoAplicado, 0),
    formaPagamento: pagamentoRegistrado?.formaPagamento ?? null,
    pagamentoRegistrado: pagamentoRegistrado !== null,
    // Pedido de desconto e limites são entre empresa e profissional: o cliente nunca os recebe.
    financeiro:
      papel === "cliente" || !regrasDesconto
        ? null
        : {
            podeConcederDesconto: agendamento.status === "confirmado" && !descontoAtivo && ladoPodeConcederDesconto(regrasDesconto.quem, papel),
            limiteDescontoBp: regrasDesconto.limiteBp,
            desconto: descontoAtivo
              ? {
                  id: descontoAtivo.id,
                  situacao: descontoAtivo.situacao,
                  valorCentavos: descontoAtivo.valorCentavos,
                  por: descontoAtivo.por,
                  aprovadoPor: descontoAtivo.aprovadoPor,
                  em: new Date(descontoAtivo.em).toISOString(),
                  motivo: descontoAtivo.motivo,
                  podeResponder: agendamento.status === "confirmado" && descontoAtivo.situacao === "pendente" && descontoAtivo.por !== papel,
                  podeRetirar: agendamento.status === "confirmado" && descontoAtivo.por === papel,
                }
              : null,
          },
  };
}

export function serializarAgendamento(linha: AgendamentoComPartes, papel: PapelNoAgendamento, agora: Date): Agendamento {
  const { agendamento, profissional, cliente, empresa } = linha;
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
    // Cliente sem conta (0078): nome e telefone para quem administra (o cliente sem conta nunca é a sessão).
    ...(agendamento.clienteIdentidadeId === null && agendamento.clienteExternoNome !== null && papel !== "cliente"
      ? { clienteExterno: { nome: agendamento.clienteExternoNome, telefone: agendamento.clienteExternoTelefone } }
      : {}),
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
    operacao: operacaoDoAtendimento(linha, papel, agora),
  };
}

/** Eventos em ordem; quem fez aparece só como LADO (cliente/profissional), nunca por id interno. */
export function serializarHistorico(eventos: Awaited<ReturnType<typeof listarHistorico>>, fuso: string): EventoHistoricoAgendamento[] {
  // Só os eventos que o app 0.7.0 sabe descrever; os da operação vão em `historicoOperacional`.
  const conhecidos = eventos.filter((evento): evento is typeof evento & { evento: EventoAgendamento } => (EVENTOS_AGENDAMENTO as readonly string[]).includes(evento.evento));
  return conhecidos.map((evento) => ({
    evento: evento.evento,
    em: evento.criadoEm.toISOString(),
    por: evento.autorPapel,
    anterior: evento.inicioAnterior ? local(evento.inicioAnterior, fuso) : null,
    novo: evento.inicioNovo ? local(evento.inicioNovo, fuso) : null,
  }));
}

/** Todos os eventos, com os da operação (o que os apps atuais mostram). */
export function serializarHistoricoOperacional(eventos: Awaited<ReturnType<typeof listarHistorico>>, fuso: string): EventoHistoricoOperacional[] {
  return eventos.map((evento) => ({
    evento: evento.evento,
    em: evento.criadoEm.toISOString(),
    por: evento.autorPapel,
    anterior: evento.inicioAnterior ? local(evento.inicioAnterior, fuso) : null,
    novo: evento.inicioNovo ? local(evento.inicioNovo, fuso) : null,
    detalhe: evento.detalhe,
  }));
}
