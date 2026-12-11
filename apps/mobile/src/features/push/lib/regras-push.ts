import { CANAIS_PUSH, canalPush, dadosPushSchema, type CategoriaPush, type DadosPush, type PreferenciasPush } from "@jaa/contratos";

/*
 * Regras PURAS do push no app (sem React Native): o que mostrar com o app aberto, o que um toque pode
 * abrir, quando oferecer a permissão e o que dizer sobre o som. Quem recebe o quê (e em qual canal) é
 * decisão do servidor; aqui não há nenhuma.
 */

/**
 * App em PRIMEIRO PLANO. A conexão realtime age como UMA identidade (a ativa): só para ela o realtime já
 * avisou (lista, não lidas, sino, som do Jaaa) — o push dela não vira banner nem som, para não avisar
 * duas vezes. O push de OUTRA identidade que a conta opera (ex.: outra empresa, ou a pessoal com uma
 * empresa ativa) NÃO passou pelo realtime deste aparelho: é o único aviso, então aparece com o som do
 * canal. Sem conexão realtime no momento, também nada foi avisado: o push aparece.
 */
export function apresentacaoEmPrimeiroPlano(bruto: unknown, ativaId: string | null, realtimeConectado: boolean) {
  const dados = dadosPushSchema.safeParse(bruto);
  const jaAvisadoPeloRealtime = realtimeConectado && dados.success && ativaId !== null && dados.data.identidadeId === ativaId;
  const mostrar = dados.success && !jaAvisadoPeloRealtime;
  return { shouldShowBanner: mostrar, shouldShowList: mostrar, shouldPlaySound: mostrar, shouldSetBadge: false } as const;
}

export type DestinoDoToque = { tipo: "ignorar" } | { tipo: "abrir"; dados: DadosPush; trocarIdentidade: boolean };

/**
 * O que um toque abre. O payload é só um ENDEREÇO: precisa ter o formato conhecido (versão 1) e a
 * identidade destinatária precisa estar entre as que o SERVIDOR diz que esta conta opera agora — senão,
 * nada acontece (vínculo removido, outra conta no aparelho, payload estranho). A troca em si ainda é
 * confirmada pela API (`selecionar`).
 */
export function destinoDoToque(
  bruto: unknown,
  operaveis: readonly { identidadeId: string }[],
  ativaId: string | null,
): DestinoDoToque {
  const dados = dadosPushSchema.safeParse(bruto);
  if (!dados.success) return { tipo: "ignorar" };
  if (!operaveis.some((identidade) => identidade.identidadeId === dados.data.identidadeId)) return { tipo: "ignorar" };
  return { tipo: "abrir", dados: dados.data, trocarIdentidade: dados.data.identidadeId !== ativaId };
}

export type SituacaoPermissao = { status: "granted" | "denied" | "undetermined"; podePerguntar: boolean };
export type OfertaDeAvisos = "pedir" | "configuracoes" | "nenhuma";

/**
 * O cartão "Ativar avisos no celular": nunca na primeira abertura sem contexto (só nas telas onde faz
 * sentido) e nunca insistente — "Agora não" encerra o assunto ali; quem mudar de ideia ativa pelo Perfil.
 * - já permitido → nada;
 * - o Android ainda pergunta → oferecer;
 * - o Android não pergunta mais (negado de vez) → orientar para as configurações.
 */
export function ofertaDeAvisos(permissao: SituacaoPermissao | null, dispensado: boolean): OfertaDeAvisos {
  if (!permissao || dispensado || permissao.status === "granted") return "nenhuma";
  return permissao.podePerguntar ? "pedir" : "configuracoes";
}

/*
 * SOM. O canal em uso por categoria é o que o SERVIDOR escolhe pela preferência (`canalPush`): com som
 * ou o "sem som". O app nunca recria nem mexe no som de um canal existente — o que a pessoa ajustou no
 * Android vale por cima do Jaaa; aqui só se lê o estado para contar a ela.
 */
export const CHAVE_DE_SOM = { mensagens: "somMensagens", agendamentos: "somAgendamentos" } as const satisfies Record<CategoriaPush, keyof PreferenciasPush>;

const DESCRICAO_CANAL: Record<string, string> = {
  [CANAIS_PUSH.mensagens.id]: "Novas mensagens. Para tirar o som, use o Perfil do Jaaa.",
  [CANAIS_PUSH.mensagensSemSom.id]: "Novas mensagens, quando o som de mensagens está desligado no Jaaa.",
  [CANAIS_PUSH.agendamentos.id]: "Agendamentos e lembretes. Para tirar o som, use o Perfil do Jaaa.",
  [CANAIS_PUSH.agendamentosSemSom.id]: "Agendamentos e lembretes, quando o som de agendamentos está desligado no Jaaa.",
};

/**
 * Os canais que o app garante no Android (a parte que não depende do React Native). Os de som NÃO
 * levam `sound` — exatamente como sempre foram criados (= som padrão do sistema); os "sem som" levam
 * `sound: null`. Repetir a criação não muda canal existente: o Android só atualiza nome e descrição.
 */
export function canaisAndroid(): { id: string; name: string; description: string | null; sound?: null }[] {
  return Object.values(CANAIS_PUSH).map((canal) => ({
    id: canal.id,
    name: canal.nome,
    description: DESCRICAO_CANAL[canal.id] ?? null,
    ...(canal.comSom ? {} : { sound: null }),
  }));
}

export function canalEmUso(categoria: CategoriaPush, preferencias: PreferenciasPush): string {
  return canalPush(categoria, preferencias[CHAVE_DE_SOM[categoria]]);
}

// Estado de um canal como o Android o guarda agora (lido do sistema; null = ainda não existe).
export interface EstadoCanal {
  bloqueado: boolean;
  comSom: boolean;
}
export type AlertaDoSistema = "nenhum" | "bloqueado" | "silenciado";

/**
 * O que o Android está fazendo com o canal em uso, quando isso contradiz o Jaaa:
 * - bloqueado nas configurações → nada aparece (com ou sem som);
 * - o Jaaa quer som, mas o canal está sem som/importância baixa no Android → não toca.
 * Som desligado no Jaaa e canal com som no Android (a pessoa ligou lá): é escolha dela, sem alerta.
 */
export function alertaDoSistema(querSom: boolean, canal: EstadoCanal | null): AlertaDoSistema {
  if (!canal) return "nenhum";
  if (canal.bloqueado) return "bloqueado";
  return querSom && !canal.comSom ? "silenciado" : "nenhum";
}

/** Troca otimista de uma preferência (a tela muda na hora; volta se a API recusar). */
export function comSom(preferencias: PreferenciasPush, categoria: CategoriaPush, valor: boolean): PreferenciasPush {
  return { ...preferencias, [CHAVE_DE_SOM[categoria]]: valor };
}
