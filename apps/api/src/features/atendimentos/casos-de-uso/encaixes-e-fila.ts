import type { Banco } from "@jaa/banco";
import {
  adicionarNaFilaEntradaSchema,
  atenderDaFilaEntradaSchema,
  chamarProximoEntradaSchema,
  consultaEncaixeSchema,
  entrarNaFilaEntradaSchema,
  horarioLocal,
  registrarEncaixeEntradaSchema,
  trocarNaFilaEntradaSchema,
  type Agendamento,
  type AnaliseEncaixe,
  type EntradaFila,
  type MinhaEntradaFila,
  type PapelNoAgendamento,
} from "@jaa/contratos";
import { servicosOferecidos } from "@jaa/banco/schema";
import { eq } from "drizzle-orm";
import type { Lado } from "../../agendamentos/casos-de-uso/gerir-agendamento.js";
import { avisarParte, publicarAvisos } from "../../agendamentos/lib/avisos-agendamento.js";
import { gravarCardDoAgendamento, publicarCardDoAgendamento, type DependenciasCard } from "../../agendamentos/lib/card-na-conversa.js";
import { serializarAgendamento } from "../../agendamentos/lib/serializar-agendamento.js";
import {
  buscarAgendamentoComPartes,
  buscarAgendamentoExternoPorTentativa, buscarAgendamentoPorTentativa,
  ehPessoaComConta,
  inserirAgendamento,
  nomesDasIdentidades,
  registrarEvento,
  travarAgenda,
  type Executor,
  type Transacao,
} from "../../agendamentos/repositorios/repositorio-agendamentos.js";
import { buscarAgendaDaIdentidade } from "../../agendas/repositorios/repositorio-agendas.js";
import { garantirContato } from "../../contatos/repositorios/repositorio-contatos.js";
import { empresaQueAgendaPelaEquipe } from "../../equipe/casos-de-uso/agendar-na-equipe.js";
import { buscarOfertaVigente, empresaDaIdentidade, listarOfertasVigentesDaEmpresa, ofertaVigenteDoVinculoParaServico } from "../../equipe/repositorios/repositorio-vinculos.js";
import { inserirNotificacaoFila, type NotificacaoRegistro } from "../../notificacoes/repositorios/repositorio-notificacoes.js";
import { lerConfiguracaoAgenda } from "../../profissionais/repositorios/repositorio-agenda.js";
import { buscarServicoAgendavel } from "../../profissionais/repositorios/repositorio-disponibilidade.js";
import { restricaoViolada } from "../../profissionais/repositorios/repositorio-oferta-profissional.js";
import type { AnaliseDeEncaixe } from "../lib/encaixe.js";
import {
  atualizarEntradaFila,
  buscarEntradaFila,
  inserirEntradaFila,
  listarFilaEmAberto,
  minhasEntradasFila,
  registrarEventoFila,
} from "../repositorios/repositorio-atendimentos.js";
import { analisarNaAgenda } from "./operar-atendimento.js";

/*
 * ENCAIXE E FILA DE ESPERA — o mesmo agendamento de sempre, nascido na hora. Não há segundo sistema: encaixe é um
 * agendamento com `encaixe = true` e a chegada já registrada (card, histórico, snapshot, conflito físico iguais),
 * e atender alguém da fila é registrar esse encaixe. Cliente sem conta segue sendo limitação: nenhuma identidade
 * falsa é criada.
 */

const MINUTO = 60_000;
const umMinutoCheio = (instante: Date) => new Date(Math.floor(instante.getTime() / MINUTO) * MINUTO);

/** O serviço pelo lado de quem administra: a OFERTA vigente pela empresa, ou o serviço da própria agenda. */
type ServicoNaHora = {
  agendaId: string;
  fusoHorario: string;
  fusoProfissional: string;
  duracaoMinutos: number;
  precoCentavos: number;
  nome: string;
  atividadeNome: string;
  prestadorIdentidadeId: string;
  profissional: { identidadeId: string; nomeExibicao: string } | null;
  agendaEmpresa?: { id: string; fuso: string; vinculoId: string } | undefined;
  origem: { servicoOferecidoId: string } | { vinculoId: string; servicoVinculoId: string; agendaId: string };
};

async function servicoDoLado(banco: Executor, lado: Lado, servicoId: string): Promise<ServicoNaHora | null> {
  if (lado.papel === "empresa") {
    const empresaId = await empresaDaIdentidade(banco, lado.identidadeId);
    const oferta = empresaId ? await buscarOfertaVigente(banco, empresaId, servicoId) : null;
    return oferta && deOferta(oferta);
  }
  const servico = await buscarServicoAgendavel(banco, lado.identidadeId, servicoId);
  if (!servico) return null;
  return {
    agendaId: servico.agendaId,
    fusoHorario: servico.fusoHorario,
    fusoProfissional: servico.fusoHorario,
    duracaoMinutos: servico.duracaoMinutos,
    precoCentavos: servico.precoCentavos,
    nome: servico.nome,
    atividadeNome: servico.atividadeNome,
    prestadorIdentidadeId: lado.identidadeId,
    profissional: null,
    origem: { servicoOferecidoId: servico.id },
  };
}

function deOferta(oferta: NonNullable<Awaited<ReturnType<typeof buscarOfertaVigente>>>): ServicoNaHora {
  return {
    agendaId: oferta.agendaId,
    fusoHorario: oferta.fusoHorario,
    fusoProfissional: oferta.fusoProfissional,
    duracaoMinutos: oferta.duracaoMinutos,
    precoCentavos: oferta.precoCentavos,
    nome: oferta.nome,
    atividadeNome: oferta.atividadeNome,
    prestadorIdentidadeId: oferta.empresaIdentidadeId,
    profissional: oferta.profissional,
    agendaEmpresa: { id: oferta.agendaEmpresaId, fuso: oferta.fusoHorario, vinculoId: oferta.vinculoId },
    origem: { vinculoId: oferta.vinculoId, servicoVinculoId: oferta.id, agendaId: oferta.agendaId },
  };
}

const alvoDoServico = (servico: ServicoNaHora) => ({ agendaId: servico.agendaId, fusoProfissional: servico.fusoProfissional, agendaEmpresa: servico.agendaEmpresa });

function paraContrato(analise: AnaliseDeEncaixe, inicio: Date, servico: ServicoNaHora): AnaliseEncaixe {
  return {
    situacao: analise.situacao,
    inicio: inicio.toISOString(),
    hora: horarioLocal(inicio, servico.fusoHorario).hora,
    duracaoMinutos: servico.duracaoMinutos,
    proximoCompromisso: analise.proximo ? horarioLocal(analise.proximo, servico.fusoHorario).hora : null,
    minutosLivres: analise.minutosLivres,
  };
}

/** Cabe? Sem gravar nada: o que a tela mostra antes de confirmar. */
export async function analisarEncaixe(banco: Banco, lado: Lado, consulta: unknown, agora = new Date()): Promise<{ tipo: "ok"; analise: AnaliseEncaixe } | { tipo: "dados-invalidos"; mensagem: string } | { tipo: "servico-nao-encontrado" }> {
  const lida = consultaEncaixeSchema.safeParse(consulta);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Consulta inválida." };
  const servico = await servicoDoLado(banco, lado, lida.data.servicoId);
  if (!servico) return { tipo: "servico-nao-encontrado" };
  const inicio = umMinutoCheio(lida.data.inicio ? new Date(lida.data.inicio) : agora);
  return { tipo: "ok", analise: paraContrato(await analisarNaAgenda(banco, alvoDoServico(servico), inicio, servico.duracaoMinutos, agora), inicio, servico) };
}

export type ResultadoEncaixe =
  | { tipo: "criado"; agendamento: Agendamento }
  | { tipo: "ja-existente"; agendamento: Agendamento }
  | { tipo: "dados-invalidos"; mensagem: string }
  | { tipo: "servico-nao-encontrado" }
  | { tipo: "cliente-nao-encontrado" }
  | { tipo: "conflito" }
  | { tipo: "risco"; analise: AnaliseEncaixe }
  | { tipo: "comunicacao-bloqueada" };

class Recusa extends Error {
  constructor(readonly resultado: ResultadoEncaixe) {
    super(resultado.tipo);
  }
}

/** Dentro de uma transação: a agenda física travada, "cabe?" de novo e a gravação com tudo o que a confirmação grava. */
async function gravarNaHora(
  transacao: Transacao,
  lado: Lado,
  servico: ServicoNaHora,
  // `clienteIdentidadeId` null = cliente SEM conta (0078): nome/telefone no agendamento, sem card nem aviso a ele.
  dados: { idCliente: string; clienteIdentidadeId: string | null; clienteExterno?: { nome: string; telefone: string | null } | undefined; inicio: Date; aceitarRisco: boolean; observacao: string | null; usuarioId: string },
  agora: Date,
): Promise<{ id: string; avisos: Array<NotificacaoRegistro | null> }> {
  await travarAgenda(transacao, servico.agendaId);
  const analise = await analisarNaAgenda(transacao, alvoDoServico(servico), dados.inicio, servico.duracaoMinutos, agora);
  if (analise.situacao === "conflito") throw new Recusa({ tipo: "conflito" });
  if (analise.situacao === "risco" && !dados.aceitarRisco) throw new Recusa({ tipo: "risco", analise: paraContrato(analise, dados.inicio, servico) });
  const { antecedenciaAlteracaoClienteMinutos } = await lerConfiguracaoAgenda(transacao, servico.agendaEmpresa?.id ?? servico.agendaId);
  const risco = analise.situacao === "risco";
  const id = await inserirAgendamento(
    transacao,
    {
      clienteIdentidadeId: dados.clienteIdentidadeId,
      clienteExternoNome: dados.clienteIdentidadeId ? null : (dados.clienteExterno?.nome ?? null),
      clienteExternoTelefone: dados.clienteIdentidadeId ? null : (dados.clienteExterno?.telefone ?? null),
      inicio: dados.inicio,
      fim: new Date(dados.inicio.getTime() + servico.duracaoMinutos * MINUTO),
      servicoNome: servico.nome,
      atividadeNome: servico.atividadeNome,
      precoCentavos: servico.precoCentavos,
      duracaoMinutos: servico.duracaoMinutos,
      fusoHorario: servico.fusoHorario,
      observacao: dados.observacao,
      antecedenciaAlteracaoClienteMinutos,
      idCliente: dados.idCliente,
      encaixe: true,
      // O cliente está ali: a chegada já vale (encaixe para mais tarde fica como agendado comum).
      chegadaEm: dados.inicio.getTime() - agora.getTime() <= 15 * MINUTO ? agora : null,
      chegadaPor: dados.inicio.getTime() - agora.getTime() <= 15 * MINUTO ? lado.papel : null,
      riscoAceitoEm: risco ? agora : null,
    },
    servico.origem,
  );
  await registrarEvento(transacao, { agendamentoId: id, evento: "confirmado", autorIdentidadeId: lado.identidadeId, autorPapel: lado.papel, detalhe: "Encaixe" });
  if (risco) await registrarEvento(transacao, { agendamentoId: id, evento: "risco_aceito", autorIdentidadeId: lado.identidadeId, autorPapel: lado.papel, detalhe: "Encaixe confirmado com aviso de que pode atrasar o próximo atendimento" });
  const resumo = { id, inicio: dados.inicio, fusoHorario: servico.fusoHorario, servicoNome: servico.nome };
  if (!dados.clienteIdentidadeId) {
    // Sem conta: só o profissional fica sabendo (pela empresa); o cliente está ali, sem conversa no Jaaa.
    const cliente = { identidadeId: id, nomeExibicao: dados.clienteExterno?.nome ?? "" };
    return { id, avisos: servico.profissional ? [await avisarParte(transacao, { agendamento: resumo, para: "profissional", destinatario: servico.profissional, outraParte: cliente, tipo: "agendamento_novo", chave: "novo" })] : [] };
  }
  const card = await gravarCardDoAgendamento(transacao, {
    agendamentoId: id,
    clienteIdentidadeId: dados.clienteIdentidadeId,
    profissionalIdentidadeId: servico.prestadorIdentidadeId,
    idCliente: dados.idCliente,
    operadorUsuarioId: dados.usuarioId,
    remetenteIdentidadeId: lado.identidadeId,
  });
  if (card === "bloqueado") throw new Recusa({ tipo: "comunicacao-bloqueada" });
  const nomes = await nomesDasIdentidades(transacao, [dados.clienteIdentidadeId, servico.prestadorIdentidadeId]);
  const cliente = { identidadeId: dados.clienteIdentidadeId, nomeExibicao: nomes.get(dados.clienteIdentidadeId) ?? "" };
  // O profissional precisa saber quando a recepção encaixou alguém; o cliente está ali e vê o card.
  const avisos = servico.profissional ? [await avisarParte(transacao, { agendamento: resumo, para: "profissional", destinatario: servico.profissional, outraParte: cliente, tipo: "agendamento_novo", chave: "novo" })] : [];
  return { id, avisos };
}

async function serializar(banco: Banco, id: string, papel: PapelNoAgendamento, agora: Date): Promise<Agendamento> {
  const linha = await buscarAgendamentoComPartes(banco, id);
  if (!linha) throw new Error("Agendamento não encontrado após a gravação.");
  return serializarAgendamento(linha, papel, agora);
}

export async function registrarEncaixe(dependencias: DependenciasCard, lado: Lado, entrada: unknown, usuarioId: string, agora = new Date()): Promise<ResultadoEncaixe> {
  const { banco } = dependencias;
  const lida = registrarEncaixeEntradaSchema.safeParse(entrada);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." };
  const { idCliente, clienteExterno, servicoId, inicio, aceitarRisco, observacao } = lida.data;
  const clienteIdentidadeId = lida.data.clienteIdentidadeId ?? null;
  if (clienteIdentidadeId && !(await ehPessoaComConta(banco, clienteIdentidadeId))) return { tipo: "cliente-nao-encontrado" };
  const servico = await servicoDoLado(banco, lado, servicoId);
  if (!servico) return { tipo: "servico-nao-encontrado" };
  // A mesma tentativa: com conta, pelo cliente; sem conta, dentro da agenda (física) do atendimento.
  const existente = clienteIdentidadeId ? await buscarAgendamentoPorTentativa(banco, clienteIdentidadeId, idCliente) : await buscarAgendamentoExternoPorTentativa(banco, servico.agendaId, idCliente);
  if (existente) return { tipo: "ja-existente", agendamento: await serializar(banco, existente.id, lado.papel, agora) };
  const donoDoAtendimento = servico.profissional?.identidadeId ?? lado.identidadeId;
  if (donoDoAtendimento === clienteIdentidadeId) return { tipo: "dados-invalidos", mensagem: "Você não pode agendar um horário com você mesmo." };
  const momento = umMinutoCheio(inicio ? new Date(inicio) : agora);
  let avisos: Array<NotificacaoRegistro | null> = [];
  try {
    const id = await banco.transaction(async (transacao) => {
      const gravado = await gravarNaHora(transacao, lado, servico, { idCliente, clienteIdentidadeId, clienteExterno, inicio: momento, aceitarRisco: aceitarRisco ?? false, observacao: observacao?.trim() || null, usuarioId }, agora);
      avisos = gravado.avisos;
      return gravado.id;
    });
    await depoisDoCommit(dependencias, id, avisos, servico.prestadorIdentidadeId, clienteIdentidadeId);
    return { tipo: "criado", agendamento: await serializar(banco, id, lado.papel, agora) };
  } catch (erro) {
    if (erro instanceof Recusa) return erro.resultado;
    if (restricaoViolada(erro, "23P01") === "agendamentos_sem_conflito") return { tipo: "conflito" };
    throw erro;
  }
}

async function depoisDoCommit(dependencias: DependenciasCard, id: string, avisos: Array<NotificacaoRegistro | null>, prestadorIdentidadeId: string, clienteIdentidadeId: string | null) {
  await publicarCardDoAgendamento(dependencias, id, "criado");
  publicarAvisos(dependencias.eventosMensagens, avisos);
  // Sem conta: não há contato a guardar.
  if (clienteIdentidadeId) await garantirContato(dependencias.banco, prestadorIdentidadeId, clienteIdentidadeId).catch(() => undefined);
}

/* ---------- Fila de espera ---------- */

type ErroFila =
  | { tipo: "dados-invalidos"; mensagem: string }
  | { tipo: "nao-encontrada" }
  | { tipo: "servico-nao-encontrado" }
  | { tipo: "ja-esta-na-fila" }
  | { tipo: "fila-vazia" }
  | { tipo: "transicao-invalida" };

/** Qual fila e qual serviço: a identidade de quem atende (empresa com equipe, ou agenda ativa) + o serviço de BASE. */
async function validarNaFila(banco: Executor, prestadorIdentidadeId: string, servicoId: string, vinculoId: string | null): Promise<{ agendaId: string; servicoNome: string } | null> {
  const empresa = await empresaQueAgendaPelaEquipe(banco, prestadorIdentidadeId);
  if (empresa) {
    const ofertas = await listarOfertasVigentesDaEmpresa(banco, empresa.empresaId);
    const doServico = ofertas.filter((oferta) => oferta.servicoId === servicoId && (!vinculoId || oferta.vinculoId === vinculoId));
    const primeira = doServico[0];
    return primeira ? { agendaId: primeira.agendaEmpresaId, servicoNome: primeira.nome } : null;
  }
  if (vinculoId) return null;
  const servico = await buscarServicoAgendavel(banco, prestadorIdentidadeId, servicoId);
  return servico ? { agendaId: servico.agendaId, servicoNome: servico.nome } : null;
}

async function entrar(banco: Banco, prestadorIdentidadeId: string, clienteIdentidadeId: string, servicoId: string, vinculoId: string | null, papel: PapelNoAgendamento, usuarioId: string): Promise<{ tipo: "ok"; entradaId: string } | ErroFila> {
  if (prestadorIdentidadeId === clienteIdentidadeId) return { tipo: "dados-invalidos", mensagem: "Você não pode entrar na própria fila." };
  const alvo = await validarNaFila(banco, prestadorIdentidadeId, servicoId, vinculoId);
  if (!alvo) return { tipo: "servico-nao-encontrado" };
  try {
    const entradaId = await banco.transaction(async (transacao) => {
      const id = await inserirEntradaFila(transacao, { agendaId: alvo.agendaId, clienteIdentidadeId, servicoOferecidoId: servicoId, servicoNome: alvo.servicoNome, vinculoDesejadoId: vinculoId });
      await registrarEventoFila(transacao, { entradaId: id, evento: "entrou", autorPapel: papel, operadorUsuarioId: usuarioId });
      return id;
    });
    return { tipo: "ok", entradaId };
  } catch (erro) {
    if (restricaoViolada(erro, "23505") === "entradas_fila_espera_uma_em_aberto") return { tipo: "ja-esta-na-fila" };
    throw erro;
  }
}

/** O CLIENTE entra: por um profissional específico ou na fila flexível. */
export async function entrarNaFila(banco: Banco, clienteIdentidadeId: string, entrada: unknown, usuarioId: string): Promise<{ tipo: "ok"; entradaId: string } | ErroFila> {
  const lida = entrarNaFilaEntradaSchema.safeParse(entrada);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." };
  return entrar(banco, lida.data.prestadorIdentidadeId, clienteIdentidadeId, lida.data.servicoId, lida.data.vinculoId, "cliente", usuarioId);
}

/** A recepção põe na fila quem chegou (o cliente precisa ter conta). */
export async function adicionarNaFila(banco: Banco, lado: Lado, entrada: unknown, usuarioId: string): Promise<{ tipo: "ok"; entradaId: string } | ErroFila> {
  const lida = adicionarNaFilaEntradaSchema.safeParse(entrada);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." };
  if (!(await ehPessoaComConta(banco, lida.data.clienteIdentidadeId))) return { tipo: "dados-invalidos", mensagem: "Cliente não encontrado. Ele precisa ter conta no Jaaa." };
  return entrar(banco, lado.identidadeId, lida.data.clienteIdentidadeId, lida.data.servicoId, lida.data.vinculoId, lado.papel, usuarioId);
}

type LinhaFila = Awaited<ReturnType<typeof listarFilaEmAberto>>[number];

const paraEntrada = (linha: LinhaFila, posicao: number | null): EntradaFila => ({
  id: linha.entrada.id,
  situacao: linha.entrada.situacao,
  posicao,
  servico: { id: linha.entrada.servicoOferecidoId, nome: linha.entrada.servicoNome },
  cliente: linha.cliente,
  profissionalDesejado: linha.entrada.vinculoDesejadoId && linha.desejadoNome ? { vinculoId: linha.entrada.vinculoDesejadoId, nomeExibicao: linha.desejadoNome } : null,
  entrouEm: linha.entrada.criadoEm.toISOString(),
  chamadoEm: linha.entrada.chamadoEm?.toISOString() ?? null,
});

export async function painelDaFila(banco: Banco, lado: Lado): Promise<EntradaFila[]> {
  const agenda = await buscarAgendaDaIdentidade(banco, lado.identidadeId);
  if (!agenda) return [];
  return (await listarFilaEmAberto(banco, agenda.id)).map((linha, indice) => paraEntrada(linha, indice + 1));
}

export async function minhasFilas(banco: Banco, clienteIdentidadeId: string): Promise<MinhaEntradaFila[]> {
  const linhas = await minhasEntradasFila(banco, clienteIdentidadeId);
  return linhas.map(({ entrada, desejadoNome, prestador, aFrente }) => ({
    id: entrada.id,
    situacao: entrada.situacao,
    posicao: aFrente + 1,
    prestador,
    servico: { id: entrada.servicoOferecidoId, nome: entrada.servicoNome },
    profissionalDesejado: entrada.vinculoDesejadoId && desejadoNome ? { vinculoId: entrada.vinculoDesejadoId, nomeExibicao: desejadoNome } : null,
    chamadoEm: entrada.chamadoEm?.toISOString() ?? null,
  }));
}

function publicarChamada(dependencias: DependenciasCard, aviso: NotificacaoRegistro | null) {
  publicarAvisos(dependencias.eventosMensagens, [aviso]);
}

/**
 * CHAMAR PRÓXIMO. A agenda da fila fica travada, então duas recepções ao mesmo tempo chamam pessoas diferentes.
 * Com `vinculoId`: o primeiro que espera este profissional ou aceita qualquer um que faça o serviço dele.
 */
export async function chamarProximo(dependencias: DependenciasCard, lado: Lado, entrada: unknown, usuarioId: string, agora = new Date()): Promise<{ tipo: "ok"; entradas: EntradaFila[] } | ErroFila> {
  const { banco } = dependencias;
  const lida = chamarProximoEntradaSchema.safeParse(entrada ?? {});
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." };
  const agenda = await buscarAgendaDaIdentidade(banco, lado.identidadeId);
  if (!agenda) return { tipo: "fila-vazia" };
  const { vinculoId } = lida.data;
  const empresaId = lado.papel === "empresa" ? await empresaDaIdentidade(banco, lado.identidadeId) : null;
  let aviso: NotificacaoRegistro | null = null;
  const achou = await banco.transaction(async (transacao) => {
    await travarAgenda(transacao, agenda.id);
    const abertas = await listarFilaEmAberto(transacao, agenda.id);
    const ofertas = vinculoId && empresaId ? await listarOfertasVigentesDaEmpresa(transacao, empresaId) : [];
    const proxima = abertas.find(({ entrada: item }) => {
      if (item.situacao !== "aguardando") return false;
      if (!vinculoId) return true;
      if (item.vinculoDesejadoId) return item.vinculoDesejadoId === vinculoId;
      return ofertas.some((oferta) => oferta.vinculoId === vinculoId && oferta.servicoId === item.servicoOferecidoId);
    });
    if (!proxima) return false;
    await atualizarEntradaFila(transacao, proxima.entrada.id, { situacao: "chamado", chamadoEm: agora });
    const eventoId = await registrarEventoFila(transacao, { entradaId: proxima.entrada.id, evento: "chamado", autorPapel: lado.papel, operadorUsuarioId: usuarioId });
    const nomes = await nomesDasIdentidades(transacao, [lado.identidadeId]);
    aviso = await inserirNotificacaoFila(transacao, { identidadeId: proxima.entrada.clienteIdentidadeId, filaId: proxima.entrada.id, chave: `chamada:${eventoId}`, dados: { prestadorNome: nomes.get(lado.identidadeId) ?? "", servicoNome: proxima.entrada.servicoNome } });
    return true;
  });
  if (!achou) return { tipo: "fila-vazia" };
  publicarChamada(dependencias, aviso);
  return { tipo: "ok", entradas: await painelDaFila(banco, lado) };
}

/** A entrada aberta desta fila (a do lado de quem administra). */
async function entradaDoLado(banco: Executor, lado: Lado, entradaId: string) {
  const agenda = await buscarAgendaDaIdentidade(banco, lado.identidadeId);
  const linha = await buscarEntradaFila(banco, entradaId);
  return agenda && linha && linha.entrada.agendaId === agenda.id ? linha : null;
}

const aberta = (situacao: string) => situacao === "aguardando" || situacao === "chamado";

export async function pularDaFila(banco: Banco, lado: Lado, entradaId: string, usuarioId: string, agora = new Date()): Promise<{ tipo: "ok"; entradas: EntradaFila[] } | ErroFila> {
  const linha = await entradaDoLado(banco, lado, entradaId);
  if (!linha) return { tipo: "nao-encontrada" };
  if (!aberta(linha.entrada.situacao)) return { tipo: "transicao-invalida" };
  await banco.transaction(async (transacao) => {
    await atualizarEntradaFila(transacao, entradaId, { situacao: "pulado", encerradoEm: agora });
    await registrarEventoFila(transacao, { entradaId, evento: "pulado", autorPapel: lado.papel, operadorUsuarioId: usuarioId });
  });
  return { tipo: "ok", entradas: await painelDaFila(banco, lado) };
}

export async function sairDaFila(banco: Banco, clienteIdentidadeId: string, entradaId: string, usuarioId: string, agora = new Date()): Promise<{ tipo: "ok" } | ErroFila> {
  const linha = await buscarEntradaFila(banco, entradaId);
  if (!linha || linha.entrada.clienteIdentidadeId !== clienteIdentidadeId) return { tipo: "nao-encontrada" };
  if (!aberta(linha.entrada.situacao)) return { tipo: "transicao-invalida" };
  await banco.transaction(async (transacao) => {
    await atualizarEntradaFila(transacao, entradaId, { situacao: "saiu", encerradoEm: agora });
    await registrarEventoFila(transacao, { entradaId, evento: "saiu", autorPapel: "cliente", operadorUsuarioId: usuarioId });
  });
  return { tipo: "ok" };
}

/**
 * TROCA NA FILA: "pode ser a Maria" (ou qualquer um). A posição não muda e a escolha anterior fica no evento.
 * O cliente troca a própria entrada; quem administra, as da sua fila.
 */
export async function trocarNaFila(banco: Banco, quem: { papel: PapelNoAgendamento; identidadeId: string }, entradaId: string, entrada: unknown, usuarioId: string): Promise<{ tipo: "ok" } | ErroFila> {
  const lida = trocarNaFilaEntradaSchema.safeParse(entrada);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." };
  const linha = quem.papel === "cliente" ? await buscarEntradaFila(banco, entradaId) : await entradaDoLado(banco, quem, entradaId);
  if (!linha || (quem.papel === "cliente" && linha.entrada.clienteIdentidadeId !== quem.identidadeId)) return { tipo: "nao-encontrada" };
  if (!aberta(linha.entrada.situacao)) return { tipo: "transicao-invalida" };
  const { vinculoId } = lida.data;
  if (vinculoId) {
    const oferta = await ofertaVigenteDoVinculoParaServico(banco, vinculoId, linha.entrada.servicoOferecidoId);
    const [servico] = await banco.select({ agendaId: servicosOferecidos.agendaId }).from(servicosOferecidos).where(eq(servicosOferecidos.id, linha.entrada.servicoOferecidoId));
    // A oferta precisa ser da empresa desta fila (a agenda da fila é a da empresa dela).
    if (!oferta || !servico || oferta.agendaEmpresaId !== linha.entrada.agendaId) return { tipo: "servico-nao-encontrado" };
  }
  await banco.transaction(async (transacao) => {
    await atualizarEntradaFila(transacao, entradaId, { vinculoDesejadoId: vinculoId });
    await registrarEventoFila(transacao, { entradaId, evento: "trocou_profissional", autorPapel: quem.papel, operadorUsuarioId: usuarioId, vinculoAnteriorId: linha.entrada.vinculoDesejadoId });
  });
  return { tipo: "ok" };
}

/** ATENDER: registra o encaixe de sempre (com o cliente presente) e fecha a entrada, numa transação só. */
export async function atenderDaFila(dependencias: DependenciasCard, lado: Lado, entradaId: string, entrada: unknown, usuarioId: string, agora = new Date()): Promise<ResultadoEncaixe | ErroFila> {
  const { banco } = dependencias;
  const lida = atenderDaFilaEntradaSchema.safeParse(entrada);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." };
  const linha = await entradaDoLado(banco, lado, entradaId);
  if (!linha) return { tipo: "nao-encontrada" };
  if (!aberta(linha.entrada.situacao)) return { tipo: "transicao-invalida" };
  const { entrada: item } = linha;
  let servico: ServicoNaHora | null;
  if (lado.papel === "empresa") {
    const vinculoId = lida.data.vinculoId ?? item.vinculoDesejadoId;
    if (!vinculoId) return { tipo: "dados-invalidos", mensagem: "Escolha o profissional que vai atender." };
    const oferta = await ofertaVigenteDoVinculoParaServico(banco, vinculoId, item.servicoOferecidoId);
    if (!oferta || oferta.empresaIdentidadeId !== lado.identidadeId) return { tipo: "servico-nao-encontrado" };
    servico = deOferta(oferta);
  } else {
    servico = await servicoDoLado(banco, lado, item.servicoOferecidoId);
    if (!servico) return { tipo: "servico-nao-encontrado" };
  }
  const servicoFinal = servico;
  let avisos: Array<NotificacaoRegistro | null> = [];
  try {
    const id = await banco.transaction(async (transacao) => {
      const gravado = await gravarNaHora(transacao, lado, servicoFinal, { idCliente: lida.data.idCliente, clienteIdentidadeId: item.clienteIdentidadeId, inicio: umMinutoCheio(agora), aceitarRisco: lida.data.aceitarRisco ?? false, observacao: null, usuarioId }, agora);
      avisos = gravado.avisos;
      await atualizarEntradaFila(transacao, entradaId, { situacao: "atendido", encerradoEm: agora, agendamentoId: gravado.id });
      await registrarEventoFila(transacao, { entradaId, evento: "atendido", autorPapel: lado.papel, operadorUsuarioId: usuarioId });
      return gravado.id;
    });
    await depoisDoCommit(dependencias, id, avisos, servicoFinal.prestadorIdentidadeId, item.clienteIdentidadeId);
    return { tipo: "criado", agendamento: await serializar(banco, id, lado.papel, agora) };
  } catch (erro) {
    if (erro instanceof Recusa) return erro.resultado;
    if (restricaoViolada(erro, "23P01") === "agendamentos_sem_conflito") return { tipo: "conflito" };
    throw erro;
  }
}
