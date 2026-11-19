import { localBuscaSchema } from "@jaa/contratos";
import * as z from "zod";
import type { LocalCadastrado } from "./locais-cadastrados";

/*
 * ÚLTIMO LOCAL da busca, por identidade, neste navegador: conveniência para não perguntar de novo a cada
 * pesquisa. Nunca vai para o servidor como cadastro. Sem armazenamento disponível, a busca só pergunta de novo.
 * Quando o local era um ENDEREÇO SALVO, guarda também o id dele: a busca usa as coordenadas ATUAIS desse
 * endereço (ponto corrigido no Perfil) e deixa de usá-lo se ele for excluído.
 */
const chave = (identidadeId: string) => `jaa.busca.local.${identidadeId}`;

const salvoSchema = localBuscaSchema.extend({ enderecoId: z.string().min(1).nullable().optional() }).strict();

export function lerUltimoLocal(identidadeId: string): LocalCadastrado | null {
  try {
    const salvo = window.localStorage.getItem(chave(identidadeId));
    if (!salvo) return null;
    const lido = salvoSchema.safeParse(JSON.parse(salvo));
    if (!lido.success) return null;
    const { descricao, latitude, longitude, enderecoId } = lido.data;
    return { descricao, latitude, longitude, enderecoId: typeof enderecoId === "string" ? enderecoId : null };
  } catch {
    return null;
  }
}

export function guardarUltimoLocal(identidadeId: string, local: LocalCadastrado | null): void {
  try {
    if (local) window.localStorage.setItem(chave(identidadeId), JSON.stringify(local));
    else window.localStorage.removeItem(chave(identidadeId));
  } catch {
    // Só uma conveniência: sem armazenamento, a busca continua funcionando.
  }
}
