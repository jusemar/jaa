import { TAMANHO_MINIMO_PESQUISA_ATIVIDADE, type AtividadeSugerida, type ServicoCatalogo } from "@jaa/contratos";

/*
 * Escolher a ATIVIDADE pesquisando (o catálogo do Jaaa é grande demais para uma lista). Quem decide o que
 * corresponde, a ordem e o limite de 5 é o SERVIDOR; aqui ficam só as regras de apresentação.
 */

// Texto aprovado do caminho para quem não achou a sua atividade (abre o Suporte com rascunho, sem enviar).
export const TEXTO_ATIVIDADE_NAO_ENCONTRADA = "Não encontrou? Fale com o Suporte";
// Espera depois da última tecla antes de perguntar ao servidor.
export const ESPERA_PESQUISA_ATIVIDADE_MS = 250;

export type SituacaoPesquisaAtividade = "ocioso" | "buscando" | "pronto" | "erro";

export const devePesquisarAtividade = (texto: string) => texto.trim().length >= TAMANHO_MINIMO_PESQUISA_ATIVIDADE;

/** O que dizer abaixo do campo agora (null = nada: as sugestões falam por si). */
export function mensagemPesquisaAtividade(texto: string, situacao: SituacaoPesquisaAtividade, quantidade: number): string | null {
  if (!devePesquisarAtividade(texto)) return "Digite o nome da sua atividade. Ex.: manicure, eletricista, personal trainer.";
  if (situacao === "buscando" && quantidade === 0) return "Buscando…";
  if (situacao === "erro") return "Não foi possível buscar agora. Tente de novo.";
  if (situacao === "pronto" && quantidade === 0) return `Nenhuma atividade encontrada para “${texto.trim().replace(/\s+/g, " ")}”.`;
  return null;
}

const comparavel = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Linha de apoio da sugestão: a categoria e, quando foi por outro termo ("unha"), qual. */
export function detalheDaSugestao(sugestao: AtividadeSugerida): string {
  return comparavel(sugestao.termoEncontrado) === comparavel(sugestao.nome) ? sugestao.categoriaNome : `${sugestao.categoriaNome} · “${sugestao.termoEncontrado}”`;
}

/** Só o que existe no catálogo carregado na tela (é dele que vêm especialidades e itens obrigatórios). */
export function sugestoesEscolhiveis(sugestoes: readonly AtividadeSugerida[], catalogo: ReadonlyMap<string, ServicoCatalogo>) {
  return sugestoes.flatMap((sugestao) => {
    const servico = catalogo.get(sugestao.id);
    return servico ? [{ sugestao, servico }] : [];
  });
}
