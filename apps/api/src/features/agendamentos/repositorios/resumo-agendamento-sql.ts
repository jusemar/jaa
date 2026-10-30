import type { ResumoAgendamentoNaConversa } from "@jaa/contratos";
import { sql, type SQL } from "drizzle-orm";

/**
 * Resumo do Agendamento para o CARD na conversa, lido do próprio agendamento a cada leitura (nada é
 * copiado para a mensagem): status e horário são sempre os de AGORA — reagendado, o mesmo card mostra
 * a data nova. Dia e hora no fuso do profissional, como foram combinados. Uma busca pela PK por card.
 * SQL com nomes qualificados: o Drizzle omite o nome da tabela em selects de tabela única.
 */
export function resumoAgendamentoSql(tabelaMensagens = "mensagens"): SQL<ResumoAgendamentoNaConversa | null> {
  const mensagem = sql.identifier(tabelaMensagens);

  return sql<ResumoAgendamentoNaConversa | null>`(
    select json_build_object(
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
      end
    )
    from agendamentos agendamento
    where agendamento.id = ${mensagem}.agendamento_id
  )`;
}
