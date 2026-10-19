import type { Banco } from "@jaa/banco";
import { bloqueiosIdentidade, conversas, identidades, mensagens, participantesConversa } from "@jaa/banco/schema";
import { and, asc, desc, eq, inArray, lt, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { colunasMensagemCompleta, visivelPara, type MensagemRegistro } from "../../mensagens/repositorios/repositorio-mensagens.js";
import { naoLidasSql } from "./nao-lidas-sql.js";

export interface ParticipanteRegistro {
  identidadeId: string;
  tipo: "pessoal" | "empresarial";
  nomeExibicao: string;
  nomeUsuario: string;
}

// Mesma chave para A↔B e B↔A.
export function chaveConversaDireta(identidadeA: string, identidadeB: string): string {
  return identidadeA < identidadeB ? `${identidadeA}:${identidadeB}` : `${identidadeB}:${identidadeA}`;
}

type Transacao = Parameters<Parameters<Banco["transaction"]>[0]>[0];

/**
 * Retorna a conversa direta entre duas identidades, criando-a se ainda não existir.
 * Concorrência: a chave direta é UNIQUE. Duas criações simultâneas disputam a mesma linha;
 * a perdedora não insere nada (ON CONFLICT DO NOTHING) e lê a conversa já confirmada.
 * Conversa e participantes são gravados na mesma transação: nunca existe conversa sem os dois.
 */
export async function obterOuCriarConversaDireta(
  banco: Banco,
  identidadeA: string,
  identidadeB: string,
  /*
   * Teto de conversas da identidade A (visitante do Link do Jaa). Só uma conversa NOVA conta: reabrir
   * uma que já existe nunca é recusado. A trava por identidade impede que aberturas simultâneas
   * passem juntas do teto.
   */
  limiteDeConversas?: number,
): Promise<{ conversaId: string; criada: boolean } | { limiteAtingido: true }> {
  const resultado = await banco.transaction(async (transacao) => {
    if (limiteDeConversas !== undefined) {
      await transacao.execute(sql`select pg_advisory_xact_lock(hashtext(${`jaa:conversas:${identidadeA}`}))`);
      const [existe] = await transacao.select({ id: conversas.id }).from(conversas).where(eq(conversas.chaveDireta, chaveConversaDireta(identidadeA, identidadeB))).limit(1);
      if (!existe) {
        const [linha] = await transacao.select({ total: sql<number>`count(*)::int` }).from(participantesConversa).where(eq(participantesConversa.identidadeId, identidadeA));
        if ((linha?.total ?? 0) >= limiteDeConversas) return "limite" as const;
      }
    }
    return obterOuCriarConversaDiretaNaTransacao(transacao, identidadeA, identidadeB);
  });

  return resultado === "limite" ? { limiteAtingido: true } : resultado;
}

/**
 * O mesmo, DENTRO de uma transação de quem chama (ex.: a confirmação de um agendamento, que grava
 * agendamento, conversa e card juntos). A perdedora de uma corrida espera a vencedora (ON CONFLICT) e,
 * na instrução seguinte, já lê a conversa confirmada: nunca duas conversas para o mesmo par.
 */
export async function obterOuCriarConversaDiretaNaTransacao(transacao: Transacao, identidadeA: string, identidadeB: string): Promise<{ conversaId: string; criada: boolean }> {
  const chaveDireta = chaveConversaDireta(identidadeA, identidadeB);
  const [nova] = await transacao
    .insert(conversas)
    .values({ tipo: "direta", chaveDireta })
    .onConflictDoNothing({ target: conversas.chaveDireta })
    .returning({ id: conversas.id });

  if (nova) {
    await transacao.insert(participantesConversa).values([
      { conversaId: nova.id, identidadeId: identidadeA },
      { conversaId: nova.id, identidadeId: identidadeB },
    ]);
    return { conversaId: nova.id, criada: true };
  }

  const [existente] = await transacao.select({ id: conversas.id }).from(conversas).where(eq(conversas.chaveDireta, chaveDireta)).limit(1);
  if (!existente) {
    throw new Error("Conversa direta não encontrada após conflito de criação.");
  }
  return { conversaId: existente.id, criada: false };
}

export async function listarParticipantesDaConversa(banco: Banco, conversaId: string): Promise<ParticipanteRegistro[]> {
  return banco
    .select({
      identidadeId: participantesConversa.identidadeId,
      tipo: identidades.tipo,
      nomeExibicao: identidades.nomeExibicao,
      nomeUsuario: identidades.nomeUsuario,
    })
    .from(participantesConversa)
    .innerJoin(identidades, eq(identidades.id, participantesConversa.identidadeId))
    .where(eq(participantesConversa.conversaId, conversaId))
    .orderBy(asc(identidades.nomeUsuario));
}

export interface ItemListaConversasRegistro {
  conversaId: string;
  tipo: "direta";
  outraIdentidade: ParticipanteRegistro;
  // null = a identidade limpou a conversa e nada novo chegou (continua na lista, sem prévia).
  ultimaMensagem: MensagemRegistro | null;
  atividadeId: string;
  naoLidas: number;
  comunicacaoBloqueada: boolean;
}

/**
 * Conversas da identidade com a mensagem mais recente de cada uma, da atividade mais recente
 * para a mais antiga. Ordem e cursor = id da última mensagem (UUIDv7): único entre conversas,
 * portanto a ordem é total e determinística mesmo com horários iguais.
 *
 * Uma única consulta, sem N+1 e sem ler históricos:
 * 1. `pagina`: para cada participação da identidade (índice por identidade_id), a última mensagem
 *    vem de uma busca LATERAL `LIMIT 1` no índice (conversa_id, id), somente leitura de índice;
 *    ordena só esses ids e corta a página;
 * 2. só as linhas da página buscam conteúdo da mensagem, conversa e a outra identidade.
 * Custo da etapa 1 cresce com o número de conversas DA identidade (não com o de mensagens).
 * Conversas sem mensagens não têm atividade e não aparecem.
 *
 * LIMPAR/APAGAR (por identidade): conversa LIMPA sem mensagem nova continua na lista, sem prévia, com a
 * atividade = até onde limpou; conversa APAGADA só volta quando passa a ter mensagem visível (nova).
 */
export async function listarConversasDaIdentidade(
  banco: Banco,
  identidadeId: string,
  { antesDe, limite }: { antesDe?: string | undefined; limite: number },
): Promise<{ conversas: ItemListaConversasRegistro[]; haMais: boolean }> {
  const participacao = alias(participantesConversa, "participacao");
  const outroParticipante = alias(participantesConversa, "outro_participante");

  const ultimaMensagem = banco
    .select({ ultimaMensagemId: sql<string>`${mensagens.id}`.as("ultima_mensagem_id") })
    .from(mensagens)
    // Última mensagem que ESTA identidade vê: as excluídas "para mim" são puladas.
    .where(and(eq(mensagens.conversaId, participacao.conversaId), visivelPara(identidadeId)))
    .orderBy(desc(mensagens.id))
    .limit(1)
    .as("ultima_mensagem");

  const atividade = sql<string>`coalesce(${ultimaMensagem.ultimaMensagemId}, ${participacao.limpaAteMensagemId})`;
  const pagina = banco
    .select({
      conversaId: participacao.conversaId,
      lidaAteMensagemId: participacao.lidaAteMensagemId,
      ultimaMensagemId: ultimaMensagem.ultimaMensagemId,
      atividadeId: atividade.as("atividade_id"),
    })
    .from(participacao)
    .leftJoinLateral(ultimaMensagem, sql`true`)
    .where(
      and(
        eq(participacao.identidadeId, identidadeId),
        // Com mensagem visível; ou LIMPA (e não apagada), que continua na lista mesmo vazia.
        sql`(${ultimaMensagem.ultimaMensagemId} is not null or (${participacao.limpaAteMensagemId} is not null and not ${participacao.apagada}))`,
        antesDe ? sql`${atividade} < ${antesDe}` : undefined,
      ),
    )
    .orderBy(desc(atividade))
    .limit(limite + 1)
    .as("pagina");

  const linhas = await banco
    .select({
      conversaId: pagina.conversaId,
      tipo: conversas.tipo,
      outraIdentidade: {
        identidadeId: identidades.id,
        tipo: identidades.tipo,
        nomeExibicao: identidades.nomeExibicao,
        nomeUsuario: identidades.nomeUsuario,
      },
      // Estado e referência de resposta calculados só para as linhas da página.
      ultimaMensagem: colunasMensagemCompleta,
      ultimaMensagemId: pagina.ultimaMensagemId,
      atividadeId: pagina.atividadeId,
      // Contagem limitada, calculada só para as linhas da página.
      naoLidas: naoLidasSql(sql`${pagina.conversaId}`, sql`${pagina.lidaAteMensagemId}`, identidadeId),
      // Bloqueio de comunicação com a outra pessoa (só as linhas da página; bloqueio é pessoa ↔ pessoa).
      comunicacaoBloqueada: sql<boolean>`exists (
        select 1 from ${bloqueiosIdentidade} b
        where (b.bloqueador_identidade_id = ${identidadeId} and b.bloqueado_identidade_id = ${identidades.id})
           or (b.bloqueado_identidade_id = ${identidadeId} and b.bloqueador_identidade_id = ${identidades.id})
      )`,
    })
    .from(pagina)
    .innerJoin(conversas, eq(conversas.id, pagina.conversaId))
    .leftJoin(mensagens, eq(mensagens.id, pagina.ultimaMensagemId))
    .innerJoin(
      outroParticipante,
      and(eq(outroParticipante.conversaId, pagina.conversaId), ne(outroParticipante.identidadeId, identidadeId)),
    )
    .innerJoin(identidades, eq(identidades.id, outroParticipante.identidadeId))
    .orderBy(desc(pagina.atividadeId));

  const itens = linhas.map(({ ultimaMensagemId, ultimaMensagem, ...resto }) => ({
    ...resto,
    // Sem mensagem visível (conversa limpa), a junção não trouxe nada: nada de prévia.
    ultimaMensagem: ultimaMensagemId ? (ultimaMensagem as MensagemRegistro) : null,
  }));
  return { conversas: itens.slice(0, limite), haMais: itens.length > limite };
}

export async function listarIdsParticipantesDaConversa(banco: Banco, conversaId: string): Promise<string[]> {
  const linhas = await banco
    .select({ identidadeId: participantesConversa.identidadeId })
    .from(participantesConversa)
    .where(eq(participantesConversa.conversaId, conversaId));

  return linhas.map((linha) => linha.identidadeId);
}

export async function listarIdsParticipantesPorConversa(banco: Banco, conversaIds: string[]): Promise<Map<string, string[]>> {
  const linhas = await banco
    .select({ conversaId: participantesConversa.conversaId, identidadeId: participantesConversa.identidadeId })
    .from(participantesConversa)
    .where(inArray(participantesConversa.conversaId, conversaIds));

  const porConversa = new Map<string, string[]>();
  for (const { conversaId, identidadeId } of linhas) {
    porConversa.set(conversaId, [...(porConversa.get(conversaId) ?? []), identidadeId]);
  }
  return porConversa;
}

/**
 * Conversas da identidade com não lidas (> 0), pela mesma derivação da lista (`naoLidasSql`): uma
 * busca limitada por intervalo no índice (conversa_id, id) para cada participação dela.
 */
export async function listarNaoLidasPorConversa(banco: Banco, identidadeId: string): Promise<Array<{ conversaId: string; naoLidas: number }>> {
  const contagem = naoLidasSql(sql`${participantesConversa.conversaId}`, sql`${participantesConversa.lidaAteMensagemId}`, identidadeId);
  return banco
    .select({ conversaId: participantesConversa.conversaId, naoLidas: contagem })
    .from(participantesConversa)
    .where(and(eq(participantesConversa.identidadeId, identidadeId), sql`${contagem} > 0`));
}

// Não lidas atuais de uma conversa para uma identidade (null se ela não participa).
export async function contarNaoLidas(banco: Banco, conversaId: string, identidadeId: string): Promise<number | null> {
  const [linha] = await banco
    .select({
      naoLidas: naoLidasSql(sql`${participantesConversa.conversaId}`, sql`${participantesConversa.lidaAteMensagemId}`, identidadeId),
    })
    .from(participantesConversa)
    .where(and(eq(participantesConversa.conversaId, conversaId), eq(participantesConversa.identidadeId, identidadeId)))
    .limit(1);
  return linha?.naoLidas ?? null;
}

/**
 * LIMPAR (e, com `apagar`, também tirar da lista) SÓ para esta identidade: o marcador vai até a última
 * mensagem atual da conversa e nunca volta para trás. Nada é apagado nem copiado; o outro participante
 * não é tocado. Devolve false se a identidade não participa da conversa.
 */
export async function limparConversaPara(banco: Banco, conversaId: string, identidadeId: string, apagar: boolean): Promise<boolean> {
  // Não existe max(uuid): a última é a de maior id pela ordem do índice (conversa_id, id).
  const ultima = sql`(select ${mensagens.id} from ${mensagens} where ${mensagens.conversaId} = ${conversaId} order by ${mensagens.id} desc limit 1)`;
  const atualizadas = await banco
    .update(participantesConversa)
    .set({
      limpaAteMensagemId: sql`greatest(${participantesConversa.limpaAteMensagemId}, ${ultima})`,
      apagada: apagar,
    })
    .where(and(eq(participantesConversa.conversaId, conversaId), eq(participantesConversa.identidadeId, identidadeId)))
    .returning({ conversaId: participantesConversa.conversaId });
  return atualizadas.length > 0;
}

// A própria identidade reabriu a conversa (ex.: procurou a pessoa de novo): volta para a lista dela.
export async function reabrirConversaPara(banco: Banco, conversaId: string, identidadeId: string): Promise<void> {
  await banco
    .update(participantesConversa)
    .set({ apagada: false })
    .where(and(eq(participantesConversa.conversaId, conversaId), eq(participantesConversa.identidadeId, identidadeId), eq(participantesConversa.apagada, true)));
}
