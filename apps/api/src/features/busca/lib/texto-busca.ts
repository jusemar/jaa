import type { Banco } from "@jaa/banco";
import { sql, type SQL } from "drizzle-orm";

/*
 * TEXTO da busca unificada: a mesma qualidade da busca profissional para pessoas, empresas, produtos e
 * serviços. Sem acento e sem caixa (`jaa_normalizar`), em níveis de relevância iguais para todos:
 *
 *   0 = igual, 1 = começa com, 2 = começo de palavra, 3 = contém, 4 = parecido (trigramas: erro de digitação).
 *
 * O texto já normalizado entra como PARÂMETRO constante (não numa CTE): é o que deixa o planejador usar
 * os índices GIN nas colunas. Termo de 2 letras não forma trigramas de "contém", então vai só por começo
 * (começo de palavra); o resto cai em índice só a partir de 3.
 */

// "Parecido": mais tolerante que o padrão do pg_trgm só na palavra (0,6), que perderia "pizeria" → "Pizzaria João".
const LIMIAR_SIMILARIDADE = 0.3;
const LIMIAR_SIMILARIDADE_PALAVRA = 0.4;
/*
 * "Parecido" ESTRITO (nome e categoria de produto). Com 0,4, um termo de 4 letras casa só pelos dois trigramas
 * do COMEÇO ("  p", " pi"): "pizz" achava "Picolé de morango" (0,40) e "piz" também (0,50). Exigir 0,5 a partir
 * de 4 letras obriga a partilhar ao menos um trigrama de dentro da palavra: "piza" e "pizaa" (erros de
 * digitação) continuam achando "Pizza", e "piz" segue achando por começo, que não depende de semelhança.
 */
const LIMIAR_SIMILARIDADE_PALAVRA_ESTRITO = 0.5;
const TAMANHO_MINIMO_PARECIDO_ESTRITO = 4;
// Teto por consulta: palavra comum demais não pode prender uma conexão. O bloco falha sozinho, os outros seguem.
const TEMPO_MAXIMO_CONSULTA_MS = 4000;

export interface TextoBusca {
  normalizado: string;
  // Só letras e números: "jose maria" encontra @josemaria, "pet-shop" encontra "petshop".
  compacto: string;
  // Com %, _ e \ escapados para LIKE: "100%" é literal.
  literal: string;
  curto: boolean;
}

const escaparLike = (texto: string) => texto.replace(/[\\%_]/g, (caractere) => `\\${caractere}`);

/** Normaliza UMA vez, no banco (a mesma função dos índices), para todos os provedores da consulta. */
export async function interpretarTexto(banco: Banco, termo: string): Promise<TextoBusca> {
  const resultado = await banco.execute<{ n: string }>(sql`select jaa_normalizar(${termo}) as n`);
  const normalizado = resultado.rows[0]?.n ?? "";
  return { normalizado, compacto: normalizado.replace(/[^a-z0-9]/g, ""), literal: escaparLike(normalizado), curto: normalizado.length < 3 };
}

/**
 * A coluna (já normalizada) corresponde ao texto? `parecido: false` para texto longo, como descrição de
 * produto, em que a semelhança só traria ruído; `"estrito"` para nomes curtos em que dividir só as primeiras
 * letras não é parecença (ver LIMIAR_SIMILARIDADE_PALAVRA_ESTRITO).
 */
export function casaTexto(coluna: SQL, texto: TextoBusca, { parecido = true }: { parecido?: boolean | "estrito" } = {}): SQL {
  if (texto.curto) return sql`(${coluna} like ${`${texto.literal}%`} or ${coluna} like ${`% ${texto.literal}%`})`;
  const contem = sql`${coluna} like ${`%${texto.literal}%`}`;
  if (!parecido) return sql`(${contem})`;
  if (parecido === "estrito") {
    if (texto.normalizado.length < TAMANHO_MINIMO_PARECIDO_ESTRITO) return sql`(${contem})`;
    // O `<%` continua para o GIN filtrar; o limiar mais alto é conferido em seguida.
    return sql`(${contem} or ${coluna} % ${texto.normalizado} or (${texto.normalizado} <% ${coluna} and word_similarity(${texto.normalizado}, ${coluna}) >= ${LIMIAR_SIMILARIDADE_PALAVRA_ESTRITO}))`;
  }
  return sql`(${contem} or ${coluna} % ${texto.normalizado} or ${texto.normalizado} <% ${coluna})`;
}

export function nivelTexto(coluna: SQL, texto: TextoBusca): SQL {
  return sql`case
    when ${coluna} = ${texto.normalizado} then 0
    when ${coluna} like ${`${texto.literal}%`} then 1
    when ${coluna} like ${`% ${texto.literal}%`} then 2
    when ${coluna} like ${`%${texto.literal}%`} then 3
    else 4 end`;
}

/**
 * Os limiares só valem dentro de uma transação (`set_config(..., true)`): o motor profissional e qualquer
 * outra consulta da conexão continuam com os padrões de sempre.
 */
export function comLimiaresDeTexto<T>(banco: Banco, consulta: (transacao: Banco) => Promise<T>): Promise<T> {
  return banco.transaction(async (transacao) => {
    await transacao.execute(sql`select set_config('pg_trgm.similarity_threshold', ${String(LIMIAR_SIMILARIDADE)}, true), set_config('pg_trgm.word_similarity_threshold', ${String(LIMIAR_SIMILARIDADE_PALAVRA)}, true), set_config('statement_timeout', ${String(TEMPO_MAXIMO_CONSULTA_MS)}, true)`);
    return consulta(transacao as unknown as Banco);
  });
}
