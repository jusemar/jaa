import { localBuscaSchema, type LocalBusca } from "@jaa/contratos";

/*
 * ÚLTIMO LOCAL da busca, por identidade, neste navegador: conveniência para não perguntar de novo a cada
 * pesquisa. Nunca vai para o servidor como cadastro. Sem armazenamento disponível, a busca só pergunta de novo.
 */
const chave = (identidadeId: string) => `jaa.busca.local.${identidadeId}`;

export function lerUltimoLocal(identidadeId: string): LocalBusca | null {
  try {
    const salvo = window.localStorage.getItem(chave(identidadeId));
    if (!salvo) return null;
    const lido = localBuscaSchema.safeParse(JSON.parse(salvo));
    return lido.success ? lido.data : null;
  } catch {
    return null;
  }
}

export function guardarUltimoLocal(identidadeId: string, local: LocalBusca | null): void {
  try {
    if (local) window.localStorage.setItem(chave(identidadeId), JSON.stringify(local));
    else window.localStorage.removeItem(chave(identidadeId));
  } catch {
    // Só uma conveniência: sem armazenamento, a busca continua funcionando.
  }
}
