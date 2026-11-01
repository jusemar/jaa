import type { ResumoAgendamentoNaConversa } from "@jaa/contratos";
import { sql, type SQL } from "drizzle-orm";

/**
 * Resumo do Agendamento para o CARD na conversa, lido do próprio agendamento a cada leitura (nada é
 * copiado para a mensagem): status e horário são sempre os de AGORA — reagendado, o mesmo card mostra
 * a data nova. Dia e hora no fuso do profissional, como foram combinados. Uma busca pela PK por card.
 * `cobranca` usa as mesmas fontes do detalhe (snapshot; antes dele, extras autorizados e desconto APLICADO); sem
 * nada disso, a chave nem vai: o card de quem não usa o financeiro continua byte a byte igual.
 * SQL com nomes qualificados: o Drizzle omite o nome da tabela em selects de tabela única.
 */
export function resumoAgendamentoSql(tabelaMensagens = "mensagens"): SQL<ResumoAgendamentoNaConversa | null> {
  const mensagem = sql.identifier(tabelaMensagens);

  return sql<ResumoAgendamentoNaConversa | null>`(
    select jsonb_strip_nulls(jsonb_build_object(
      'id', agendamento.id,
      'status', agendamento.status,
      'clienteIdentidadeId', agendamento.cliente_identidade_id,
      'servicoNome', agendamento.servico_nome,
      'data', to_char(agendamento.inicio at time zone agendamento.fuso_horario, 'YYYY-MM-DD'),
      'hora', to_char(agendamento.inicio at time zone agendamento.fuso_horario, 'HH24:MI'),
      'duracaoMinutos', agendamento.duracao_minutos,
      'precoCentavos', agendamento.preco_centavos,
      'viaEmpresa', agendamento.vinculo_id is not null,
      'etapa', case
        when agendamento.status <> 'confirmado' then agendamento.status::text
        when agendamento.inicio_real_em is not null then 'em_atendimento'
        when agendamento.chegada_em is not null then 'chegou'
        else 'agendado'
      end,
      'cobranca', coalesce(
        (select jsonb_build_object('situacao', 'pago', 'valorCentavos', registro.cobrado_centavos, 'descontoCentavos', registro.desconto_centavos)
         from snapshots_financeiros_atendimento registro where registro.agendamento_id = agendamento.id),
        (select case
           when agendamento.status = 'confirmado' and (soma.desconto > 0 or soma.extras > 0)
             then jsonb_build_object('situacao', 'a_pagar', 'valorCentavos', greatest(agendamento.preco_centavos + soma.extras - soma.desconto, 0), 'descontoCentavos', soma.desconto)
           when agendamento.status = 'concluido' and soma.extras > 0
             then jsonb_build_object('situacao', 'total', 'valorCentavos', agendamento.preco_centavos + soma.extras, 'descontoCentavos', 0)
         end
         from (select
           coalesce((select sum(extra.preco_centavos) from servicos_extras_atendimento extra where extra.agendamento_id = agendamento.id and extra.situacao = 'autorizado'), 0)::int as extras,
           coalesce((select desconto.valor_centavos from descontos_atendimento desconto where desconto.agendamento_id = agendamento.id and desconto.situacao = 'aplicado'), 0) as desconto) soma)
      )
    ))
    from agendamentos agendamento
    where agendamento.id = ${mensagem}.agendamento_id
  )`;
}
