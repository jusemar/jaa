import type { Banco } from "@jaa/banco";
import { agendamentos, mensagens, notificacoes, vinculosProfissionais } from "@jaa/banco/schema";
import { inArray, sql } from "drizzle-orm";

/*
 * Limpeza de teste dos VÍNCULOS de empresas de teste. Vínculo, proposta, oferta e grade são indeléveis no
 * banco (triggers da 0072) — por isso, só aqui, no banco DESCARTÁVEL de teste, os triggers que recusam a
 * exclusão são desligados dentro de uma transação e religados antes do commit. Antes: os agendamentos pela
 * empresa (e os cards deles), que referenciam as ofertas com RESTRICT.
 */
export async function apagarVinculosDasEmpresas(banco: Banco, empresaIds: string[]): Promise<void> {
  if (empresaIds.length === 0) return;
  await banco.transaction(async (transacao) => {
    const vinculos = transacao.select({ id: vinculosProfissionais.id }).from(vinculosProfissionais).where(inArray(vinculosProfissionais.empresaId, empresaIds));
    const pelaEmpresa = transacao.select({ id: agendamentos.id }).from(agendamentos).where(inArray(agendamentos.vinculoId, vinculos));
    await transacao.delete(notificacoes).where(inArray(notificacoes.agendamentoId, pelaEmpresa));
    await transacao.delete(mensagens).where(inArray(mensagens.agendamentoId, pelaEmpresa));
    await transacao.delete(agendamentos).where(inArray(agendamentos.vinculoId, vinculos));
    const gatilhos = [
      ["vinculos_profissionais", "vinculos_profissionais_alteracao_valida"],
      ["propostas_vinculo", "propostas_vinculo_alteracao_valida"],
      ["servicos_proposta_vinculo", "servicos_proposta_vinculo_somente_acrescimo"],
      ["periodos_proposta_vinculo", "periodos_proposta_vinculo_somente_acrescimo"],
    ] as const;
    for (const [tabela, gatilho] of gatilhos) await transacao.execute(sql.raw(`alter table ${tabela} disable trigger ${gatilho}`));
    const ids = (await vinculos).map((linha) => linha.id);
    if (ids.length > 0) {
      const lista = sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      );
      await transacao.execute(sql`update vinculos_profissionais set proposta_vigente_id = null, status = 'cancelado', ativado_em = null, finalizado_em = coalesce(finalizado_em, now()), finalizado_por = coalesce(finalizado_por, 'empresa') where id in (${lista})`);
      await transacao.execute(sql`delete from periodos_proposta_vinculo where proposta_id in (select id from propostas_vinculo where vinculo_id in (${lista}))`);
      await transacao.execute(sql`delete from servicos_proposta_vinculo where vinculo_id in (${lista})`);
      await transacao.execute(sql`delete from notificacoes where vinculo_id in (${lista})`);
      await transacao.execute(sql`delete from propostas_vinculo where vinculo_id in (${lista})`);
      await transacao.execute(sql`delete from vinculos_profissionais where id in (${lista})`);
    }
    for (const [tabela, gatilho] of gatilhos) await transacao.execute(sql.raw(`alter table ${tabela} enable trigger ${gatilho}`));
  });
}
