import { bloqueiosAgenda, configuracoesAgenda } from "@jaa/banco/schema";
import { CONFIGURACAO_AGENDA_PADRAO, type BloqueioAgenda } from "@jaa/contratos";
import { and, asc, count, eq, gte, sql } from "drizzle-orm";
import { garantirAgendaDoPerfil } from "../../agendas/repositorios/repositorio-agendas.js";
import type { Executor } from "./repositorio-perfis-profissionais.js";

/*
 * PERSISTÊNCIA da agenda: configuração (linha opcional, uma por agenda) e bloqueios por data. LEITURA e
 * remoção pela AGENDA (já resolvida pelo caso de uso a partir da sessão); a gravação ainda recebe o
 * perfil, para a escrita dupla perfil_id + agenda_id (a agenda é a da identidade do perfil).
 */

export interface ConfiguracaoAgenda {
  antecedenciaMinimaMinutos: number;
  janelaMaximaDias: number;
  intervaloMinutos: number;
  lembretesMinutos: number[];
  antecedenciaAlteracaoClienteMinutos: number;
  passoHorariosMinutos: number;
}

/** Sem linha = os padrões (os mesmos das colunas). */
export async function lerConfiguracaoAgenda(banco: Executor, agendaId: string): Promise<ConfiguracaoAgenda> {
  const [linha] = await banco
    .select({
      antecedenciaMinimaMinutos: configuracoesAgenda.antecedenciaMinimaMinutos,
      janelaMaximaDias: configuracoesAgenda.janelaMaximaDias,
      intervaloMinutos: configuracoesAgenda.intervaloMinutos,
      lembretesMinutos: configuracoesAgenda.lembretesMinutos,
      antecedenciaAlteracaoClienteMinutos: configuracoesAgenda.antecedenciaAlteracaoClienteMinutos,
      passoHorariosMinutos: configuracoesAgenda.passoHorariosMinutos,
    })
    .from(configuracoesAgenda)
    .where(eq(configuracoesAgenda.agendaId, agendaId));
  return linha ?? { ...CONFIGURACAO_AGENDA_PADRAO, lembretesMinutos: [...CONFIGURACAO_AGENDA_PADRAO.lembretesMinutos] };
}

/** Grava só o que veio (o resto fica como está — ou no padrão, se a linha ainda não existia). */
export async function salvarConfiguracaoAgenda(banco: Executor, perfilId: string, dados: Partial<ConfiguracaoAgenda>): Promise<void> {
  await banco
    .insert(configuracoesAgenda)
    .values({ perfilId, agendaId: await garantirAgendaDoPerfil(banco, perfilId), ...dados })
    .onConflictDoUpdate({ target: configuracoesAgenda.perfilId, set: { ...dados, atualizadoEm: new Date() } });
}

// O banco devolve "14:00:00"; o contrato fala "14:00" (e "24:00:00" vira "24:00").
const horaCurta = (hora: string | null) => (hora === null ? null : hora.slice(0, 5));

/** Bloqueios que ainda valem: terminam em `hoje` (data local do perfil) ou depois. */
export async function listarBloqueiosDesde(banco: Executor, agendaId: string, hoje: string): Promise<BloqueioAgenda[]> {
  const linhas = await banco
    .select({
      id: bloqueiosAgenda.id,
      dataInicio: bloqueiosAgenda.dataInicio,
      dataFim: bloqueiosAgenda.dataFim,
      horaInicio: bloqueiosAgenda.horaInicio,
      horaFim: bloqueiosAgenda.horaFim,
      motivo: bloqueiosAgenda.motivo,
    })
    .from(bloqueiosAgenda)
    .where(and(eq(bloqueiosAgenda.agendaId, agendaId), gte(bloqueiosAgenda.dataFim, hoje)))
    // Dia inteiro antes de trechos do mesmo dia.
    .orderBy(asc(bloqueiosAgenda.dataInicio), sql`${bloqueiosAgenda.horaInicio} asc nulls first`, asc(bloqueiosAgenda.id));
  return linhas.map((linha) => ({ ...linha, horaInicio: horaCurta(linha.horaInicio), horaFim: horaCurta(linha.horaFim) }));
}

export function contarBloqueiosDesde(banco: Executor, agendaId: string, hoje: string): Promise<number> {
  return banco
    .select({ total: count() })
    .from(bloqueiosAgenda)
    .where(and(eq(bloqueiosAgenda.agendaId, agendaId), gte(bloqueiosAgenda.dataFim, hoje)))
    .then(([linha]) => linha?.total ?? 0);
}

export async function inserirBloqueio(
  banco: Executor,
  perfilId: string,
  dados: { dataInicio: string; dataFim: string; horaInicio: string | null; horaFim: string | null; motivo: string | null },
): Promise<string> {
  const [linha] = await banco.insert(bloqueiosAgenda).values({ perfilId, agendaId: await garantirAgendaDoPerfil(banco, perfilId), ...dados }).returning({ id: bloqueiosAgenda.id });
  if (!linha) throw new Error("Bloqueio não criado.");
  return linha.id;
}

export async function removerBloqueio(banco: Executor, agendaId: string, bloqueioId: string): Promise<boolean> {
  const removidos = await banco
    .delete(bloqueiosAgenda)
    .where(and(eq(bloqueiosAgenda.id, bloqueioId), eq(bloqueiosAgenda.agendaId, agendaId)))
    .returning({ id: bloqueiosAgenda.id });
  return removidos.length > 0;
}
