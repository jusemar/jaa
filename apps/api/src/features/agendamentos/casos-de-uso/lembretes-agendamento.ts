import type { Banco } from "@jaa/banco";
import { notificacoes } from "@jaa/banco/schema";
import { LEMBRETES_AGENDAMENTO_MINUTOS } from "@jaa/contratos";
import { inArray, sql } from "drizzle-orm";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import { manterRecentes, type NotificacaoRegistro } from "../../notificacoes/repositorios/repositorio-notificacoes.js";
import { publicarAvisos } from "../lib/avisos-agendamento.js";

/*
 * LEMBRETES ANTES DO ATENDIMENTO — avisos do Jaaa para o CLIENTE (o profissional já tem a Agenda e
 * recebe os avisos de novo/reagendado/cancelado). Quais lembretes valem é escolha de quem tem a AGENDA
 * (`configuracoes_agenda.lembretes_minutos` da agenda do agendamento; sem linha, os padrões 24 h e 1 h);
 * o nome no aviso é o da identidade dona da agenda.
 *
 * Tudo é decidido NUM comando só, no banco, com o estado de AGORA:
 * - só agendamento `confirmado` e que ainda não começou (cancelado, concluído e "não compareceu" nunca
 *   recebem; o próprio comando é a revalidação);
 * - o momento do lembrete é o INSTANTE do início menos os minutos (24 h = 1440 min reais, sem conta de
 *   relógio local); o texto mostra dia e hora no fuso do atendimento (o gravado nele na confirmação);
 * - só se o horário atual já estava marcado naquele momento: agendado (ou reagendado) a 3 h do início
 *   não recebe "faltam 24 horas";
 * - atrasado (API fora do ar), o lembrete só vale até 1/4 da sua antecedência depois do momento certo
 *   (24 h → até 6 h; 1 h → até 15 min): "faltam 24 horas" nunca chega com 10 h faltando. E vale só o
 *   mais próximo: se o de 1 h já está na hora, o de 24 h não sai;
 * - a chave da ocorrência leva o INÍCIO: reagendou, o lembrete do horário antigo nunca mais casa, e o
 *   do novo horário é outra ocorrência;
 * - `ON CONFLICT DO NOTHING` na chave única: retry, duas voltas ou duas instâncias → um aviso só;
 * - depois, a retenção da central (20 mais recentes, 30 dias) de cada destinatário que ganhou aviso.
 * `agora` vem de fora: a rotina usa o relógio; os testes, um instante escolhido.
 */

const MAIOR_ANTECEDENCIA = Math.max(...LEMBRETES_AGENDAMENTO_MINUTOS);

export async function processarLembretes({ banco, eventosMensagens }: { banco: Banco; eventosMensagens: CanalEventosMensagens }, agora = new Date()): Promise<NotificacaoRegistro[]> {
  const instante = agora.toISOString();
  const padrao = sql.raw(`'{${LEMBRETES_AGENDAMENTO_MINUTOS.join(",")}}'::integer[]`);
  const resultado = await banco.execute<{ id: string }>(sql`
    insert into notificacoes (identidade_id, tipo, agendamento_id, chave, dados)
    select
      agendamento.cliente_identidade_id,
      'agendamento_lembrete',
      agendamento.id,
      'lembrete:' || lembrete.minutos || ':' || to_char(agendamento.inicio at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      jsonb_build_object(
        'papel', 'cliente',
        'servicoNome', agendamento.servico_nome,
        'outraParteNome', profissional.nome_exibicao,
        'data', to_char(agendamento.inicio at time zone agendamento.fuso_horario, 'YYYY-MM-DD'),
        'hora', to_char(agendamento.inicio at time zone agendamento.fuso_horario, 'HH24:MI'),
        'minutosAntes', lembrete.minutos
      )
    from agendamentos agendamento
    join agendas agenda on agenda.id = agendamento.agenda_id
    join identidades profissional on profissional.id = agenda.identidade_id
    left join configuracoes_agenda configuracao on configuracao.agenda_id = agendamento.agenda_id
    cross join lateral unnest(coalesce(configuracao.lembretes_minutos, ${padrao})) as lembrete(minutos)
    where agendamento.status = 'confirmado'
      -- Cliente sem conta (0078): não há a quem lembrar pelo Jaaa.
      and agendamento.cliente_identidade_id is not null
      and agendamento.chegada_em is null
      and agendamento.inicio_real_em is null
      and agendamento.inicio > ${instante}::timestamptz
      and agendamento.inicio <= ${instante}::timestamptz + make_interval(mins => ${MAIOR_ANTECEDENCIA})
      and agendamento.inicio - make_interval(mins => lembrete.minutos) <= ${instante}::timestamptz
      and agendamento.inicio - make_interval(mins => lembrete.minutos - lembrete.minutos / 4) > ${instante}::timestamptz
      and agendamento.inicio - make_interval(mins => lembrete.minutos) >= (
        select max(evento.criado_em) from historico_agendamento evento
        where evento.agendamento_id = agendamento.id and evento.evento in ('confirmado', 'reagendado')
      )
      and not exists (
        select 1 from unnest(coalesce(configuracao.lembretes_minutos, ${padrao})) as mais_proximo(minutos)
        where mais_proximo.minutos < lembrete.minutos
          and agendamento.inicio - make_interval(mins => mais_proximo.minutos) <= ${instante}::timestamptz
      )
    on conflict (identidade_id, agendamento_id, chave) do nothing
    returning id
  `);
  if (resultado.rows.length === 0) return [];
  const criadas = await banco
    .select()
    .from(notificacoes)
    .where(inArray(notificacoes.id, resultado.rows.map((linha) => linha.id)));
  publicarAvisos(eventosMensagens, criadas);
  // Uma transação curta por destinatário (a trava da retenção vale até o commit dela).
  for (const identidadeId of new Set(criadas.map((criada) => criada.identidadeId))) await banco.transaction((transacao) => manterRecentes(transacao, identidadeId));
  return criadas;
}

/**
 * Próximo instante em que ALGUM lembrete pode ficar na hora (início − minutos, ainda no futuro), para a
 * rotina não perguntar ao banco antes disso. É um limite INFERIOR: as demais condições (horário marcado
 * antes do lembrete, o mais próximo vence) são conferidas pelo próprio `processarLembretes` na hora —
 * acordar cedo demais só gera uma volta vazia, nunca perde lembrete. Novo agendamento ou reagendamento
 * chega por comando HTTP, que faz a rotina recalcular este instante.
 */
export async function proximoMomentoDeLembrete(banco: Banco, agora = new Date()): Promise<Date | null> {
  const instante = agora.toISOString();
  const padrao = sql.raw(`'{${LEMBRETES_AGENDAMENTO_MINUTOS.join(",")}}'::integer[]`);
  const resultado = await banco.execute<{ proximo: Date | string | null }>(sql`
    select min(agendamento.inicio - make_interval(mins => lembrete.minutos)) as proximo
    from agendamentos agendamento
    left join configuracoes_agenda configuracao on configuracao.agenda_id = agendamento.agenda_id
    cross join lateral unnest(coalesce(configuracao.lembretes_minutos, ${padrao})) as lembrete(minutos)
    where agendamento.status = 'confirmado'
      -- Cliente sem conta (0078): não há a quem lembrar pelo Jaaa.
      and agendamento.cliente_identidade_id is not null
      and agendamento.chegada_em is null
      and agendamento.inicio_real_em is null
      and agendamento.inicio > ${instante}::timestamptz
      and agendamento.inicio - make_interval(mins => lembrete.minutos) > ${instante}::timestamptz
  `);
  const proximo = resultado.rows[0]?.proximo;
  return proximo ? new Date(proximo) : null;
}
