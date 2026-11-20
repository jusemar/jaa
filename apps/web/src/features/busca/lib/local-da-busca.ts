import { chaveEscolhaDeLocal, gravarEscolhaDeLocal, lerEscolhaDeLocal, type EscolhaDeLocal } from "@jaa/contratos";
import type { LocalCadastrado } from "./locais-cadastrados";

/*
 * ÚLTIMA ESCOLHA DE LOCAL da busca, por identidade, neste navegador (formato e regra em `@jaa/contratos`,
 * os mesmos do app): conveniência para não perguntar de novo a cada pesquisa, inclusive "Buscar sem local".
 * Nunca vai para o servidor como cadastro. Sem armazenamento disponível, a busca só pergunta de novo.
 * A leitura valida só com os contratos: a Web não declara `zod` e a 3.x da raiz não estende schema do Zod 4.
 */
export type EscolhaGuardada = EscolhaDeLocal;

export function lerEscolhaDoLocal(identidadeId: string): EscolhaGuardada {
  try {
    return lerEscolhaDeLocal(window.localStorage.getItem(chaveEscolhaDeLocal(identidadeId)));
  } catch {
    return null;
  }
}

export function guardarEscolhaDoLocal(identidadeId: string, local: LocalCadastrado | null): void {
  try {
    window.localStorage.setItem(chaveEscolhaDeLocal(identidadeId), gravarEscolhaDeLocal(local));
  } catch {
    // Só uma conveniência: sem armazenamento, a busca continua funcionando.
  }
}
