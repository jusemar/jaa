import type { Banco } from "@jaa/banco";
import { consultaAgendaDoDiaSchema, consultaResumoMesSchema, dataLocalDoInstante, inicioDoDia, somarDias, type AgendaDoDia, type ResumoMesAgenda } from "@jaa/contratos";
import { agendaDoPerfil } from "../../agendas/repositorios/repositorio-agendas.js";
import { buscarPerfilPorIdentidade } from "../../profissionais/repositorios/repositorio-perfis-profissionais.js";
import { serializarAgendamento } from "../lib/serializar-agendamento.js";
import { contarAgendamentosPorDia, listarAgendamentosDaAgendaEntre, listarBloqueiosEntre } from "../repositorios/repositorio-agendamentos.js";

/*
 * AGENDA DO PROFISSIONAL (área "Agenda") — só leitura, sempre da PRÓPRIA agenda: quem tem o perfil
 * (identidade pessoal da sessão) lê a agenda da sua identidade. Dias LOCAIS da agenda (`fuso_horario`
 * dela): "hoje" e "dia 20" são os de quem atende. As ações em cada agendamento continuam nas rotas de
 * gestão; os bloqueios, nas rotas da configuração da agenda.
 */

type SemPerfil = { tipo: "sem-perfil" };
type DadosInvalidos = { tipo: "dados-invalidos"; mensagem: string };

export async function agendaDoDia(banco: Banco, profissionalIdentidadeId: string, consulta: unknown, agora = new Date()): Promise<{ tipo: "ok"; agenda: AgendaDoDia } | SemPerfil | DadosInvalidos> {
  const lida = consultaAgendaDoDiaSchema.safeParse(consulta);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Data inválida." };
  const perfil = await buscarPerfilPorIdentidade(banco, profissionalIdentidadeId);
  if (!perfil) return { tipo: "sem-perfil" };
  const agenda = await agendaDoPerfil(banco, perfil);
  const fuso = agenda.fusoHorario;
  const hoje = dataLocalDoInstante(agora, fuso);
  const data = lida.data.data ?? hoje;
  const [linhas, bloqueios] = await Promise.all([
    listarAgendamentosDaAgendaEntre(banco, agenda.id, inicioDoDia(data, fuso), inicioDoDia(somarDias(data, 1), fuso)),
    listarBloqueiosEntre(banco, agenda.id, data, data),
  ]);
  return {
    tipo: "ok",
    agenda: { data, hoje, fusoHorario: fuso, agendamentos: linhas.map((linha) => serializarAgendamento(linha, "profissional", agora)), bloqueios },
  };
}

export async function resumoDoMes(banco: Banco, profissionalIdentidadeId: string, consulta: unknown, agora = new Date()): Promise<{ tipo: "ok"; resumo: ResumoMesAgenda } | SemPerfil | DadosInvalidos> {
  const lida = consultaResumoMesSchema.safeParse(consulta);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Mês inválido." };
  const perfil = await buscarPerfilPorIdentidade(banco, profissionalIdentidadeId);
  if (!perfil) return { tipo: "sem-perfil" };
  const agenda = await agendaDoPerfil(banco, perfil);
  const fuso = agenda.fusoHorario;
  const { mes } = lida.data;
  const primeiro = `${mes}-01`;
  const dias: string[] = [];
  for (let data = primeiro; data.startsWith(mes); data = somarDias(data, 1)) dias.push(data);
  const ultimo = dias.at(-1) ?? primeiro;
  const [contagem, bloqueios] = await Promise.all([
    contarAgendamentosPorDia(banco, agenda.id, fuso, inicioDoDia(primeiro, fuso), inicioDoDia(somarDias(ultimo, 1), fuso)),
    listarBloqueiosEntre(banco, agenda.id, primeiro, ultimo),
  ]);
  return {
    tipo: "ok",
    resumo: {
      mes,
      hoje: dataLocalDoInstante(agora, fuso),
      dias: dias.map((data) => {
        const doDia = bloqueios.filter((bloqueio) => bloqueio.dataInicio <= data && data <= bloqueio.dataFim);
        const bloqueio = doDia.some((item) => item.horaInicio === null) ? "dia" : doDia.length > 0 ? "parcial" : null;
        return { data, agendamentos: contagem.get(data) ?? 0, bloqueio };
      }),
    },
  };
}
