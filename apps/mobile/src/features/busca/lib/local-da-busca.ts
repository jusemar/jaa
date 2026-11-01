import { localBuscaSchema, type LocalBusca } from "@jaa/contratos";
import * as SecureStore from "expo-secure-store";

/*
 * ÚLTIMO LOCAL da busca, por identidade, neste aparelho: conveniência para não perguntar de novo a cada
 * pesquisa. Nunca vai para o servidor como cadastro. O id só NOMEIA a chave, não autoriza nada.
 */
const chave = (identidadeId: string) => `jaa.busca.local.${identidadeId}`;

export async function lerUltimoLocal(identidadeId: string): Promise<LocalBusca | null> {
  try {
    const salvo = await SecureStore.getItemAsync(chave(identidadeId));
    if (!salvo) return null;
    const lido = localBuscaSchema.safeParse(JSON.parse(salvo));
    return lido.success ? lido.data : null;
  } catch {
    return null;
  }
}

export async function guardarUltimoLocal(identidadeId: string, local: LocalBusca | null): Promise<void> {
  try {
    if (local) await SecureStore.setItemAsync(chave(identidadeId), JSON.stringify(local));
    else await SecureStore.deleteItemAsync(chave(identidadeId));
  } catch {
    // Só uma conveniência: sem armazenamento, a busca continua funcionando e só pergunta de novo.
  }
}
