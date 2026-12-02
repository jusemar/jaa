import type { Banco } from "@jaa/banco";
import { agendamentos } from "@jaa/banco/schema";
import { and, desc, eq, isNotNull, lt, ne } from "drizzle-orm";
import {
  TAMANHO_PAGINA_AGENDAMENTOS,
  consultaDiasDisponiveisSchema,
  consultaDisponibilidadeSchema,
  cancelarAtendimentoEntradaSchema,
  concluirAtendimentoEntradaSchema,
  podeAlterarAgendamento,
  podeConcluir,
  podeMarcarNaoCompareceu,
  provedorPodeCancelar,
  consultaListaAgendamentosSchema,
  dataLocalDoInstante,
  reagendarAgendamentoEntradaSchema,
  type CodigoErroApi,
  type DetalheAgendamento,
  type DiasParaReagendar,
  type DisponibilidadeServico,
  type ListaAgendamentos,
  type ListaAgendamentosPaginada,
  type PapelNoAgendamento,
} from "@jaa/contratos";
import { contextoDoVinculoParaReagendar } from "../../equipe/repositorios/repositorio-vinculos.js";
import { registrarFinanceiroDaConclusao } from "../../financeiro/casos-de-uso/conclusao-financeira.js";
import { diasComHorarioNoMes, horariosLivresDoServico, type ServicoDoMotor } from "../../profissionais/casos-de-uso/consultar-disponibilidade.js";
import { buscarServicoAgendavel } from "../../profissionais/repositorios/repositorio-disponibilidade.js";
import { restricaoViolada } from "../../profissionais/repositorios/repositorio-oferta-profissional.js";
import { avisarParte, publicarAvisos } from "../lib/avisos-agendamento.js";
import { publicarCardDoAgendamento, type DependenciasCard } from "../lib/card-na-conversa.js";
import type { NotificacaoRegistro } from "../../notificacoes/repositorios/repositorio-notificacoes.js";
import { serializarAgendamento, serializarHistorico, serializarHistoricoOperacional } from "../lib/serializar-agendamento.js";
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

/** Atraso que afeta o atendimento: outro, antes dele na mesma agenda, ainda em atendimento além do previsto. */
async function atrasoQueAfeta(banco: Executor, agendamento: { id: string; agendaId: string; inicio: Date; status: string; inicioRealEm: Date | null }, agora: Date): Promise<number | null> {
  if (agendamento.status !== "confirmado" || agendamento.inicioRealEm) return null;
  const [linha] = await banco
    .select({ fim: agendamentos.fim })
    .from(agendamentos)
    .where(and(eq(agendamentos.agendaId, agendamento.agendaId), eq(agendamentos.status, "confirmado"), isNotNull(agendamentos.inicioRealEm), lt(agendamentos.fim, agora), lt(agendamentos.inicio, agendamento.inicio), ne(agendamentos.id, agendamento.id)))
    .orderBy(desc(agendamentos.fim))
    .limit(1);
  return linha ? Math.floor((agora.getTime() - linha.fim.getTime()) / 60_000) : null;
}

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

/*
 * Quem é avisado: TODAS as outras partes de quem agiu — cliente e profissional e, no atendimento marcado por
 * EMPRESA, também a empresa. Para o cliente, a "outra parte" do texto é quem o atende (a empresa, quando foi
 * por ela); para o profissional e a empresa, é o cliente.
 */
export function partesDoAviso(atual: AgendamentoComPartes, quemAgiu: PapelNoAgendamento) {
  const empresa = atual.empresa?.identidadeId ? { identidadeId: atual.empresa.identidadeId, nomeExibicao: atual.empresa.nomeExibicao ?? "" } : null;
  const partes: Array<{ para: PapelNoAgendamento; destinatario: { identidadeId: string; nomeExibicao: string }; outraParte: { identidadeId: string; nomeExibicao: string } }> = [
    { para: "cliente", destinatario: atual.cliente, outraParte: empresa ?? atual.profissional },
    { para: "profissional", destinatario: atual.profissional, outraParte: atual.cliente },
    ...(empresa ? [{ para: "empresa" as const, destinatario: empresa, outraParte: atual.cliente }] : []),
  ];
  return partes.filter((parte) => parte.para !== quemAgiu);
}

/**
 * Por onde o motor recalcula ESTE agendamento: direto, o serviço agendável de hoje; marcado pela EMPRESA, a
 * grade VIGENTE do vínculo (que precisa continuar ativo) com as regras da empresa e a ocupação da pessoa.
 * Sempre com a duração CONTRATADA (snapshot). null = não há mais para onde mover.
 */
export async function motorDoAgendamento(banco: Executor, linha: AgendamentoComPartes): Promise<ServicoDoMotor | null> {
  const { agendamento } = linha;
  if (agendamento.vinculoId) {
    const vinculo = await contextoDoVinculoParaReagendar(banco, agendamento.vinculoId);
    if (!vinculo || vinculo.status !== "ativo" || !vinculo.propostaId) return null;
    return {
      oferta: { propostaId: vinculo.propostaId, agendaEmpresaId: vinculo.agendaEmpresaId, fusoProfissional: vinculo.fusoProfissional, vinculoId: agendamento.vinculoId },
      agendaId: agendamento.agendaId,
      fusoHorario: vinculo.fusoHorario,
      duracaoMinutos: agendamento.duracaoMinutos,
    };
  }
  if (!agendamento.servicoOferecidoId) return null;
  const servico = await buscarServicoAgendavel(banco, linha.profissional.identidadeId, agendamento.servicoOferecidoId);
  return servico ? { ...servico, duracaoMinutos: agendamento.duracaoMinutos } : null;
}

const SEM_PARA_ONDE_MOVER = "Este serviço não está recebendo agendamentos no momento.";

export type Lado = { papel: PapelNoAgendamento; identidadeId: string };

type Erro =
  | { tipo: "nao-encontrado" }
  | { tipo: "transicao-invalida" }
  | { tipo: "ainda-nao-comecou" }
  // Cliente depois do seu prazo, ou profissional a partir do início: não cancela nem reagenda.
  | { tipo: "prazo-encerrado" }
  | { tipo: "horario-indisponivel"; mensagem?: string }
  | { tipo: "dados-invalidos"; mensagem: string }
  // O cliente tentou "Cheguei" longe do horário.
  | { tipo: "fora-da-janela" }
  // O encaixe/extra passa por cima do próximo compromisso: quem administra precisa confirmar.
  | { tipo: "risco"; proximoCompromisso: string | null }
  // A regra financeira do vínculo não permite (desconto além do que este lado pode, vínculo sem condições...).
  | { tipo: "recusado"; codigo: CodigoErroApi; mensagem: string };

export type ResultadoGestao = { tipo: "ok"; detalhe: DetalheAgendamento } | Erro;

const RESTRICAO_CONFLITO = "agendamentos_sem_conflito";

export class Interromper extends Error {
  constructor(readonly erro: Erro) {
    super(erro.tipo);
  }
}

async function detalhe(banco: Executor, linha: AgendamentoComPartes, papel: PapelNoAgendamento, agora: Date): Promise<DetalheAgendamento> {
  const eventos = await listarHistorico(banco, linha.agendamento.id);
  return {
    agendamento: serializarAgendamento(linha, papel, agora),
    historico: serializarHistorico(eventos, linha.agendamento.fusoHorario),
    historicoOperacional: serializarHistoricoOperacional(eventos, linha.agendamento.fusoHorario),
  };
}

async function detalheAtual(banco: Banco, agendamentoId: string, lado: Lado, agora: Date): Promise<ResultadoGestao> {
  const linha = await buscarAgendamentoComPartes(banco, agendamentoId, lado);
  if (!linha) return { tipo: "nao-encontrado" };
  const pronto = await detalhe(banco, linha, lado.papel, agora);
  // Alguém antes dele passou do previsto na mesma agenda: só QUANTO, nunca quem.
  const atraso = await atrasoQueAfeta(banco, linha.agendamento, agora);
  const operacao = pronto.agendamento.operacao;
  if (atraso !== null && operacao && operacao.atrasoMinutos === null) pronto.agendamento.operacao = { ...operacao, atrasoMinutos: atraso };
  return { tipo: "ok", detalhe: pronto };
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

/**
 * AGENDA UNIFICADA da empresa (Próximos e Histórico): os atendimentos dos profissionais pela empresa e os diretos
 * da agenda dela, na MESMA lista paginada. Cada item sai com o papel de quem o administra — "empresa" (marcado
 * pelo vínculo) ou "profissional" (a empresa é a dona da agenda) —, então detalhe e ações seguem pelas portas de
 * sempre. Quem chama já conferiu que a conta opera a empresa (`ver-equipe`).
 */
export async function listarAgendamentosUnificados(
  banco: Banco,
  empresaIdentidadeId: string,
  consulta: unknown,
  agora = new Date(),
): Promise<{ tipo: "ok"; lista: ListaAgendamentosPaginada } | { tipo: "dados-invalidos"; mensagem: string }> {
  const lida = consultaListaAgendamentosSchema.safeParse(consulta);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Consulta inválida." };
  const { situacao, pagina, porPagina = TAMANHO_PAGINA_AGENDAMENTOS, ordem } = lida.data;
  const escopo = { unificadaDaEmpresa: empresaIdentidadeId };
  const [linhas, total] = await Promise.all([
    listarAgendamentosDoLado(banco, escopo, situacao, agora, porPagina + 1, pagina * porPagina, ordem),
    contarAgendamentosDoLado(banco, escopo, situacao, agora),
  ]);
  const itens = linhas.slice(0, porPagina).map((linha) => serializarAgendamento(linha, linha.empresa?.identidadeId === empresaIdentidadeId ? "empresa" : "profissional", agora));
  return { tipo: "ok", lista: { itens, pagina, temMais: linhas.length > porPagina, porPagina, total, totalPaginas: Math.ceil(total / porPagina) } };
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
  const contratado = await motorDoAgendamento(banco, linha);
  if (!contratado) return { tipo: "horario-indisponivel", mensagem: SEM_PARA_ONDE_MOVER } as const;
  return { tipo: "ok", linha, contratado } as const;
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
export async function mudar(
  dependencias: DependenciasCard,
  lado: Lado,
  agendamentoId: string,
  agora: Date,
  alterar: (transacao: Parameters<Parameters<Banco["transaction"]>[0]>[0], atual: AgendamentoComPartes, avisos: Array<NotificacaoRegistro | null>) => Promise<boolean>,
): Promise<ResultadoGestao> {
  const { banco } = dependencias;
  let mudou = false;
  let avisos: Array<NotificacaoRegistro | null> = [];
  // Quem administra o atendimento ANTES da mudança (a troca de profissional muda o dono da agenda).
  let administradores: string[] = [];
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
      administradores = [atual.profissional.identidadeId, ...(atual.empresa?.identidadeId ? [atual.empresa.identidadeId] : [])];
      mudou = await alterar(transacao, atual, avisos);
    });
  } catch (erro) {
    if (erro instanceof Interromper) return erro.erro;
    if (restricaoViolada(erro, "23P01") === RESTRICAO_CONFLITO) return { tipo: "horario-indisponivel" };
    throw erro;
  }
  if (mudou) {
    await publicarCardDoAgendamento(dependencias, agendamentoId, "atualizado");
    await avisarAgendaAtualizada(dependencias, agendamentoId, administradores);
  }
  publicarAvisos(dependencias.eventosMensagens, avisos);
  return detalheAtual(banco, agendamentoId, lado, agora);
}

/**
 * Depois do commit: as telas de quem ADMINISTRA (profissional e empresa, antes e depois da mudança) releem o
 * atendimento sem F5. O cliente acompanha pelo card da conversa, como sempre.
 */
async function avisarAgendaAtualizada(dependencias: DependenciasCard, agendamentoId: string, antes: readonly string[]) {
  const depois = await buscarAgendamentoComPartes(dependencias.banco, agendamentoId);
  const destinatarios = [...new Set([...antes, ...(depois ? [depois.profissional.identidadeId, ...(depois.empresa?.identidadeId ? [depois.empresa.identidadeId] : [])] : [])])];
  if (destinatarios.length > 0) dependencias.eventosMensagens.publicar({ tipo: "agenda-atualizada", agendamentoId, destinatariosIdentidadeIds: destinatarios });
}

export function cancelarAgendamento(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, agora = new Date(), entrada?: unknown): Promise<ResultadoGestao> {
  const lida = cancelarAtendimentoEntradaSchema.safeParse(entrada ?? {});
  if (!lida.success) return Promise.resolve({ tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Motivo inválido." });
  const motivo = lida.data.motivo || null;
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, atual, avisos) => {
    const { agendamento } = atual;
    // Duplo toque: já cancelado volta como está, sem evento repetido.
    if (agendamento.status === "cancelado") return false;
    if (agendamento.status !== "confirmado") throw new Interromper({ tipo: "transicao-invalida" });
    // Conferido com o agendamento TRAVADO: o prazo é o do snapshot dele, no instante deste pedido.
    if (agendamento.inicioRealEm) throw new Interromper({ tipo: "transicao-invalida" });
    const pode = lado.papel === "cliente" ? podeAlterarAgendamento(agendamento, lado.papel, agora) : provedorPodeCancelar(agendamento, agora);
    if (!pode) throw new Interromper({ tipo: "prazo-encerrado" });
    await atualizarAgendamento(transacao, agendamento.id, { status: "cancelado", canceladoEm: agora, canceladoPor: lado.papel, motivoCancelamento: motivo });
    await registrarEvento(transacao, { agendamentoId: agendamento.id, evento: "cancelado", autorIdentidadeId: lado.identidadeId, autorPapel: lado.papel });
    for (const parte of partesDoAviso(atual, lado.papel)) avisos.push(await avisarParte(transacao, { agendamento, ...parte, tipo: "agendamento_cancelado", chave: "cancelado" }));
    return true;
  });
}

// Concluir e "não compareceu": quem ATENDE — o profissional ou, no atendimento marcado por ela, a empresa.
export function encerrarAgendamento(
  dependencias: DependenciasCard,
  lado: Lado,
  agendamentoId: string,
  final: "concluido" | "nao_compareceu",
  agora = new Date(),
  // Só na conclusão: a forma como o cliente pagou (registro) e a conta de quem agiu (auditoria).
  conclusao?: { entrada?: unknown; operadorUsuarioId?: string },
): Promise<ResultadoGestao> {
  if (lado.papel === "cliente") return Promise.resolve({ tipo: "nao-encontrado" });
  const lida = concluirAtendimentoEntradaSchema.safeParse(conclusao?.entrada ?? {});
  if (!lida.success) return Promise.resolve({ tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." });
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, atual) => {
    const { agendamento } = atual;
    // Repetir (duplo toque, retry, dois operadores): o agendamento está TRAVADO, então nada se repete.
    if (agendamento.status === final) return false;
    if (agendamento.status !== "confirmado") throw new Interromper({ tipo: "transicao-invalida" });
    // Em atendimento conclui a qualquer hora; a falta só com a tolerância vencida e sem chegada registrada.
    if (final === "concluido" ? !podeConcluir(agendamento, agora) : !podeMarcarNaoCompareceu(agendamento, agora)) {
      if (final === "nao_compareceu" && (agendamento.chegadaEm || agendamento.inicioRealEm)) throw new Interromper({ tipo: "transicao-invalida" });
      throw new Interromper({ tipo: "ainda-nao-comecou" });
    }
    await atualizarAgendamento(transacao, agendamento.id, final === "concluido" ? { status: final, conclusaoRealEm: agora } : { status: final, naoCompareceuEm: agora });
    await registrarEvento(transacao, { agendamentoId: agendamento.id, evento: final, autorIdentidadeId: lado.identidadeId, autorPapel: lado.papel });
    // Mesma transação: ou o atendimento conclui com o financeiro dele, ou nada acontece. Falta não gera comissão.
    if (final === "concluido" && lado.papel !== "cliente") {
      await registrarFinanceiroDaConclusao(transacao, atual, { lado: lado.papel, identidadeId: lado.identidadeId, operadorUsuarioId: conclusao?.operadorUsuarioId ?? null }, lida.data.formaPagamento ?? null, agora);
    }
    return true;
  });
}

export async function reagendarAgendamento(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, entrada: unknown, agora = new Date()): Promise<ResultadoGestao> {
  const lida = reagendarAgendamentoEntradaSchema.safeParse(entrada);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Horário inválido." };
  const novoInicio = new Date(lida.data.inicio);

  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, atual, avisos) => {
    const { agendamento } = atual;
    if (agendamento.status !== "confirmado") throw new Interromper({ tipo: "transicao-invalida" });
    if (!podeAlterarAgendamento(agendamento, lado.papel, agora)) throw new Interromper({ tipo: "prazo-encerrado" });
    // Mesmo horário de agora: nada a trocar (repetição do mesmo pedido).
    if (agendamento.inicio.getTime() === novoInicio.getTime()) return false;
    // Mesma fila das confirmações: agenda travada, depois a conferência (o agendamento já está travado).
    await travarAgenda(transacao, agendamento.agendaId);
    const contratado = await motorDoAgendamento(transacao, atual);
    if (!contratado) throw new Interromper({ tipo: "horario-indisponivel", mensagem: SEM_PARA_ONDE_MOVER });
    const data = dataLocalDoInstante(novoInicio, contratado.fusoHorario);
    // As MESMAS regras da consulta (`regrasDoLado`): o horário que a tela ofereceu é o que vale aqui.
    const livres = await horariosLivresDoServico(transacao, contratado, data, agora, agendamento.id, regrasDoLado(lado));
    if (!livres.some((horario) => horario.inicio.getTime() === novoInicio.getTime())) throw new Interromper({ tipo: "horario-indisponivel" });
    const novoFim = new Date(novoInicio.getTime() + (agendamento.duracaoMinutos + agendamento.minutosExtras) * 60_000);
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
    for (const parte of partesDoAviso(atual, lado.papel)) {
      avisos.push(await avisarParte(transacao, { agendamento: { ...agendamento, inicio: novoInicio }, ...parte, tipo: "agendamento_reagendado", chave: `reagendado:${eventoId}`, anterior: agendamento.inicio }));
    }
    return true;
  });
}
