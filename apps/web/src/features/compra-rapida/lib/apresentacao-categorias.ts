/*
 * COMO cada seção da Compra Rápida é mostrada. Só APRESENTAÇÃO, deduzida dos dados — nunca do nome
 * da empresa:
 *  - "do-dia": categoria em que todos os produtos têm dias específicos (o servidor diz `doDia`) —
 *    cartões grandes, com a foto em destaque, e o título "<Categoria> do dia — <dia>";
 *  - "compacta": bebidas — cartões pequenos, várias por linha, para pegar uma junto com o pedido;
 *  - "grade": o resto, os cartões de sempre.
 * O ícone também vem do nome da categoria (palavras comuns do ramo); sem correspondência, um genérico.
 */

export type IconeDaCategoria = "prato" | "bebida" | "pizza" | "acai" | "sorvete" | "milkshake" | "lanche" | "doce" | "padrao";
export type ApresentacaoDaSecao = "do-dia" | "compacta" | "grade";

const normalizar = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// Ordem importa: "milk-shake" antes de bebida; "pizza doce" é pizza.
const ICONES: ReadonlyArray<[RegExp, IconeDaCategoria]> = [
  [/milk.?shake|shake|vitamina/, "milkshake"],
  [/pizza|esfiha|esfirra/, "pizza"],
  [/acai/, "acai"],
  [/sorvete|gelato|picole/, "sorvete"],
  [/bebida|refrigerante|suco|agua|drink|cerveja|cafe|cha\b/, "bebida"],
  [/lanche|hamburguer|burger|sanduiche|salgad|pastel/, "lanche"],
  [/doce|sobremesa|bolo|torta|brigadeiro/, "doce"],
  [/prato|refeic|almoco|jantar|marmit|executiv|comida|porc/, "prato"],
];

export function iconeDaCategoria(nome: string): IconeDaCategoria {
  const texto = normalizar(nome);
  return ICONES.find(([padrao]) => padrao.test(texto))?.[1] ?? "padrao";
}

export function apresentacaoDaSecao({ nome, doDia }: { nome: string; doDia: boolean }): ApresentacaoDaSecao {
  if (doDia) return "do-dia";
  return iconeDaCategoria(nome) === "bebida" ? "compacta" : "grade";
}

// "Água mineral 500 ml": número e unidade nunca se separam na quebra de linha (espaço inseparável).
export function nomeSemQuebrarMedida(nome: string): string {
  return nome.replace(/(\d)\s+(ml|l|g|kg|cm|un|unid\.?)(?=$|[\s,.)])/giu, "$1\u00a0$2");
}

/*
 * CATEGORIAS LONGAS: cada seção começa com poucos produtos (4 no celular, 6 a partir do tablet: duas
 * ou três fileiras inteiras em qualquer grade) e um "Ver todos" — a próxima categoria nunca fica lá
 * embaixo. Só recolhe quando sobra MAIS DE UM escondido (esconder um só não economiza nada).
 *  - "nenhum": cabe tudo;
 *  - "so-celular": recolhe no celular, mostra tudo do tablet em diante;
 *  - "sempre": recolhe em qualquer largura.
 */
export const PRODUTOS_INICIAIS_CELULAR = 4;
export const PRODUTOS_INICIAIS_LARGO = 6;
export type RecolhimentoDaSecao = "nenhum" | "so-celular" | "sempre";

export function recolhimentoDaSecao(total: number): RecolhimentoDaSecao {
  if (total > PRODUTOS_INICIAIS_LARGO + 1) return "sempre";
  if (total > PRODUTOS_INICIAIS_CELULAR + 1) return "so-celular";
  return "nenhum";
}

// Produto já escolhido entre os escondidos (seleção guardada, volta da conversa): a seção abre sozinha.
export function escolhidoForaDoInicio(produtoIds: readonly string[], quantidades: Readonly<Record<string, number>>): boolean {
  return produtoIds.slice(PRODUTOS_INICIAIS_CELULAR).some((id) => (quantidades[id] ?? 0) > 0);
}
