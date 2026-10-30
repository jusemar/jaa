import type { Banco } from "@jaa/banco";
import {
  consultaDiasDisponiveisSchema,
  consultaDisponibilidadeSchema,
  inicioDoDia,
  instanteDoHorarioLocal,
  minutosDoDia,
  somarDias,
  type AgendaPublica,
  type DataLocal,
  type DiasDisponiveisServico,
  type DisponibilidadeServico,
  type PapelNoAgendamento,
} from "@jaa/contratos";
import { listarOcupacoesDaAgenda } from "../../agendamentos/repositorios/repositorio-agendamentos.js";
import { buscarAgendaDaIdentidade } from "../../agendas/repositorios/repositorio-agendas.js";
import { listarPeriodosDaProposta } from "../../equipe/repositorios/repositorio-vinculos.js";
import { calcularHorariosDisponiveis, janelaDeDatas, type HorarioCalculado, type OcupacaoAgenda } from "../lib/motor-disponibilidade.js";
import { lerConfiguracaoAgenda } from "../repositorios/repositorio-agenda.js";
import {
  buscarPerfilAtivoPorIdentidade,
  buscarServicoAgendavel,
  listarBloqueiosDaData,
  listarServicosAgendaveis,
  type ServicoAgendavelRegistro,
} from "../repositorios/repositorio-disponibilidade.js";
import { listarPeriodosDosServicos, type Executor } from "../repositorios/repositorio-perfis-profissionais.js";

/*
 * DISPONIBILIDADE (só leitura). Carrega do banco o que o motor precisa — inclusive os agendamentos que
 * já ocupam a AGENDA — e devolve só
 * o que é público. Profissional inativo, serviço desativado, atividade sem "Permitir agendamento" ou
 * de catálogo desligado: indistinguível de inexistente (404 na rota).
 */

export async function obterAgendaPublica(banco: Banco, identidadeId: string, agora = new Date()): Promise<AgendaPublica | null> {
  const perfil = await buscarPerfilAtivoPorIdentidade(banco, identidadeId);
  if (!perfil) return null;
  const [configuracao, servicos] = await Promise.all([lerConfiguracaoAgenda(banco, perfil.agenda.id), listarServicosAgendaveis(banco, identidadeId)]);
  return {
    identidadeId,
    fusoHorario: perfil.agenda.fusoHorario,
    ...janelaDeDatas(agora, perfil.agenda.fusoHorario, configuracao.janelaMaximaDias),
    servicos: servicos.map((servico) => ({
      id: servico.id,
      nome: servico.nome,
      descricao: servico.descricao,
      precoCentavos: servico.precoCentavos,
      duracaoMinutos: servico.duracaoMinutos,
      atividade: { nome: servico.atividadeNome },
    })),
  };
}

// O motor trabalha pela AGENDA do serviço (a da atividade) e no fuso DELA; o perfil não entra no cálculo.
/**
 * AGENDA PÚBLICA DA IDENTIDADE (sem exigir Perfil Profissional): aberta só com a agenda ATIVA e ao menos um
 * serviço agendável — é a resposta para "esta pessoa recebe agendamentos?". Mesma projeção pública da
 * agenda do profissional; nada da busca/vitrine profissional entra aqui.
 */
export async function obterAgendaPublicaDaIdentidade(banco: Banco, identidadeId: string, agora = new Date()): Promise<AgendaPublica | null> {
  const agenda = await buscarAgendaDaIdentidade(banco, identidadeId);
  if (!agenda?.ativa) return null;
  const [configuracao, servicos] = await Promise.all([lerConfiguracaoAgenda(banco, agenda.id), listarServicosAgendaveis(banco, identidadeId)]);
  if (servicos.length === 0) return null;
  return {
    identidadeId,
    fusoHorario: agenda.fusoHorario,
    ...janelaDeDatas(agora, agenda.fusoHorario, configuracao.janelaMaximaDias),
    servicos: servicos.map((servico) => ({
      id: servico.id,
      nome: servico.nome,
      descricao: servico.descricao,
      precoCentavos: servico.precoCentavos,
      duracaoMinutos: servico.duracaoMinutos,
      atividade: { nome: servico.atividadeNome },
    })),
  };
}

/*
 * O que o motor calcula — duas origens, o MESMO motor:
 * - serviço DIRETO da agenda (como sempre): grade da atividade, regras e bloqueios da própria agenda;
 * - OFERTA de um vínculo com empresa (0072): a grade do VÍNCULO (proposta vigente), as regras de marcação
 *   da agenda da EMPRESA (antecedência, janela, passo) e o que prende a PESSOA — os agendamentos e os
 *   bloqueios da agenda física do profissional (`agendaId`) e o intervalo dele. Assim um horário ocupado em
 *   qualquer lugar não aparece em lugar nenhum.
 */
export type ServicoDoMotor =
  | (Pick<ServicoAgendavelRegistro, "agendaId" | "servicoPerfilId" | "fusoHorario" | "duracaoMinutos"> & { oferta?: undefined })
  | { oferta: { propostaId: string; agendaEmpresaId: string; fusoProfissional: string; vinculoId: string }; agendaId: string; fusoHorario: string; duracaoMinutos: number };

/**
 * Os horários livres de um serviço agendável numa data LOCAL do profissional — a ÚNICA montagem do
 * motor, usada pela consulta pública E pela confirmação do agendamento (dentro da transação dela).
 * Ocupações = agendamentos que ainda prendem horário, de TODAS as atividades da agenda, perto da data
 * (um dia antes e um depois cobrem intervalo e atendimento que encostam na meia-noite).
 */
export async function horariosLivresDoServico(
  banco: Executor,
  servico: ServicoDoMotor,
  data: DataLocal,
  agora: Date,
  // Reagendamento: o próprio agendamento não ocupa o horário que vai trocar.
  ignorarAgendamentoId?: string,
  /*
   * De quem é o pedido. "cliente" (marcar online): todas as regras. "profissional" (ele mesmo administra
   * a própria Agenda): sem a antecedência mínima — que é só para o cliente marcar —, mas com tudo o resto
   * (grade, bloqueios, duração, intervalo, janela, ocupação e nunca no passado).
   */
  regras: PapelNoAgendamento = "cliente",
): Promise<HorarioCalculado[]> {
  return (await horariosLivresNasDatas(banco, servico, data, data, agora, ignorarAgendamentoId, regras)).get(data) ?? [];
}

/**
 * O mesmo, para CADA data de `primeiraData` a `ultimaData` (o calendário do mês): o banco é lido UMA vez
 * para o intervalo todo (configuração, grade, bloqueios e ocupações) e o motor roda por data, em memória.
 */
export async function horariosLivresNasDatas(
  banco: Executor,
  servico: ServicoDoMotor,
  primeiraData: DataLocal,
  ultimaData: DataLocal,
  agora: Date,
  ignorarAgendamentoId?: string,
  regras: PapelNoAgendamento = "cliente",
): Promise<Map<DataLocal, HorarioCalculado[]>> {
  const de = inicioDoDia(somarDias(primeiraData, -1), servico.fusoHorario);
  const ate = inicioDoDia(somarDias(ultimaData, 2), servico.fusoHorario);
  const [configuracao, periodos, bloqueios, ocupacoes] = servico.oferta
    ? await insumosDaOferta(banco, servico, primeiraData, ultimaData, de, ate, ignorarAgendamentoId)
    : await Promise.all([
        lerConfiguracaoAgenda(banco, servico.agendaId),
        listarPeriodosDosServicos(banco, [servico.servicoPerfilId]),
        listarBloqueiosDaData(banco, servico.agendaId, primeiraData, ultimaData),
        listarOcupacoesDaAgenda(banco, servico.agendaId, de, ate, ignorarAgendamentoId),
      ]);
  const porData = new Map<DataLocal, HorarioCalculado[]>();
  for (let data = primeiraData; data <= ultimaData; data = somarDias(data, 1)) {
    porData.set(
      data,
      calcularHorariosDisponiveis({
        data,
        fusoHorario: servico.fusoHorario,
        agora,
        duracaoMinutos: servico.duracaoMinutos,
        intervaloMinutos: configuracao.intervaloMinutos,
        // O passo do PROFISSIONAL: o mesmo para consultar, montar o calendário, confirmar e reagendar.
        passoMinutos: configuracao.passoHorariosMinutos,
        // A antecedência mínima é só para o CLIENTE marcar online; quem administra (profissional, empresa) não a segue.
        antecedenciaMinimaMinutos: regras === "cliente" ? configuracao.antecedenciaMinimaMinutos : 0,
        janelaMaximaDias: configuracao.janelaMaximaDias,
        periodos,
        bloqueios,
        ocupacoes,
      }),
    );
  }
  return porData;
}

/**
 * Insumos da OFERTA de um vínculo: regras de marcação da EMPRESA com o intervalo da PESSOA (o mesmo que o
 * trigger de conflito usa), a grade do vínculo, os bloqueios da empresa (no fuso dela, como a grade) e, como
 * ocupação, os agendamentos E os bloqueios da agenda física do profissional (convertidos em instantes no
 * fuso DELE — a data local dele pode não ser a da empresa).
 */
async function insumosDaOferta(
  banco: Executor,
  servico: Extract<ServicoDoMotor, { oferta: object }>,
  primeiraData: DataLocal,
  ultimaData: DataLocal,
  de: Date,
  ate: Date,
  ignorarAgendamentoId: string | undefined,
) {
  const { propostaId, agendaEmpresaId, fusoProfissional, vinculoId } = servico.oferta;
  const [regras, daPessoa, periodos, bloqueiosEmpresa, agendados, bloqueiosPessoa] = await Promise.all([
    lerConfiguracaoAgenda(banco, agendaEmpresaId),
    lerConfiguracaoAgenda(banco, servico.agendaId),
    listarPeriodosDaProposta(banco, propostaId),
    // Os da empresa inteira e os deste profissional na empresa (nunca os de outro vínculo).
    listarBloqueiosDaData(banco, agendaEmpresaId, primeiraData, ultimaData, vinculoId),
    listarOcupacoesDaAgenda(banco, servico.agendaId, de, ate, ignorarAgendamentoId),
    listarBloqueiosDaData(banco, servico.agendaId, somarDias(primeiraData, -1), somarDias(ultimaData, 1)),
  ]);
  const configuracao = { ...regras, intervaloMinutos: daPessoa.intervaloMinutos };
  return [configuracao, periodos, bloqueiosEmpresa, [...agendados, ...bloqueiosComoOcupacoes(bloqueiosPessoa, fusoProfissional, daPessoa.intervaloMinutos)]] as const;
}

/*
 * Bloqueio da PESSOA visto de fora: um trecho de tempo ocupado. O motor soma o intervalo depois de cada
 * ocupação; o bloqueio não tem intervalo próprio, então o fim é descontado dele antes.
 */
export function bloqueiosComoOcupacoes(
  bloqueios: ReadonlyArray<{ dataInicio: string; dataFim: string; horaInicio: string | null; horaFim: string | null }>,
  fuso: string,
  intervaloMinutos: number,
): OcupacaoAgenda[] {
  const ocupacoes: OcupacaoAgenda[] = [];
  for (const bloqueio of bloqueios) {
    for (let data = bloqueio.dataInicio; data <= bloqueio.dataFim; data = somarDias(data, 1)) {
      const inicio = bloqueio.horaInicio ? instanteDoHorarioLocal(data, minutosDoDia(bloqueio.horaInicio), fuso) : inicioDoDia(data, fuso);
      const fim = bloqueio.horaFim ? instanteDoHorarioLocal(data, minutosDoDia(bloqueio.horaFim), fuso) : inicioDoDia(somarDias(data, 1), fuso);
      ocupacoes.push({ inicio, fim: new Date(fim.getTime() - intervaloMinutos * 60_000) });
    }
  }
  return ocupacoes;
}

export type ResultadoDisponibilidade =
  | { tipo: "calculada"; disponibilidade: DisponibilidadeServico }
  | { tipo: "dados-invalidos"; mensagem: string }
  | { tipo: "servico-nao-encontrado" };

export async function consultarDisponibilidade(
  banco: Banco,
  identidadeId: string,
  servicoOferecidoId: string,
  entrada: unknown,
  agora = new Date(),
  regras: PapelNoAgendamento = "cliente",
): Promise<ResultadoDisponibilidade> {
  const consulta = consultaDisponibilidadeSchema.safeParse(entrada);
  if (!consulta.success) return { tipo: "dados-invalidos", mensagem: consulta.error.issues[0]?.message ?? "Data inválida." };
  const { data } = consulta.data;

  const servico = await buscarServicoAgendavel(banco, identidadeId, servicoOferecidoId);
  if (!servico) return { tipo: "servico-nao-encontrado" };
  const horarios = await horariosLivresDoServico(banco, servico, data, agora, undefined, regras);

  return {
    tipo: "calculada",
    disponibilidade: {
      data,
      fusoHorario: servico.fusoHorario,
      duracaoMinutos: servico.duracaoMinutos,
      horarios: horarios.map((horario) => ({ hora: horario.hora, inicio: horario.inicio.toISOString() })),
    },
  };
}

export type ResultadoDiasDisponiveis =
  | { tipo: "calculada"; dias: DiasDisponiveisServico }
  | { tipo: "dados-invalidos"; mensagem: string }
  | { tipo: "servico-nao-encontrado" };

/**
 * Em que dias do MÊS o serviço tem pelo menos um horário (para o calendário marcar os outros como sem
 * horário). Só as datas dentro da janela de agendamento são calculadas; as de fora já não têm horário.
 */
export async function consultarDiasDisponiveis(
  banco: Banco,
  identidadeId: string,
  servicoOferecidoId: string,
  entrada: unknown,
  agora = new Date(),
  regras: PapelNoAgendamento = "cliente",
): Promise<ResultadoDiasDisponiveis> {
  const consulta = consultaDiasDisponiveisSchema.safeParse(entrada);
  if (!consulta.success) return { tipo: "dados-invalidos", mensagem: consulta.error.issues[0]?.message ?? "Mês inválido." };
  const { mes } = consulta.data;

  const servico = await buscarServicoAgendavel(banco, identidadeId, servicoOferecidoId);
  if (!servico) return { tipo: "servico-nao-encontrado" };
  const { datas } = await diasComHorarioNoMes(banco, servico, mes, agora, undefined, regras);
  return { tipo: "calculada", dias: { mes, fusoHorario: servico.fusoHorario, duracaoMinutos: servico.duracaoMinutos, datas } };
}

/**
 * As datas do MÊS (AAAA-MM) em que o serviço tem pelo menos um horário — a ÚNICA montagem do calendário,
 * usada pelo novo agendamento e pelo reagendamento (com `ignorarAgendamentoId` e a duração contratada).
 * Só as datas dentro da janela são calculadas; as de fora já não têm horário. Devolve também a janela
 * (hoje até hoje + janela, no fuso da agenda), para o calendário saber o que é "fora do período".
 */
export async function diasComHorarioNoMes(
  banco: Executor,
  servico: ServicoDoMotor,
  mes: string,
  agora: Date,
  ignorarAgendamentoId?: string,
  regras: PapelNoAgendamento = "cliente",
): Promise<{ datas: DataLocal[]; primeiraData: DataLocal; ultimaData: DataLocal }> {
  // A janela é a de quem recebe a marcação: a agenda do serviço ou, na oferta de um vínculo, a da empresa.
  const { janelaMaximaDias } = await lerConfiguracaoAgenda(banco, servico.oferta ? servico.oferta.agendaEmpresaId : servico.agendaId);
  const janela = janelaDeDatas(agora, servico.fusoHorario, janelaMaximaDias);
  const ultimaDoMes = somarDias(`${somarDias(`${mes}-01`, 31).slice(0, 7)}-01`, -1);
  const primeiraData = `${mes}-01` > janela.primeiraData ? `${mes}-01` : janela.primeiraData;
  const ultimaData = ultimaDoMes < janela.ultimaData ? ultimaDoMes : janela.ultimaData;
  if (primeiraData > ultimaData) return { datas: [], ...janela };

  const porData = await horariosLivresNasDatas(banco, servico, primeiraData, ultimaData, agora, ignorarAgendamentoId, regras);
  return { datas: [...porData].filter(([, horarios]) => horarios.length > 0).map(([data]) => data), ...janela };
}
