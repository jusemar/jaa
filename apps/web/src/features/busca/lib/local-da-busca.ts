import { localBuscaSchema } from "@jaa/contratos";
import type { LocalCadastrado } from "./locais-cadastrados";

/*
 * ÚLTIMA ESCOLHA DE LOCAL da busca, por identidade, neste navegador: conveniência para não perguntar de novo
 * a cada pesquisa. Nunca vai para o servidor como cadastro. Sem armazenamento disponível, a busca só pergunta
 * de novo. Quando o local era um ENDEREÇO SALVO, guarda também o id dele: a busca usa as coordenadas ATUAIS
 * desse endereço (ponto corrigido no Perfil) e deixa de usá-lo se ele for excluído. "Buscar sem local" também
 * é uma escolha, e fica guardada como tal (sem ela, recarregar a página trazia a sugestão de volta).
 *
 * A validação usa SÓ o schema de `@jaa/contratos`: a Web não declara `zod` e recebia a versão 3 da raiz;
 * estender um schema dos contratos (Zod 4) com ela lançava erro, a leitura voltava vazia e a escolha se perdia.
 */
const chave = (identidadeId: string) => `jaa.busca.local.${identidadeId}`;

// `null` = nada guardado (vale a sugestão); `{ local: null }` = a pessoa escolheu buscar sem local.
export type EscolhaGuardada = { local: LocalCadastrado | null } | null;

export function lerEscolhaDoLocal(identidadeId: string): EscolhaGuardada {
  try {
    const salvo = window.localStorage.getItem(chave(identidadeId));
    if (!salvo) return null;
    const bruto: unknown = JSON.parse(salvo);
    if (typeof bruto !== "object" || bruto === null) return null;
    const { enderecoId, semLocal, ...local } = bruto as Record<string, unknown>;
    if (semLocal === true) return { local: null };
    const lido = localBuscaSchema.safeParse(local);
    if (!lido.success) return null;
    return { local: { ...lido.data, enderecoId: typeof enderecoId === "string" && enderecoId !== "" ? enderecoId : null } };
  } catch {
    return null;
  }
}

export function guardarEscolhaDoLocal(identidadeId: string, local: LocalCadastrado | null): void {
  try {
    window.localStorage.setItem(chave(identidadeId), JSON.stringify(local ?? { semLocal: true }));
  } catch {
    // Só uma conveniência: sem armazenamento, a busca continua funcionando.
  }
}
