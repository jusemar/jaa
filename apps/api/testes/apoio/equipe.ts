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
    // O financeiro também é indelével (0074): só aqui ele sai, antes de tudo o que ele referencia.
    const financeiro = [
      ["pedidos_correcao_financeira", "pedidos_correcao_alteracao_valida"],
      ["lancamentos_financeiros", "lancamentos_financeiros_somente_acrescimo"],
      ["itens_snapshot_financeiro", "itens_snapshot_financeiro_somente_acrescimo"],
      ["snapshots_financeiros_atendimento", "snapshots_financeiros_somente_acrescimo"],
      ["descontos_atendimento", "descontos_atendimento_alteracao_valida"],
      ["condicoes_financeiras_proposta", "condicoes_financeiras_proposta_somente_acrescimo"],
    ] as const;
    for (const [tabela, gatilho] of financeiro) await transacao.execute(sql.raw(`alter table ${tabela} disable trigger ${gatilho}`));
    await transacao.execute(sql`delete from pedidos_correcao_financeira where vinculo_id in ${vinculos}`);
    await transacao.execute(sql`delete from lancamentos_financeiros where original_id is not null and vinculo_id in ${vinculos}`);
    await transacao.execute(sql`delete from lancamentos_financeiros where vinculo_id in ${vinculos}`);
    await transacao.execute(sql`delete from itens_snapshot_financeiro where snapshot_id in (select id from snapshots_financeiros_atendimento where vinculo_id in ${vinculos})`);
    await transacao.execute(sql`delete from snapshots_financeiros_atendimento where vinculo_id in ${vinculos}`);
    await transacao.execute(sql`delete from descontos_atendimento where agendamento_id in ${pelaEmpresa}`);
    await transacao.execute(sql`delete from condicoes_financeiras_proposta where proposta_id in (select id from propostas_vinculo where vinculo_id in ${vinculos})`);
    for (const [tabela, gatilho] of financeiro) await transacao.execute(sql.raw(`alter table ${tabela} enable trigger ${gatilho}`));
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
