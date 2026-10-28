import type { Banco } from "@jaa/banco";
import {
  TAMANHO_PAGINA_AGENDAMENTOS,
  consultaDiasDisponiveisSchema,
  consultaDisponibilidadeSchema,
  podeAlterarAgendamento,
  consultaListaAgendamentosSchema,
  dataLocalDoInstante,
  reagendarAgendamentoEntradaSchema,
  type DetalheAgendamento,
  type DiasParaReagendar,
  type DisponibilidadeServico,
  type ListaAgendamentos,
  type ListaAgendamentosPaginada,
  type PapelNoAgendamento,
} from "@jaa/contratos";
import { diasComHorarioNoMes, horariosLivresDoServico } from "../../profissionais/casos-de-uso/consultar-disponibilidade.js";
import { buscarServicoAgendavel } from "../../profissionais/repositorios/repositorio-disponibilidade.js";
import { restricaoViolada } from "../../profissionais/repositorios/repositorio-oferta-profissional.js";
import { avisarParte, publicarAvisos } from "../lib/avisos-agendamento.js";
import { publicarCardDoAgendamento, type DependenciasCard } from "../lib/card-na-conversa.js";
import type { NotificacaoRegistro } from "../../notificacoes/repositorios/repositorio-notificacoes.js";
import { serializarAgendamento, serializarHistorico } from "../lib/serializar-agendamento.js";
import {
  atualizarAgendamento,
  buscarAgendamentoComPartes,
  contarAgendamentosDoLado,
  listarAgendamentosDoLado,
  listarHistorico,
  registrarEvento,
  travarAgenda,
  travarAgendamento,
  type AgendamentoComPartes,
  type Executor,
} from "../repositorios/repositorio-agendamentos.js";

/*
 * GESTÃO DO AGENDAMENTO — ver, cancelar, reagendar e encerrar. Sempre de UM LADO: `papel` vem da ROTA
 * (rotas de cliente × rotas de profissional) e a identidade da SESSÃO precisa estar daquele lado no
 * agendamento; de outra pessoa é indistinguível de inexistente.
 *
 * - CANCELAR: cliente ou profissional, só `confirmado`; libera o horário na hora (o motor e o trigger
 *   ignoram cancelados). Repetir o cancelamento devolve o estado atual, sem evento novo.
 * - REAGENDAR: o MESMO agendamento muda de horário, numa transação só: perfil e agendamento travados,
 *   disponibilidade recalculada pelo MESMO motor (ignorando o próprio agendamento, com a duração
 *   CONTRATADA e as regras de QUEM reagenda: o profissional sem a antecedência do cliente) e o trigger
 *   de conflito como última barreira. Se o novo horário não serve, nada muda.
 * - CONCLUIR / NÃO COMPARECEU: só o profissional, só depois que o horário começou.
 * Cada mudança grava o evento no histórico na MESMA transação e, depois do commit, republica o card do
 * agendamento na conversa (o MESMO card, com o estado novo). Repetição sem mudança não republica.
 * Cancelar e reagendar também AVISAM a outra parte (notificação do Jaaa, na mesma transação); concluir
 * e "não compareceu" não avisam ninguém.
 */

const outroLado = (papel: PapelNoAgendamento): PapelNoAgendamento => (papel === "cliente" ? "profissional" : "cliente");

/** A outra parte de quem agiu, como destinatário do aviso, e quem agiu como "outra parte" do texto. */
function partesDoAviso(atual: AgendamentoComPartes, quemAgiu: PapelNoAgendamento) {
  const para = outroLado(quemAgiu);
  return para === "cliente" ? { para, destinatario: atual.cliente, outraParte: atual.profissional } : { para, destinatario: atual.profissional, outraParte: atual.cliente };
}

type Lado = { papel: PapelNoAgendamento; identidadeId: string };

type Erro =
  | { tipo: "nao-encontrado" }
  | { tipo: "transicao-invalida" }
  | { tipo: "ainda-nao-comecou" }
  // Cliente depois do seu prazo, ou profissional a partir do início: não cancela nem reagenda.
  | { tipo: "prazo-encerrado" }
  | { tipo: "horario-indisponivel"; mensagem?: string }
  | { tipo: "dados-invalidos"; mensagem: string };

export type ResultadoGestao = { tipo: "ok"; detalhe: DetalheAgendamento } | Erro;

const RESTRICAO_CONFLITO = "agendamentos_sem_conflito";

class Interromper extends Error {
  constructor(readonly erro: Erro) {
    super(erro.tipo);
  }
}

async function detalhe(banco: Executor, linha: AgendamentoComPartes, papel: PapelNoAgendamento, agora: Date): Promise<DetalheAgendamento> {
  return {
    agendamento: serializarAgendamento(linha, papel, agora),
    historico: serializarHistorico(await listarHistorico(banco, linha.agendamento.id), linha.agendamento.fusoHorario),
  };
}

async function detalheAtual(banco: Banco, agendamentoId: string, lado: Lado, agora: Date): Promise<ResultadoGestao> {
  const linha = await buscarAgendamentoComPartes(banco, agendamentoId, lado);
  return linha ? { tipo: "ok", detalhe: await detalhe(banco, linha, lado.papel, agora) } : { tipo: "nao-encontrado" };
}

export function obterAgendamento(banco: Banco, lado: Lado, agendamentoId: string, agora = new Date()): Promise<ResultadoGestao> {
  return detalheAtual(banco, agendamentoId, lado, agora);
}

export async function listarAgendamentos(
  banco: Banco,
  lado: Lado,
  consulta: unknown,
  agora = new Date(),
): Promise<{ tipo: "ok"; lista: ListaAgendamentos | ListaAgendamentosPaginada } | { tipo: "dados-invalidos"; mensagem: string }> {
  const lida = consultaListaAgendamentosSchema.safeParse(consulta);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Consulta inválida." };
  const { situacao, pagina, porPagina, ordem } = lida.data;
  // Sem `porPagina`: páginas de sempre e a resposta de sempre (apps já instalados dependem dela).
  const tamanho = porPagina ?? TAMANHO_PAGINA_AGENDAMENTOS;
  const [linhas, total] = await Promise.all([
    listarAgendamentosDoLado(banco, lado, situacao, agora, tamanho + 1, pagina * tamanho, ordem),
    porPagina ? contarAgendamentosDoLado(banco, lado, situacao, agora) : Promise.resolve(null),
  ]);
  const lista: ListaAgendamentos = {
    itens: linhas.slice(0, tamanho).map((linha) => serializarAgendamento(linha, lado.papel, agora)),
    pagina,
    temMais: linhas.length > tamanho,
  };
  if (porPagina === undefined || total === null) return { tipo: "ok", lista };
  return { tipo: "ok", lista: { ...lista, porPagina, total, totalPaginas: Math.ceil(total / porPagina) } };
}

/*
 * REGRAS DE QUEM REAGENDA = o lado da ROTA (nunca o corpo do pedido): o cliente segue todas as regras do
 * marcar online; o profissional não fica preso à antecedência mínima — que é só para o cliente —, mas
 * continua com grade, duração, bloqueios, intervalo, ocupação, janela e nunca no passado. A CONSULTA
 * (horários e dias) e a GRAVAÇÃO usam a mesma regra: o que a tela mostra é o que o servidor aceita.
 */
const regrasDoLado = (lado: Lado) => lado.papel;

/**
 * O que o motor precisa para reagendar ESTE agendamento: o serviço agendável de hoje (se o profissional
 * desligou o agendamento ou o serviço, não há para onde mover) com a duração CONTRATADA (snapshot do
 * agendamento, não a do catálogo atual). Só para quem pode reagendar agora (lado, estado e prazo).
 */
async function contextoDoReagendamento(banco: Banco, lado: Lado, agendamentoId: string, agora: Date) {
  const linha = await buscarAgendamentoComPartes(banco, agendamentoId, lado);
  if (!linha) return { tipo: "nao-encontrado" } as const;
  if (linha.agendamento.status !== "confirmado") return { tipo: "transicao-invalida" } as const;
  if (!podeAlterarAgendamento(linha.agendamento, lado.papel, agora)) return { tipo: "prazo-encerrado" } as const;
  const servico = await buscarServicoAgendavel(banco, linha.profissional.identidadeId, linha.agendamento.servicoOferecidoId);
  if (!servico) return { tipo: "horario-indisponivel", mensagem: "Este serviço não está recebendo agendamentos no momento." } as const;
  return { tipo: "ok", linha, contratado: { ...servico, duracaoMinutos: linha.agendamento.duracaoMinutos } } as const;
}

/**
 * Horários para REAGENDAR numa data: os mesmos da agenda pública, mas com a duração CONTRATADA, sem
 * contar o próprio agendamento como ocupação e com as regras de quem reagenda.
 */
export async function horariosParaReagendar(
  banco: Banco,
  lado: Lado,
  agendamentoId: string,
  consulta: unknown,
  agora = new Date(),
): Promise<{ tipo: "ok"; disponibilidade: DisponibilidadeServico } | Erro> {
  const lida = consultaDisponibilidadeSchema.safeParse(consulta);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Data inválida." };
  const contexto = await contextoDoReagendamento(banco, lado, agendamentoId, agora);
  if (contexto.tipo !== "ok") return contexto;
  const { linha, contratado } = contexto;
  const { data } = lida.data;
  const horarios = await horariosLivresDoServico(banco, contratado, data, agora, linha.agendamento.id, regrasDoLado(lado));
  return {
    tipo: "ok",
    disponibilidade: {
      data,
      fusoHorario: contratado.fusoHorario,
      duracaoMinutos: contratado.duracaoMinutos,
      horarios: horarios.map((horario) => ({ hora: horario.hora, inicio: horario.inicio.toISOString() })),
    },
  };
}

/**
 * Dias para REAGENDAR num mês (o calendário): o MESMO cálculo do novo agendamento (`diasComHorarioNoMes`),
 * com a duração contratada, sem o próprio agendamento e com as regras de quem reagenda.
 */
export async function diasParaReagendar(
  banco: Banco,
  lado: Lado,
  agendamentoId: string,
  consulta: unknown,
  agora = new Date(),
): Promise<{ tipo: "ok"; dias: DiasParaReagendar } | Erro> {
  const lida = consultaDiasDisponiveisSchema.safeParse(consulta);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Mês inválido." };
  const contexto = await contextoDoReagendamento(banco, lado, agendamentoId, agora);
  if (contexto.tipo !== "ok") return contexto;
  const { linha, contratado } = contexto;
  const { mes } = lida.data;
  const { datas, primeiraData, ultimaData } = await diasComHorarioNoMes(banco, contratado, mes, agora, linha.agendamento.id, regrasDoLado(lado));
  return { tipo: "ok", dias: { mes, fusoHorario: contratado.fusoHorario, duracaoMinutos: contratado.duracaoMinutos, datas, primeiraData, ultimaData } };
}

/**
 * Executa uma mudança numa transação com o agendamento travado; erro de regra desfaz tudo. `alterar`
 * devolve se mudou algo (repetição = false).
 */
async function mudar(
  dependencias: DependenciasCard,
  lado: Lado,
  agendamentoId: string,
  agora: Date,
  alterar: (transacao: Parameters<Parameters<Banco["transaction"]>[0]>[0], atual: AgendamentoComPartes, avisos: Array<NotificacaoRegistro | null>) => Promise<boolean>,
): Promise<ResultadoGestao> {
  const { banco } = dependencias;
  let mudou = false;
  let avisos: Array<NotificacaoRegistro | null> = [];
  try {
    await banco.transaction(async (transacao) => {
      // Lado conferido ANTES de travar: ninguém espera na fila de um agendamento que não é seu.
      const visto = await buscarAgendamentoComPartes(transacao, agendamentoId, lado);
      if (!visto) throw new Interromper({ tipo: "nao-encontrado" });
      await travarAgendamento(transacao, agendamentoId);
      const atual = await buscarAgendamentoComPartes(transacao, agendamentoId, lado);
      if (!atual) throw new Interromper({ tipo: "nao-encontrado" });
      // Uma tentativa nova da transação (se houver) recomeça a lista de avisos.
      avisos = [];
      mudou = await alterar(transacao, atual, avisos);
    });
  } catch (erro) {
    if (erro instanceof Interromper) return erro.erro;
    if (restricaoViolada(erro, "23P01") === RESTRICAO_CONFLITO) return { tipo: "horario-indisponivel" };
    throw erro;
  }
  if (mudou) await publicarCardDoAgendamento(dependencias, agendamentoId, "atualizado");
  publicarAvisos(dependencias.eventosMensagens, avisos);
  return detalheAtual(banco, agendamentoId, lado, agora);
}

export function cancelarAgendamento(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, agora = new Date()): Promise<ResultadoGestao> {
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, atual, avisos) => {
    const { agendamento } = atual;
    // Duplo toque: já cancelado volta como está, sem evento repetido.
    if (agendamento.status === "cancelado") return false;
    if (agendamento.status !== "confirmado") throw new Interromper({ tipo: "transicao-invalida" });
    // Conferido com o agendamento TRAVADO: o prazo é o do snapshot dele, no instante deste pedido.
    if (!podeAlterarAgendamento(agendamento, lado.papel, agora)) throw new Interromper({ tipo: "prazo-encerrado" });
    await atualizarAgendamento(transacao, agendamento.id, { status: "cancelado", canceladoEm: agora, canceladoPor: lado.papel });
    await registrarEvento(transacao, { agendamentoId: agendamento.id, evento: "cancelado", autorIdentidadeId: lado.identidadeId, autorPapel: lado.papel });
    avisos.push(await avisarParte(transacao, { agendamento, ...partesDoAviso(atual, lado.papel), tipo: "agendamento_cancelado", chave: "cancelado" }));
    return true;
  });
}

export function encerrarAgendamento(dependencias: DependenciasCard, profissionalIdentidadeId: string, agendamentoId: string, final: "concluido" | "nao_compareceu", agora = new Date()): Promise<ResultadoGestao> {
  const lado: Lado = { papel: "profissional", identidadeId: profissionalIdentidadeId };
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, { agendamento }) => {
    if (agendamento.status === final) return false;
    if (agendamento.status !== "confirmado") throw new Interromper({ tipo: "transicao-invalida" });
    if (agendamento.inicio.getTime() > agora.getTime()) throw new Interromper({ tipo: "ainda-nao-comecou" });
    await atualizarAgendamento(transacao, agendamento.id, { status: final });
    await registrarEvento(transacao, { agendamentoId: agendamento.id, evento: final, autorIdentidadeId: profissionalIdentidadeId, autorPapel: "profissional" });
    return true;
  });
}

export async function reagendarAgendamento(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, entrada: unknown, agora = new Date()): Promise<ResultadoGestao> {
  const lida = reagendarAgendamentoEntradaSchema.safeParse(entrada);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Horário inválido." };
  const novoInicio = new Date(lida.data.inicio);

  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, atual, avisos) => {
    const { agendamento, profissional } = atual;
    if (agendamento.status !== "confirmado") throw new Interromper({ tipo: "transicao-invalida" });
    if (!podeAlterarAgendamento(agendamento, lado.papel, agora)) throw new Interromper({ tipo: "prazo-encerrado" });
    // Mesmo horário de agora: nada a trocar (repetição do mesmo pedido).
    if (agendamento.inicio.getTime() === novoInicio.getTime()) return false;
    // Mesma fila das confirmações: agenda travada, depois a conferência (o agendamento já está travado).
    await travarAgenda(transacao, agendamento.agendaId);
    const servico = await buscarServicoAgendavel(transacao, profissional.identidadeId, agendamento.servicoOferecidoId);
    if (!servico) throw new Interromper({ tipo: "horario-indisponivel", mensagem: "Este serviço não está recebendo agendamentos no momento." });
    const contratado = { ...servico, duracaoMinutos: agendamento.duracaoMinutos };
    const data = dataLocalDoInstante(novoInicio, servico.fusoHorario);
    // As MESMAS regras da consulta (`regrasDoLado`): o horário que a tela ofereceu é o que vale aqui.
    const livres = await horariosLivresDoServico(transacao, contratado, data, agora, agendamento.id, regrasDoLado(lado));
    if (!livres.some((horario) => horario.inicio.getTime() === novoInicio.getTime())) throw new Interromper({ tipo: "horario-indisponivel" });
    const novoFim = new Date(novoInicio.getTime() + agendamento.duracaoMinutos * 60_000);
    await atualizarAgendamento(transacao, agendamento.id, { inicio: novoInicio, fim: novoFim });
    const eventoId = await registrarEvento(transacao, {
      agendamentoId: agendamento.id,
      evento: "reagendado",
      autorIdentidadeId: lado.identidadeId,
      autorPapel: lado.papel,
      inicioAnterior: agendamento.inicio,
      fimAnterior: agendamento.fim,
      inicioNovo: novoInicio,
      fimNovo: novoFim,
    });
    // Um aviso por reagendamento (a chave é o evento do histórico), com o horário de antes e o novo.
    avisos.push(
      await avisarParte(transacao, { agendamento: { ...agendamento, inicio: novoInicio }, ...partesDoAviso(atual, lado.papel), tipo: "agendamento_reagendado", chave: `reagendado:${eventoId}`, anterior: agendamento.inicio }),
    );
    return true;
  });
}
