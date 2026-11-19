import { localBuscaSchema } from "@jaa/contratos";
import * as SecureStore from "expo-secure-store";
import * as z from "zod";
import type { LocalCadastrado } from "./apresentacao-busca";

/*
 * ÚLTIMO LOCAL da busca, por identidade, neste aparelho: conveniência para não perguntar de novo a cada
 * pesquisa. Nunca vai para o servidor como cadastro. O id só NOMEIA a chave, não autoriza nada.
 * Endereço salvo guarda também o id dele: a busca usa o ponto ATUAL e para de usá-lo se for excluído.
 */
const chave = (identidadeId: string) => `jaa.busca.local.${identidadeId}`;

const salvoSchema = localBuscaSchema.extend({ enderecoId: z.string().min(1).nullable().optional() }).strict();

export async function lerUltimoLocal(identidadeId: string): Promise<LocalCadastrado | null> {
  try {
    const salvo = await SecureStore.getItemAsync(chave(identidadeId));
    if (!salvo) return null;
    const lido = salvoSchema.safeParse(JSON.parse(salvo));
    if (!lido.success) return null;
    const { descricao, latitude, longitude, enderecoId } = lido.data;
    return { descricao, latitude, longitude, enderecoId: typeof enderecoId === "string" ? enderecoId : null };
  } catch {
    return null;
  }
}

export async function guardarUltimoLocal(identidadeId: string, local: LocalCadastrado | null): Promise<void> {
  try {
    if (local) await SecureStore.setItemAsync(chave(identidadeId), JSON.stringify(local));
    else await SecureStore.deleteItemAsync(chave(identidadeId));
  } catch {
    // Só uma conveniência: sem armazenamento, a busca continua funcionando e só pergunta de novo.
  }
}
