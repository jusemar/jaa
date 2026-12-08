import { useSyncExternalStore } from "react";

/*
 * Conversa com a COMPRA RÁPIDA integrada (Modelo 1): no celular, a barra inferior do Jaaa continua à vista
 * (nas demais conversas ela sai, para a conversa ocupar a tela). A conversa se registra enquanto está aberta;
 * o app (`AppJaa`) só lê. Nada de segunda barra: é a mesma `NavegacaoApp`.
 */
let ativa = false;
const ouvintes = new Set<() => void>();

export function definirNavegacaoNaConversa(valor: boolean): void {
  if (ativa === valor) return;
  ativa = valor;
  for (const ouvinte of ouvintes) ouvinte();
}

export function useNavegacaoNaConversa(): boolean {
  return useSyncExternalStore(
    (ouvinte) => {
      ouvintes.add(ouvinte);
      return () => ouvintes.delete(ouvinte);
    },
    () => ativa,
    () => false,
  );
}
