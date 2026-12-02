import type { Banco } from "@jaa/banco";
import { agendamentos, agendas, bloqueiosAgenda, servicosOferecidos, vinculosProfissionais } from "@jaa/banco/schema";
import {
  TOLERANCIA_INICIO_ANTECIPADO_MINUTOS,
  adicionarExtraEntradaSchema,
  anteciparAtendimentoEntradaSchema,
  bloqueioExtraordinarioEntradaSchema,
  clientePodeChegar,
  consultaHistoricoClienteSchema,
  dataLocalDoInstante,
  etapaDoAtendimento,
  formatarCentavos,
  horarioLocal,
  inicioDoDia,
  instanteDoHorarioLocal,
  minutosDoDia,
  observacaoInternaEntradaSchema,
  somarDias,
  trocarProfissionalEntradaSchema,
  type HistoricoCliente,
  type ObservacaoInterna,
  type ResultadoBloqueioExtraordinario,
} from "@jaa/contratos";
import { and, eq, gt, lt, or, sql } from "drizzle-orm";
import { Interromper, mudar, partesDoAviso, type Lado, type ResultadoGestao } from "../../agendamentos/casos-de-uso/gerir-agendamento.js";
import { avisarParte } from "../../agendamentos/lib/avisos-agendamento.js";
import type { DependenciasCard } from "../../agendamentos/lib/card-na-conversa.js";
import { serializarAgendamento } from "../../agendamentos/lib/serializar-agendamento.js";
import {
  atualizarAgendamento,
  buscarAgendamentoComPartes,
  listarAgendamentosComPartes,
  registrarEvento,
  travarAgenda,
  type AgendamentoComPartes,
  type Executor,
  type Transacao,
} from "../../agendamentos/repositorios/repositorio-agendamentos.js";
import { buscarAgendaDaIdentidade } from "../../agendas/repositorios/repositorio-agendas.js";
import { buscarOfertaVigente, empresaDaIdentidade, ofertaVigenteDoVinculoParaServico, servicoBaseDaOferta, type OfertaVigenteRegistro } from "../../equipe/repositorios/repositorio-vinculos.js";
import { bloqueiosComoOcupacoes } from "../../profissionais/casos-de-uso/consultar-disponibilidade.js";
import { lerConfiguracaoAgenda } from "../../profissionais/repositorios/repositorio-agenda.js";
import { listarBloqueiosDaData } from "../../profissionais/repositorios/repositorio-disponibilidade.js";
import { classificarEncaixe, type AnaliseDeEncaixe } from "../lib/encaixe.js";
import {
  extraPendente,
  inserirExtra,
  inserirObservacao,
  inserirOferta,
  listarObservacoes,
  ocupacoesPerto,
  ofertaPendente,
  responderExtra,
  responderOferta,
  retirarOfertaPendente,
} from "../repositorios/repositorio-atendimentos.js";

/*
 * OPERAR O ATENDIMENTO — chegou, iniciar, serviço extra, antecipar, trocar profissional, observações, atraso,
 * bloqueio extraordinário e histórico do cliente. Sempre de UM LADO (a rota diz qual, a sessão diz quem), pela
 * mesma transação da gestão (`mudar`: agendamento travado, card republicado depois do commit). O conflito de
 * horário é sempre o trigger da agenda física: aqui só se traduz a recusa.
 */

const MINUTO = 60_000;
const quandoLocal = (instante: Date, fuso: string) => horarioLocal(instante, fuso).hora;
const umMinutoCheio = (instante: Date) => new Date(Math.floor(instante.getTime() / MINUTO) * MINUTO);

/* ---------- Chegou e iniciar ---------- */

export function registrarChegada(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, agora = new Date()): Promise<ResultadoGestao> {
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, { agendamento }) => {
    const etapa = etapaDoAtendimento(agendamento);
    // Duplo toque: já registrado volta como está.
    if (etapa === "chegou") return false;
    if (etapa !== "agendado") throw new Interromper({ tipo: "transicao-invalida" });
    if (lado.papel === "cliente" && !clientePodeChegar(agendamento, agora)) throw new Interromper({ tipo: "fora-da-janela" });
    await atualizarAgendamento(transacao, agendamento.id, { chegadaEm: agora, chegadaPor: lado.papel });
    await registrarEvento(transacao, { agendamentoId: agendamento.id, evento: "chegou", autorIdentidadeId: lado.identidadeId, autorPapel: lado.papel });
    return true;
  });
}

export function iniciarAtendimento(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, agora = new Date()): Promise<ResultadoGestao> {
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, { agendamento }) => {
    const etapa = etapaDoAtendimento(agendamento);
    if (etapa === "em_atendimento") return false;
    if (etapa !== "agendado" && etapa !== "chegou") throw new Interromper({ tipo: "transicao-invalida" });
    await retirarOfertaPendente(transacao, agendamento.id);
    // Bem antes do previsto: a RESERVA anda junto, senão o tempo real ficaria fora da agenda (o banco confere).
    if (agendamento.inicio.getTime() - agora.getTime() > TOLERANCIA_INICIO_ANTECIPADO_MINUTOS * MINUTO) {
      await moverHorario(transacao, agendamento, umMinutoCheio(agora), lado, "Antecipado ao iniciar");
    }
    await atualizarAgendamento(transacao, agendamento.id, { inicioRealEm: agora, inicioRealPor: lado.papel });
    await registrarEvento(transacao, { agendamentoId: agendamento.id, evento: "iniciado", autorIdentidadeId: lado.identidadeId, autorPapel: lado.papel });
    return true;
  });
}

async function moverHorario(transacao: Transacao, agendamento: AgendamentoComPartes["agendamento"], novoInicio: Date, lado: Lado, detalhe: string): Promise<string> {
  await travarAgenda(transacao, agendamento.agendaId);
  const novoFim = new Date(novoInicio.getTime() + (agendamento.duracaoMinutos + agendamento.minutosExtras) * MINUTO);
  await atualizarAgendamento(transacao, agendamento.id, { inicio: novoInicio, fim: novoFim });
  return registrarEvento(transacao, {
    agendamentoId: agendamento.id,
    evento: "reagendado",
    autorIdentidadeId: lado.identidadeId,
    autorPapel: lado.papel,
    inicioAnterior: agendamento.inicio,
    fimAnterior: agendamento.fim,
    inicioNovo: novoInicio,
    fimNovo: novoFim,
    detalhe,
  });
}

/* ---------- Encaixar sobre o que já existe ---------- */

/** A análise de "cabe?" numa agenda física, com os bloqueios da pessoa e os da empresa (se for pela empresa). */
export async function analisarNaAgenda(
  banco: Executor,
  alvo: { agendaId: string; fusoProfissional: string; agendaEmpresa?: { id: string; fuso: string; vinculoId: string } | undefined },
  inicio: Date,
  duracaoMinutos: number,
  agora: Date,
  ignorarId?: string,
): Promise<AnaliseDeEncaixe> {
  const dia = dataLocalDoInstante(inicio, alvo.fusoProfissional);
  const [ocupados, daPessoa, daEmpresa, { intervaloMinutos }] = await Promise.all([
    ocupacoesPerto(banco, alvo.agendaId, new Date(inicio.getTime() - 24 * 60 * MINUTO), new Date(inicio.getTime() + 24 * 60 * MINUTO), ignorarId),
    listarBloqueiosDaData(banco, alvo.agendaId, somarDias(dia, -1), somarDias(dia, 1)),
    alvo.agendaEmpresa ? listarBloqueiosDaData(banco, alvo.agendaEmpresa.id, somarDias(dia, -1), somarDias(dia, 1), alvo.agendaEmpresa.vinculoId) : Promise.resolve([]),
    lerConfiguracaoAgenda(banco, alvo.agendaId),
  ]);
  const bloqueios = [...bloqueiosComoOcupacoes(daPessoa, alvo.fusoProfissional, 0), ...bloqueiosComoOcupacoes(daEmpresa, alvo.agendaEmpresa?.fuso ?? alvo.fusoProfissional, 0)];
  return classificarEncaixe({ inicio, duracaoMinutos, intervaloMinutos, ocupados, bloqueios, agora });
}

/** A agenda física e as regras por trás de um atendimento já marcado. */
async function alvoDoAtendimento(banco: Executor, { agendamento, vinculo, empresa }: AgendamentoComPartes) {
  const [agenda] = await banco.select({ fuso: agendas.fusoHorario }).from(agendas).where(eq(agendas.id, agendamento.agendaId));
  const daEmpresa = vinculo?.id && empresa?.identidadeId ? await buscarAgendaDaIdentidade(banco, empresa.identidadeId) : null;
  return {
    agendaId: agendamento.agendaId,
    fusoProfissional: agenda?.fuso ?? agendamento.fusoHorario,
    agendaEmpresa: daEmpresa && vinculo?.id ? { id: daEmpresa.id, fuso: daEmpresa.fusoHorario, vinculoId: vinculo.id } : undefined,
  };
}

/* ---------- Serviço extra (mesmo profissional) ---------- */

async function servicoDoExtra(banco: Executor, atual: AgendamentoComPartes, servicoId: string) {
  const { agendamento, vinculo } = atual;
  if (vinculo?.id && vinculo.empresaId) {
    const oferta = await buscarOfertaVigente(banco, vinculo.empresaId, servicoId);
    // Só uma oferta do MESMO vínculo: outro profissional é OUTRO atendimento.
    return oferta && oferta.vinculoId === vinculo.id ? { nome: oferta.nome, precoCentavos: oferta.precoCentavos, duracaoMinutos: oferta.duracaoMinutos, servicoVinculoId: oferta.id } : null;
  }
  const [servico] = await banco
    .select({ nome: servicosOferecidos.nome, precoCentavos: servicosOferecidos.precoCentavos, duracaoMinutos: servicosOferecidos.duracaoMinutos })
    .from(servicosOferecidos)
    .where(and(eq(servicosOferecidos.id, servicoId), eq(servicosOferecidos.agendaId, agendamento.agendaId), eq(servicosOferecidos.ativo, true)));
  return servico ? { ...servico, servicoVinculoId: null } : null;
}

/** Alonga a reserva; se passar por cima do próximo compromisso, fica registrado que alguém aceitou o risco. */
async function aplicarExtra(transacao: Transacao, atual: AgendamentoComPartes, duracaoMinutos: number, risco: boolean, agora: Date): Promise<void> {
  const { agendamento } = atual;
  await travarAgenda(transacao, agendamento.agendaId);
  await atualizarAgendamento(transacao, agendamento.id, {
    minutosExtras: agendamento.minutosExtras + duracaoMinutos,
    fim: new Date(agendamento.fim.getTime() + duracaoMinutos * MINUTO),
    ...(risco && !agendamento.riscoAceitoEm ? { riscoAceitoEm: agora } : {}),
  });
}

async function extraTemRisco(banco: Executor, atual: AgendamentoComPartes, duracaoMinutos: number, agora: Date): Promise<AnaliseDeEncaixe> {
  const { agendamento } = atual;
  // O atendimento em si já ocupa até `fim`: a pergunta é se o tempo a mais cabe antes do próximo.
  return analisarNaAgenda(banco, await alvoDoAtendimento(banco, atual), agendamento.fim, duracaoMinutos, agora, agendamento.id);
}

export function adicionarServicoExtra(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, entrada: unknown, usuarioId: string, agora = new Date()): Promise<ResultadoGestao> {
  const lida = adicionarExtraEntradaSchema.safeParse(entrada);
  if (!lida.success) return Promise.resolve({ tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." });
  const { servicoId, precoCentavos, autorizacao, aceitarRisco } = lida.data;
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, atual, avisos) => {
    const { agendamento } = atual;
    const etapa = etapaDoAtendimento(agendamento);
    if (etapa !== "chegou" && etapa !== "em_atendimento") throw new Interromper({ tipo: "transicao-invalida" });
    const servico = await servicoDoExtra(transacao, atual, servicoId);
    if (!servico) throw new Interromper({ tipo: "dados-invalidos", mensagem: "Este serviço não está disponível neste atendimento. Com outro profissional, marque outro atendimento." });
    const preco = precoCentavos ?? servico.precoCentavos;
    const analise = await extraTemRisco(transacao, atual, servico.duracaoMinutos, agora);
    if (analise.situacao !== "seguro" && !aceitarRisco) throw new Interromper({ tipo: "risco", proximoCompromisso: analise.proximo ? quandoLocal(analise.proximo, agendamento.fusoHorario) : null });
    // Cliente sem conta (0078) não responde pelo Jaaa: só existe a autorização presencial.
    const presencial = autorizacao === "presencial" || agendamento.clienteIdentidadeId === null;
    const extraId = await inserirExtra(transacao, {
      agendamentoId: agendamento.id,
      nome: servico.nome,
      precoCentavos: preco,
      duracaoMinutos: servico.duracaoMinutos,
      servicoVinculoId: servico.servicoVinculoId,
      situacao: presencial ? "autorizado" : "pendente",
      autorizacao: presencial ? "presencial" : null,
      autorPapel: lado.papel,
      operadorUsuarioId: usuarioId,
      respondidoEm: presencial ? agora : null,
    });
    if (presencial) {
      await aplicarExtra(transacao, atual, servico.duracaoMinutos, analise.situacao !== "seguro", agora);
      await registrarEvento(transacao, { agendamentoId: agendamento.id, evento: "servico_extra", autorIdentidadeId: lado.identidadeId, autorPapel: lado.papel, detalhe: `${servico.nome} (+${formatarCentavos(preco)}), autorizado presencialmente` });
    } else {
      const empresa = atual.empresa?.identidadeId ? { identidadeId: atual.empresa.identidadeId, nomeExibicao: atual.empresa.nomeExibicao ?? "" } : null;
      avisos.push(await avisarParte(transacao, { agendamento, para: "cliente", destinatario: atual.cliente, outraParte: empresa ?? atual.profissional, tipo: "agendamento_resposta_pedida", chave: `extra:${extraId}`, pedido: "servico_extra" }));
    }
    return true;
  });
}

export function responderServicoExtra(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, extraId: string, autorizar: boolean, agora = new Date()): Promise<ResultadoGestao> {
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, atual) => {
    const { agendamento } = atual;
    const extra = await extraPendente(transacao, agendamento.id, extraId);
    if (!extra) throw new Interromper({ tipo: "transicao-invalida" });
    if (!autorizar) {
      await responderExtra(transacao, extra.id, "recusado", agora);
      return true;
    }
    const etapa = etapaDoAtendimento(agendamento);
    if (etapa !== "chegou" && etapa !== "em_atendimento") throw new Interromper({ tipo: "transicao-invalida" });
    await responderExtra(transacao, extra.id, "autorizado", agora);
    // Quem pediu já viu o aviso de risco ao pedir: o "sim" do cliente não fica preso nele.
    const analise = await extraTemRisco(transacao, atual, extra.duracaoMinutos, agora);
    await aplicarExtra(transacao, atual, extra.duracaoMinutos, analise.situacao !== "seguro", agora);
    await registrarEvento(transacao, { agendamentoId: agendamento.id, evento: "servico_extra", autorIdentidadeId: lado.identidadeId, autorPapel: lado.papel, detalhe: `${extra.nome} (+${formatarCentavos(extra.precoCentavos)}), autorizado pelo cliente no Jaaa` });
    return true;
  });
}

/* ---------- Antecipar ---------- */

export function anteciparAtendimento(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, entrada: unknown, usuarioId: string, agora = new Date()): Promise<ResultadoGestao> {
  const lida = anteciparAtendimentoEntradaSchema.safeParse(entrada);
  if (!lida.success) return Promise.resolve({ tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Horário inválido." });
  const novoInicio = umMinutoCheio(new Date(lida.data.inicio));
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, atual, avisos) => {
    const { agendamento } = atual;
    const etapa = etapaDoAtendimento(agendamento);
    if (etapa !== "agendado" && etapa !== "chegou") throw new Interromper({ tipo: "transicao-invalida" });
    if (novoInicio.getTime() >= agendamento.inicio.getTime() || novoInicio.getTime() < agora.getTime() - 5 * MINUTO) {
      throw new Interromper({ tipo: "dados-invalidos", mensagem: "Escolha um horário entre agora e o horário marcado." });
    }
    const analise = await analisarNaAgenda(transacao, await alvoDoAtendimento(transacao, atual), novoInicio, agendamento.duracaoMinutos + agendamento.minutosExtras, agora, agendamento.id);
    if (analise.situacao !== "seguro") throw new Interromper({ tipo: "horario-indisponivel", mensagem: "Esse horário não está livre." });
    // Com o cliente presente (ou o "sim" dele dado ali), resolve na hora; senão, ele responde pelo Jaaa.
    if (etapa === "chegou" || lida.data.presencial || agendamento.clienteIdentidadeId === null) {
      await retirarOfertaPendente(transacao, agendamento.id);
      await moverHorario(transacao, agendamento, novoInicio, lado, "Antecipado com o cliente presente");
      return true;
    }
    const ofertaId = await inserirOferta(transacao, { agendamentoId: agendamento.id, tipo: "antecipar", novoInicio, autorPapel: lado.papel, autorIdentidadeId: lado.identidadeId, operadorUsuarioId: usuarioId });
    const empresa = atual.empresa?.identidadeId ? { identidadeId: atual.empresa.identidadeId, nomeExibicao: atual.empresa.nomeExibicao ?? "" } : null;
    avisos.push(
      await avisarParte(transacao, { agendamento: { ...agendamento, inicio: novoInicio }, para: "cliente", destinatario: atual.cliente, outraParte: empresa ?? atual.profissional, tipo: "agendamento_resposta_pedida", chave: `oferta:${ofertaId}`, pedido: "antecipar" }),
    );
    return true;
  });
}

/* ---------- Trocar profissional (na mesma empresa) ---------- */

async function aplicarTroca(transacao: Transacao, atual: AgendamentoComPartes, destino: OfertaVigenteRegistro, lado: Lado, comoAceito: string): Promise<string> {
  const { agendamento, profissional } = atual;
  await travarAgenda(transacao, destino.agendaId);
  await atualizarAgendamento(transacao, agendamento.id, {
    agendaId: destino.agendaId,
    vinculoId: destino.vinculoId,
    servicoVinculoId: destino.id,
    profissionalOriginalId: agendamento.profissionalOriginalId ?? profissional.identidadeId,
  });
  return registrarEvento(transacao, {
    agendamentoId: agendamento.id,
    evento: "profissional_trocado",
    autorIdentidadeId: lado.identidadeId,
    autorPapel: lado.papel,
    detalhe: `De ${profissional.nomeExibicao} para ${destino.profissional.nomeExibicao} (${comoAceito})`,
  });
}

/** Avisos da troca: quem deixou de atender e quem passou a atender. */
async function avisarTroca(transacao: Transacao, atual: AgendamentoComPartes, destino: OfertaVigenteRegistro, eventoId: string) {
  const { agendamento, profissional, cliente } = atual;
  return [
    await avisarParte(transacao, { agendamento, para: "profissional", destinatario: profissional, outraParte: cliente, tipo: "agendamento_cancelado", chave: `troca:${eventoId}` }),
    await avisarParte(transacao, { agendamento, para: "profissional", destinatario: destino.profissional, outraParte: cliente, tipo: "agendamento_novo", chave: `troca:${eventoId}` }),
  ];
}

export function trocarProfissional(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, entrada: unknown, usuarioId: string, agora = new Date()): Promise<ResultadoGestao> {
  const lida = trocarProfissionalEntradaSchema.safeParse(entrada);
  if (!lida.success) return Promise.resolve({ tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." });
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, atual, avisos) => {
    const { agendamento, vinculo } = atual;
    const etapa = etapaDoAtendimento(agendamento);
    if ((etapa !== "agendado" && etapa !== "chegou") || !vinculo?.id || !agendamento.servicoVinculoId) throw new Interromper({ tipo: "transicao-invalida" });
    if (lida.data.vinculoId === vinculo.id) return false;
    const base = await servicoBaseDaOferta(transacao, agendamento.servicoVinculoId);
    const destino = base ? await ofertaVigenteDoVinculoParaServico(transacao, lida.data.vinculoId, base) : null;
    // Vínculo de outra empresa ou que não faz este serviço: indistinguível de não habilitado.
    if (!destino || destino.empresaId !== vinculo.empresaId) throw new Interromper({ tipo: "dados-invalidos", mensagem: "Este profissional não está habilitado para este serviço." });
    // Cliente sem conta: combinado na hora (presencial ou por telefone), sem oferta pelo Jaaa.
    if (agendamento.aceitaOutroProfissional || lida.data.presencial || agendamento.clienteIdentidadeId === null) {
      await retirarOfertaPendente(transacao, agendamento.id);
      const eventoId = await aplicarTroca(transacao, atual, destino, lado, agendamento.aceitaOutroProfissional ? "o cliente aceita qualquer profissional" : "aceite presencial");
      avisos.push(...(await avisarTroca(transacao, atual, destino, eventoId)));
      return true;
    }
    const analise = await analisarNaAgenda(transacao, { agendaId: destino.agendaId, fusoProfissional: destino.fusoProfissional }, agendamento.inicio, agendamento.duracaoMinutos + agendamento.minutosExtras, agora);
    if (analise.situacao !== "seguro") throw new Interromper({ tipo: "horario-indisponivel", mensagem: "Este profissional não está livre neste horário." });
    const ofertaId = await inserirOferta(transacao, { agendamentoId: agendamento.id, tipo: "trocar_profissional", vinculoDestinoId: destino.vinculoId, autorPapel: lado.papel, autorIdentidadeId: lado.identidadeId, operadorUsuarioId: usuarioId });
    const empresa = atual.empresa?.identidadeId ? { identidadeId: atual.empresa.identidadeId, nomeExibicao: atual.empresa.nomeExibicao ?? "" } : null;
    avisos.push(await avisarParte(transacao, { agendamento, para: "cliente", destinatario: atual.cliente, outraParte: empresa ?? atual.profissional, tipo: "agendamento_resposta_pedida", chave: `oferta:${ofertaId}`, pedido: "trocar_profissional" }));
    return true;
  });
}

/** O CLIENTE responde a uma oferta (antecipar, trocar profissional). Aceitar aplica; o conflito do banco tem a palavra final. */
export function responderOfertaDoAtendimento(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, ofertaId: string, aceitar: boolean, agora = new Date()): Promise<ResultadoGestao> {
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, atual, avisos) => {
    const { agendamento, vinculo } = atual;
    const oferta = await ofertaPendente(transacao, agendamento.id, ofertaId);
    if (!oferta) throw new Interromper({ tipo: "transicao-invalida" });
    const etapa = etapaDoAtendimento(agendamento);
    if (etapa !== "agendado" && etapa !== "chegou") throw new Interromper({ tipo: "transicao-invalida" });
    await responderOferta(transacao, oferta.id, aceitar ? "aceita" : "recusada", agora);
    if (!aceitar) return true;
    if (oferta.tipo === "antecipar" && oferta.novoInicio) {
      const eventoId = await moverHorario(transacao, agendamento, oferta.novoInicio, lado, "Antecipado com o aceite do cliente");
      for (const parte of partesDoAviso(atual, lado.papel)) {
        avisos.push(await avisarParte(transacao, { agendamento: { ...agendamento, inicio: oferta.novoInicio }, ...parte, tipo: "agendamento_reagendado", chave: `reagendado:${eventoId}`, anterior: agendamento.inicio }));
      }
      return true;
    }
    if (!oferta.vinculoDestinoId || !agendamento.servicoVinculoId || !vinculo?.id) throw new Interromper({ tipo: "transicao-invalida" });
    const base = await servicoBaseDaOferta(transacao, agendamento.servicoVinculoId);
    const destino = base ? await ofertaVigenteDoVinculoParaServico(transacao, oferta.vinculoDestinoId, base) : null;
    if (!destino) throw new Interromper({ tipo: "horario-indisponivel", mensagem: "Este profissional não está mais disponível para este serviço." });
    const eventoId = await aplicarTroca(transacao, atual, destino, lado, "aceite do cliente no Jaaa");
    avisos.push(...(await avisarTroca(transacao, atual, destino, eventoId)));
    return true;
  });
}

/* ---------- Atraso ---------- */

/** Quem administra DECIDE avisar o cliente de que pode atrasar: nada é enviado sozinho. Um aviso por hora. */
export function avisarAtraso(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, agora = new Date()): Promise<ResultadoGestao> {
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, atual, avisos) => {
    const { agendamento } = atual;
    const etapa = etapaDoAtendimento(agendamento);
    if (etapa !== "agendado" && etapa !== "chegou") throw new Interromper({ tipo: "transicao-invalida" });
    const empresa = atual.empresa?.identidadeId ? { identidadeId: atual.empresa.identidadeId, nomeExibicao: atual.empresa.nomeExibicao ?? "" } : null;
    avisos.push(await avisarParte(transacao, { agendamento, para: "cliente", destinatario: atual.cliente, outraParte: empresa ?? atual.profissional, tipo: "agendamento_atraso", chave: `atraso:${Math.floor(agora.getTime() / (60 * MINUTO))}` }));
    return false;
  });
}

/* ---------- Observações internas ---------- */

export async function listarObservacoesInternas(banco: Banco, lado: Lado, agendamentoId: string): Promise<ObservacaoInterna[] | null> {
  if (lado.papel === "cliente" || !(await buscarAgendamentoComPartes(banco, agendamentoId, lado))) return null;
  const linhas = await listarObservacoes(banco, [agendamentoId]);
  return linhas.map((linha) => ({ id: linha.id, texto: linha.texto, por: linha.por, em: linha.em.toISOString() }));
}

export async function adicionarObservacaoInterna(banco: Banco, lado: Lado, agendamentoId: string, entrada: unknown, usuarioId: string): Promise<ObservacaoInterna[] | { tipo: "dados-invalidos"; mensagem: string } | null> {
  const lida = observacaoInternaEntradaSchema.safeParse(entrada);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Observação inválida." };
  if (lado.papel === "cliente" || !(await buscarAgendamentoComPartes(banco, agendamentoId, lado))) return null;
  await inserirObservacao(banco, { agendamentoId, texto: lida.data.texto, autorPapel: lado.papel, operadorUsuarioId: usuarioId });
  return listarObservacoesInternas(banco, lado, agendamentoId);
}

/* ---------- Histórico do cliente ---------- */

const TAMANHO_HISTORICO = 20;

/**
 * Só os atendimentos do cliente COM QUEM PERGUNTA. Empresa: os marcados por ela e os da agenda dela. Profissional:
 * os da agenda física dele. Nada de outra empresa, nem observação de atendimento que não seja daquele lado.
 */
export async function historicoDoCliente(banco: Banco, lado: Lado, clienteIdentidadeId: string, consulta: unknown, agora = new Date()): Promise<{ tipo: "ok"; historico: HistoricoCliente } | { tipo: "dados-invalidos"; mensagem: string }> {
  const lida = consultaHistoricoClienteSchema.safeParse(consulta ?? {});
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Consulta inválida." };
  const pagina = lida.data.pagina ?? 0;
  const empresaId = lado.papel === "empresa" ? await empresaDaIdentidade(banco, lado.identidadeId) : null;
  const doLado =
    empresaId !== null
      ? or(sql`${agendamentos.vinculoId} in (select v.id from ${vinculosProfissionais} v where v.empresa_id = ${empresaId})`, eq(agendas.identidadeId, lado.identidadeId))
      : eq(agendas.identidadeId, lado.identidadeId);
  const linhas = await listarAgendamentosComPartes(banco, and(eq(agendamentos.clienteIdentidadeId, clienteIdentidadeId), doLado), TAMANHO_HISTORICO + 1, pagina * TAMANHO_HISTORICO);
  const pagina_ = linhas.slice(0, TAMANHO_HISTORICO);
  const observacoes = await listarObservacoes(banco, pagina_.map((linha) => linha.agendamento.id));
  return {
    tipo: "ok",
    historico: {
      pagina,
      temMais: linhas.length > TAMANHO_HISTORICO,
      itens: pagina_.map((linha) => ({
        agendamento: serializarAgendamento(linha, lado.papel, agora),
        observacoes: observacoes.filter((nota) => nota.agendamentoId === linha.agendamento.id).map((nota) => ({ id: nota.id, texto: nota.texto, por: nota.por, em: nota.em.toISOString() })),
      })),
    },
  };
}

/* ---------- Bloqueio extraordinário ---------- */

/**
 * IMPREVISTO: bloqueia o trecho e DEVOLVE os atendimentos afetados — nada é cancelado nem movido. O profissional
 * bloqueia a própria agenda física; a empresa, a agenda DELA (inteira ou de um vínculo) e só enxerga os atendimentos dela.
 */
export async function registrarBloqueioExtraordinario(banco: Banco, lado: Lado, entrada: unknown, agora = new Date()): Promise<{ tipo: "ok"; resultado: ResultadoBloqueioExtraordinario } | { tipo: "dados-invalidos"; mensagem: string } | { tipo: "sem-agenda" } | { tipo: "vinculo-nao-encontrado" }> {
  const lida = bloqueioExtraordinarioEntradaSchema.safeParse(entrada);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." };
  const { data, horaInicio, horaFim, motivo, vinculoId } = lida.data;
  const agenda = await buscarAgendaDaIdentidade(banco, lado.identidadeId);
  if (!agenda) return { tipo: "sem-agenda" };
  const empresaId = lado.papel === "empresa" ? await empresaDaIdentidade(banco, lado.identidadeId) : null;
  if (vinculoId) {
    const [vinculo] = empresaId
      ? await banco.select({ id: vinculosProfissionais.id }).from(vinculosProfissionais).where(and(eq(vinculosProfissionais.id, vinculoId), eq(vinculosProfissionais.empresaId, empresaId)))
      : [];
    if (!vinculo) return { tipo: "vinculo-nao-encontrado" };
  }
  const fuso = agenda.fusoHorario;
  if (data < dataLocalDoInstante(agora, fuso)) return { tipo: "dados-invalidos", mensagem: "Escolha hoje ou uma data futura." };
  const [bloqueio] = await banco
    .insert(bloqueiosAgenda)
    .values({ agendaId: agenda.id, dataInicio: data, dataFim: data, horaInicio: horaInicio ?? null, horaFim: horaFim ?? null, motivo: motivo || null, extraordinario: true, vinculoId: vinculoId ?? null })
    .returning({ id: bloqueiosAgenda.id });
  if (!bloqueio) throw new Error("Bloqueio não gravado.");
  const de = horaInicio ? instanteDoHorarioLocal(data, minutosDoDia(horaInicio), fuso) : inicioDoDia(data, fuso);
  const ate = horaFim ? instanteDoHorarioLocal(data, minutosDoDia(horaFim), fuso) : inicioDoDia(somarDias(data, 1), fuso);
  const doLado =
    empresaId !== null
      ? vinculoId
        ? eq(agendamentos.vinculoId, vinculoId)
        : or(sql`${agendamentos.vinculoId} in (select v.id from ${vinculosProfissionais} v where v.empresa_id = ${empresaId})`, eq(agendamentos.agendaId, agenda.id))
      : eq(agendamentos.agendaId, agenda.id);
  const linhas = await listarAgendamentosComPartes(banco, and(doLado, eq(agendamentos.status, "confirmado"), lt(agendamentos.inicio, ate), gt(agendamentos.fim, de)), 100, 0, "asc");
  return { tipo: "ok", resultado: { bloqueioId: bloqueio.id, afetados: linhas.map((linha) => serializarAgendamento(linha, lado.papel, agora)) } };
}
