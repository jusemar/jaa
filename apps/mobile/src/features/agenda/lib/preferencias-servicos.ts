/*
 * PREFERÊNCIAS DA TELA DE SERVIÇOS — quais grupos estão recolhidos e se o painel "Horários de atendimento" está
 * recolhido. Só conveniência de TELA, guardada no aparelho/navegador (Web: localStorage; app: SecureStore), por
 * CONTA (a identidade pessoal, uma por conta) e por IDENTIDADE ATUANTE (empresa ou a própria pessoa): uma empresa
 * operada por duas contas não mistura as escolhas, e duas empresas da mesma conta também não. Nunca vai ao
 * servidor. Regras puras; o MESMO arquivo na Web e no app.
 *
 * Guarda-se o que está RECOLHIDO: grupo novo aparece aberto. Na PESQUISA, os grupos com resultado abrem sozinhos
 * e o que se faz ali é passageiro (`EstadoDaPesquisa`): ao limpar, volta a preferência — que a pesquisa nunca grava.
 */

export interface PreferenciasServicos {
  recolhidos: string[];
  horariosRecolhidos: boolean;
}

export const PREFERENCIAS_SERVICOS_PADRAO: PreferenciasServicos = { recolhidos: [], horariosRecolhidos: false };

// Só letras, números, "." "-" "_": formato aceito também pelo SecureStore do app.
export const chavePreferenciasServicos = (identidadePessoalId: string, identidadeAtuanteId: string) => `jaa.servicos-agenda.v1.${identidadePessoalId}.${identidadeAtuanteId}`;

/** Texto guardado → preferências; qualquer coisa estranha (versão antiga, edição manual) vira o padrão. */
export function lerPreferenciasServicos(texto: string | null | undefined): PreferenciasServicos {
  if (!texto) return PREFERENCIAS_SERVICOS_PADRAO;
  try {
    const dados: unknown = JSON.parse(texto);
    if (typeof dados !== "object" || dados === null) return PREFERENCIAS_SERVICOS_PADRAO;
    const recolhidos = "recolhidos" in dados && Array.isArray(dados.recolhidos) ? dados.recolhidos.filter((id): id is string => typeof id === "string").slice(0, 200) : [];
    const horariosRecolhidos = "horariosRecolhidos" in dados && dados.horariosRecolhidos === true;
    return { recolhidos, horariosRecolhidos };
  } catch {
    return PREFERENCIAS_SERVICOS_PADRAO;
  }
}

/** Preferências → texto, sem ids de grupos que não existem mais (grupo removido não fica para sempre na chave). */
export function gravarPreferenciasServicos(preferencias: PreferenciasServicos, gruposExistentes: readonly string[]): string {
  const existentes = new Set(gruposExistentes);
  return JSON.stringify({ recolhidos: [...new Set(preferencias.recolhidos)].filter((id) => existentes.has(id)), horariosRecolhidos: preferencias.horariosRecolhidos });
}

export function alternarGrupo(preferencias: PreferenciasServicos, grupoId: string): PreferenciasServicos {
  const recolhidos = preferencias.recolhidos.includes(grupoId) ? preferencias.recolhidos.filter((id) => id !== grupoId) : [...preferencias.recolhidos, grupoId];
  return { ...preferencias, recolhidos };
}

export function definirTodos(preferencias: PreferenciasServicos, grupos: readonly string[], recolher: boolean): PreferenciasServicos {
  return { ...preferencias, recolhidos: recolher ? [...grupos] : [] };
}

/* ---------- Durante a pesquisa: passageiro, nunca gravado ---------- */

// Na pesquisa, tudo começa aberto; o que a pessoa recolher ali fica só aqui até limpar a pesquisa.
export type EstadoDaPesquisa = string[];

export function grupoAberto(grupoId: string, preferencias: PreferenciasServicos, pesquisando: boolean, recolhidosNaPesquisa: EstadoDaPesquisa): boolean {
  return pesquisando ? !recolhidosNaPesquisa.includes(grupoId) : !preferencias.recolhidos.includes(grupoId);
}

/** Algum grupo (dos visíveis) está recolhido? Decide se "Expandir todos" tem efeito. */
export function algumRecolhido(grupos: readonly string[], aberto: (grupoId: string) => boolean): boolean {
  return grupos.some((id) => !aberto(id));
}
