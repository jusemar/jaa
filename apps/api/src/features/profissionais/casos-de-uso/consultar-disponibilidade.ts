import type { Banco } from "@jaa/banco";
import {
  consultaDiasDisponiveisSchema,
  consultaDisponibilidadeSchema,
  inicioDoDia,
  somarDias,
  type AgendaPublica,
  type DataLocal,
  type DiasDisponiveisServico,
  type DisponibilidadeServico,
} from "@jaa/contratos";
import { listarOcupacoesDaAgenda } from "../../agendamentos/repositorios/repositorio-agendamentos.js";
import { buscarAgendaDaIdentidade } from "../../agendas/repositorios/repositorio-agendas.js";
import { calcularHorariosDisponiveis, janelaDeDatas, type HorarioCalculado } from "../lib/motor-disponibilidade.js";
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

type ServicoDoMotor = Pick<ServicoAgendavelRegistro, "agendaId" | "servicoPerfilId" | "fusoHorario" | "duracaoMinutos">;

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
  regras: "cliente" | "profissional" = "cliente",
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
  regras: "cliente" | "profissional" = "cliente",
): Promise<Map<DataLocal, HorarioCalculado[]>> {
  const [configuracao, periodos, bloqueios, ocupacoes] = await Promise.all([
    lerConfiguracaoAgenda(banco, servico.agendaId),
    listarPeriodosDosServicos(banco, [servico.servicoPerfilId]),
    listarBloqueiosDaData(banco, servico.agendaId, primeiraData, ultimaData),
    listarOcupacoesDaAgenda(banco, servico.agendaId, inicioDoDia(somarDias(primeiraData, -1), servico.fusoHorario), inicioDoDia(somarDias(ultimaData, 2), servico.fusoHorario), ignorarAgendamentoId),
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
        antecedenciaMinimaMinutos: regras === "profissional" ? 0 : configuracao.antecedenciaMinimaMinutos,
        janelaMaximaDias: configuracao.janelaMaximaDias,
        periodos,
        bloqueios,
        ocupacoes,
      }),
    );
  }
  return porData;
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
  regras: "cliente" | "profissional" = "cliente",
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
  regras: "cliente" | "profissional" = "cliente",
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
  regras: "cliente" | "profissional" = "cliente",
): Promise<{ datas: DataLocal[]; primeiraData: DataLocal; ultimaData: DataLocal }> {
  const { janelaMaximaDias } = await lerConfiguracaoAgenda(banco, servico.agendaId);
  const janela = janelaDeDatas(agora, servico.fusoHorario, janelaMaximaDias);
  const ultimaDoMes = somarDias(`${somarDias(`${mes}-01`, 31).slice(0, 7)}-01`, -1);
  const primeiraData = `${mes}-01` > janela.primeiraData ? `${mes}-01` : janela.primeiraData;
  const ultimaData = ultimaDoMes < janela.ultimaData ? ultimaDoMes : janela.ultimaData;
  if (primeiraData > ultimaData) return { datas: [], ...janela };

  const porData = await horariosLivresNasDatas(banco, servico, primeiraData, ultimaData, agora, ignorarAgendamentoId, regras);
  return { datas: [...porData].filter(([, horarios]) => horarios.length > 0).map(([data]) => data), ...janela };
}
