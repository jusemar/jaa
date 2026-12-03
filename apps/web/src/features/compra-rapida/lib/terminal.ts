/*
 * CONTROLE DO TERMINAL (tablet de autoatendimento) — regras puras, testáveis sem navegador.
 *
 * O consumidor não deve tropeçar em controles do aparelho: o acesso é um ícone discreto que só abre
 * se MANTIDO pressionado (toque ou tecla), e há um atalho de teclado para quem opera com teclado.
 * Nada disso tranca o aparelho: sair da tela cheia é sempre possível pelo próprio navegador/sistema
 * (Esc, gestos). Trancar de verdade é o modo quiosque do navegador ou do sistema.
 */

/** Quanto tempo segurar o ícone para abrir o controle (toque acidental não abre). */
export const SEGURAR_PARA_ABRIR_MS = 1500;

/** Atalho documentado: Ctrl + Alt + F alterna a tela cheia (quando o navegador permite). */
export const ATALHO_TELA_CHEIA = { rotulo: "Ctrl + Alt + F", tecla: "f" } as const;

export function ehAtalhoTelaCheia(evento: { key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; repeat?: boolean }): boolean {
  return evento.ctrlKey && evento.altKey && !evento.shiftKey && !evento.metaKey && !evento.repeat && evento.key.toLowerCase() === ATALHO_TELA_CHEIA.tecla;
}

/** Fração já segurada (0 a 1) — o anel de progresso do ícone. */
export function progressoDoToque(decorridoMs: number): number {
  if (!(decorridoMs > 0)) return 0;
  return Math.min(1, decorridoMs / SEGURAR_PARA_ABRIR_MS);
}
