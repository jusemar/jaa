import {
  CAPACIDADES_COM_TELA,
  capacidadesNaCriacao,
  PERGUNTA_HIBRIDA,
  rotuloCapacidade,
  tipoDescricaoSchema,
  type CapacidadeEmpresa,
  type CriarEmpresaEntrada,
  type ModalidadePedido,
  type SegmentoEmpresa,
  type TipoEmpresa,
} from "@jaa/contratos";

/*
 * CRIAR EMPRESA em passos curtos: segmento → tipo (+ descrição no "Outro") → "O que você vai usar"
 * (com a pergunta híbrida) → nome e @usuario (o Link do Jaa). Regras de TELA (o servidor decide de novo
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

export function capacidadesDaEscolha(tipo: TipoEmpresa, hibrido: boolean, modalidades: readonly ModalidadePedido[] = ["entrega"]): CapacidadeEmpresa[] {
  const extras = hibrido ? (perguntaHibrida(tipo)?.capacidades ?? []) : [];
  return capacidadesNaCriacao(tipo.capacidadesPadrao, extras, modalidades);
}

/*
 * "Como o cliente recebe o pedido?" só existe quando a empresa vai receber pedidos. A entrega vem
 * marcada (o de sempre); a retirada é escolha explícita — os tipos não a trazem sozinhos.
 */
export function perguntaModalidades(tipo: TipoEmpresa, hibrido: boolean): boolean {
  return capacidadesDaEscolha(tipo, hibrido).includes("pedidos");
}

export const MODALIDADES_INICIAIS: readonly ModalidadePedido[] = ["entrega"];

/** Marca/desmarca uma modalidade sem deixar nenhuma (pedido precisa de ao menos uma). */
export function alternarModalidade(atuais: readonly ModalidadePedido[], modalidade: ModalidadePedido): ModalidadePedido[] {
  if (!atuais.includes(modalidade)) return [...atuais, modalidade].sort();
  const restantes = atuais.filter((item) => item !== modalidade);
  return restantes.length > 0 ? restantes : [...atuais];
}

/** "O que você vai usar", em linguagem de quem usa; o que ainda não tem tela aparece como "em breve". */
export function itensDoQueVaiUsar(capacidades: readonly CapacidadeEmpresa[], segmento: SegmentoEmpresa | null = null): { capacidade: CapacidadeEmpresa; rotulo: string; emBreve: boolean }[] {
  // Nas palavras do segmento ("Produtos à venda" numa barbearia, "Produtos / cardápio" num restaurante).
  return capacidades.map((capacidade) => ({ capacidade, rotulo: rotuloCapacidade(capacidade, segmento), emBreve: !CAPACIDADES_COM_TELA.includes(capacidade) }));
}

/** Mensagem de erro da descrição do "Outro" (null = válida). */
export function erroDaDescricao(tipo: TipoEmpresa, descricao: string): string | null {
  if (!tipo.exigeDescricao) return null;
  const lida = tipoDescricaoSchema.safeParse(descricao);
  return lida.success ? null : (lida.error.issues[0]?.message ?? "Descreva a atividade.");
}

export function entradaDeCriacao(
  // `slug` só por compatibilidade: a tela nova não o pede (o servidor deriva do @usuario).
  dados: { nome: string; nomeUsuario: string; slug?: string },
  escolha: { tipo: TipoEmpresa; descricao: string; hibrido: boolean; modalidades?: readonly ModalidadePedido[] },
): CriarEmpresaEntrada {
  const extras = escolha.hibrido ? [...(perguntaHibrida(escolha.tipo)?.capacidades ?? [])] : [];
  const modalidades = escolha.modalidades ?? MODALIDADES_INICIAIS;
  // Só a escolha diferente do padrão viaja (entrega sozinha é o que o servidor já faz sem o campo).
  const enviaModalidades = perguntaModalidades(escolha.tipo, escolha.hibrido) && !(modalidades.length === 1 && modalidades[0] === "entrega");
  return {
    ...dados,
    tipoEmpresaId: escolha.tipo.id,
    ...(escolha.tipo.exigeDescricao ? { tipoDescricao: escolha.descricao } : {}),
    ...(extras.length > 0 ? { capacidadesExtras: extras } : {}),
    ...(enviaModalidades ? { modalidades: [...modalidades] } : {}),
  };
}
