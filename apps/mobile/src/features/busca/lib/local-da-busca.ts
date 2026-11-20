import { chaveEscolhaDeLocal, gravarEscolhaDeLocal, lerEscolhaDeLocal, type EscolhaDeLocal } from "@jaa/contratos";
import * as SecureStore from "expo-secure-store";
import type { LocalCadastrado } from "./apresentacao-busca";

/*
 * ÚLTIMA ESCOLHA DE LOCAL da busca, por identidade, neste aparelho (formato e regra em `@jaa/contratos`, os
 * mesmos da Web): conveniência para não perguntar de novo a cada pesquisa, inclusive "Buscar sem local".
 * Nunca vai para o servidor como cadastro. O id só NOMEIA a chave, não autoriza nada. Endereço salvo guarda
 * também o id dele: a busca usa o ponto ATUAL e para de usá-lo se for excluído.
 */
export async function lerEscolhaDoLocal(identidadeId: string): Promise<EscolhaDeLocal> {
  try {
    return lerEscolhaDeLocal(await SecureStore.getItemAsync(chaveEscolhaDeLocal(identidadeId)));
  } catch {
    return null;
  }
}

export async function guardarEscolhaDoLocal(identidadeId: string, local: LocalCadastrado | null): Promise<void> {
  try {
    await SecureStore.setItemAsync(chaveEscolhaDeLocal(identidadeId), gravarEscolhaDeLocal(local));
  } catch {
    // Só uma conveniência: sem armazenamento, a busca continua funcionando e só pergunta de novo.
  }
}
