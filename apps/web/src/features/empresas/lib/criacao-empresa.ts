import {
  CAPACIDADES_COM_TELA,
  capacidadesNaCriacao,
  PERGUNTA_HIBRIDA,
  ROTULO_CAPACIDADE,
  tipoDescricaoSchema,
  type CapacidadeEmpresa,
  type CriarEmpresaEntrada,
  type TipoEmpresa,
} from "@jaa/contratos";

/*
 * CRIAR EMPRESA em passos curtos: segmento → tipo (+ descrição no "Outro") → "O que você vai usar"
 * (com a pergunta híbrida) → nome, @usuario e endereço. Regras de TELA (o servidor decide de novo
 * tudo o que grava). Cópia em apps/mobile/src/features/empresas/lib/criacao-empresa.ts: os apps não
 * importam código um do outro — mudou aqui, muda lá.
 */

export type PassoCriacao = "segmento" | "tipo" | "dados";

/** A pergunta "também oferece serviços / vende produtos?" só existe se acrescentar algo ao tipo. */
export function perguntaHibrida(tipo: TipoEmpresa): { pergunta: string; capacidades: readonly CapacidadeEmpresa[] } | null {
  const hibrida = PERGUNTA_HIBRIDA[tipo.segmento];
  const acrescenta = capacidadesNaCriacao(tipo.capacidadesPadrao, hibrida.capacidades).length > capacidadesNaCriacao(tipo.capacidadesPadrao).length;
  return acrescenta ? hibrida : null;
}

export function capacidadesDaEscolha(tipo: TipoEmpresa, hibrido: boolean): CapacidadeEmpresa[] {
  const extras = hibrido ? (perguntaHibrida(tipo)?.capacidades ?? []) : [];
  return capacidadesNaCriacao(tipo.capacidadesPadrao, extras);
}

/** "O que você vai usar", em linguagem de quem usa; o que ainda não tem tela aparece como "em breve". */
export function itensDoQueVaiUsar(capacidades: readonly CapacidadeEmpresa[]): { capacidade: CapacidadeEmpresa; rotulo: string; emBreve: boolean }[] {
  return capacidades.map((capacidade) => ({ capacidade, rotulo: ROTULO_CAPACIDADE[capacidade], emBreve: !CAPACIDADES_COM_TELA.includes(capacidade) }));
}

/** Mensagem de erro da descrição do "Outro" (null = válida). */
export function erroDaDescricao(tipo: TipoEmpresa, descricao: string): string | null {
  if (!tipo.exigeDescricao) return null;
  const lida = tipoDescricaoSchema.safeParse(descricao);
  return lida.success ? null : (lida.error.issues[0]?.message ?? "Descreva a atividade.");
}

export function entradaDeCriacao(
  dados: { nome: string; nomeUsuario: string; slug: string },
  escolha: { tipo: TipoEmpresa; descricao: string; hibrido: boolean },
): CriarEmpresaEntrada {
  const extras = escolha.hibrido ? [...(perguntaHibrida(escolha.tipo)?.capacidades ?? [])] : [];
  return {
    ...dados,
    tipoEmpresaId: escolha.tipo.id,
    ...(escolha.tipo.exigeDescricao ? { tipoDescricao: escolha.descricao } : {}),
    ...(extras.length > 0 ? { capacidadesExtras: extras } : {}),
  };
}
