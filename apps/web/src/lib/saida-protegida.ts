/*
 * SAÍDA PROTEGIDA: uma tela com alterações não salvas (ex.: Horários e agendamento) se registra aqui, e a
 * navegação do app (trocar de área, trocar de identidade) pergunta antes de sair. Um guarda por vez — o da
 * tela aberta. Recarregar/fechar a aba é coberto pelo `beforeunload` da própria tela.
 */
type Guarda = (continuar: () => void) => void;

let guarda: Guarda | null = null;

/** Registra o guarda; devolve como tirá-lo (só tira se ainda for o mesmo). */
export function protegerSaida(novo: Guarda): () => void {
  guarda = novo;
  return () => {
    if (guarda === novo) guarda = null;
  };
}

/** Sai na hora se nada pede proteção; senão, o guarda decide (e chama `continuar` se a pessoa confirmar). */
export function sairComProtecao(continuar: () => void): void {
  if (guarda) guarda(continuar);
  else continuar();
}
