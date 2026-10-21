import { servicosPerfil } from "@jaa/banco/schema";
import { and, eq } from "drizzle-orm";
import { travarAgenda } from "../../agendamentos/repositorios/repositorio-agendamentos.js";
import { buscarPerfilPorIdentidade, buscarServicoDoPerfil, travarPerfilPorIdentidade, type Transacao } from "../../profissionais/repositorios/repositorio-perfis-profissionais.js";
import { agendaDoPerfil, buscarAgendaDaIdentidade } from "../repositorios/repositorio-agendas.js";

/*
 * QUEM OPERA A AGENDA, numa transação, pelas duas portas — os casos de uso são os MESMOS:
 * - "perfil": rotas do Perfil Profissional (`/profissional/...`). Exige o perfil da identidade (como
 *   sempre) e trava a linha DELE; a agenda é a da identidade do perfil. Atividade = a do perfil.
 * - "agenda": rotas da agenda (`/agenda/...`). Exige só a AGENDA da identidade e trava a linha DELA;
 *   o perfil, se existir, vai junto na escrita dupla. Atividade = qualquer uma da agenda.
 */

export type Via = "perfil" | "agenda";

export type SemPerfil = { tipo: "perfil-nao-encontrado" };
export type SemAgenda = { tipo: "agenda-nao-encontrada" };
export type SemDono = SemPerfil | SemAgenda;

export type DonoTravado = { agendaId: string; fusoHorario: string; perfilId: string | null };

// Pela porta da agenda, o único "não existe" é a agenda; pela do perfil, o perfil.
export function travarDono(transacao: Transacao, identidadeId: string, via: "agenda"): Promise<DonoTravado | SemAgenda>;
export function travarDono(transacao: Transacao, identidadeId: string, via: Via): Promise<DonoTravado | SemDono>;
export async function travarDono(transacao: Transacao, identidadeId: string, via: Via): Promise<DonoTravado | SemDono> {
  if (via === "perfil") {
    const perfil = await travarPerfilPorIdentidade(transacao, identidadeId);
    if (!perfil) return { tipo: "perfil-nao-encontrado" };
    const agenda = await agendaDoPerfil(transacao, perfil);
    return { agendaId: agenda.id, fusoHorario: agenda.fusoHorario, perfilId: perfil.id };
  }
  const agenda = await buscarAgendaDaIdentidade(transacao, identidadeId);
  if (!agenda) return { tipo: "agenda-nao-encontrada" };
  await travarAgenda(transacao, agenda.id);
  const perfil = await buscarPerfilPorIdentidade(transacao, identidadeId);
  return { agendaId: agenda.id, fusoHorario: agenda.fusoHorario, perfilId: perfil?.id ?? null };
}

/** O dono (travado) e a atividade DELE, ou o motivo de não existir para quem pergunta (de outro = inexistente). */
export async function atividadeDoDono(
  transacao: Transacao,
  identidadeId: string,
  servicoPerfilId: string,
  via: Via,
): Promise<DonoTravado | SemDono | { tipo: "servico-nao-encontrado" }> {
  const dono = await travarDono(transacao, identidadeId, via);
  if ("tipo" in dono) return dono;
  const existe =
    via === "perfil"
      ? Boolean(dono.perfilId && (await buscarServicoDoPerfil(transacao, dono.perfilId, servicoPerfilId)))
      : (await transacao.select({ id: servicosPerfil.id }).from(servicosPerfil).where(and(eq(servicosPerfil.id, servicoPerfilId), eq(servicosPerfil.agendaId, dono.agendaId)))).length > 0;
  return existe ? dono : { tipo: "servico-nao-encontrado" };
}
