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
