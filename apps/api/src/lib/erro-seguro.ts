/*
 * DESCRIÇÃO DE ERRO QUE PODE IR PARA O LOG (e nunca para o cliente).
 *
 * O Drizzle embrulha toda falha de consulta num erro cuja MENSAGEM é o SQL inteiro seguido dos
 * PARÂMETROS ("Failed query: … params: …"). Parâmetro pode ser telefone, nome, token de sessão (o
 * handshake do realtime consulta a sessão pelo token) — nada disso pode ir a log (CLAUDE.md, seção 6).
 * Com o banco fora do ar (Neon suspenso sem cota, por exemplo), TODA consulta falha assim.
 *
 * Aqui sobra só o erro do driver (a causa): tipo, mensagem do PostgreSQL/rede e código.
 */

const TAMANHO_MAXIMO = 300;

function codigoDe(erro: Error): string {
  const codigo = (erro as { code?: unknown }).code;
  return typeof codigo === "string" && codigo.length <= 16 ? ` [${codigo}]` : "";
}

export function descreverErroSeguro(erro: unknown): string {
  if (!(erro instanceof Error)) return "desconhecido";
  const ehFalhaDeConsulta = erro.message.startsWith("Failed query:");
  const base = ehFalhaDeConsulta ? erro.cause : erro;
  if (!(base instanceof Error)) return "falha de consulta ao banco";
  const texto = `${base.name}: ${base.message}`.replace(/\s+/g, " ").slice(0, TAMANHO_MAXIMO);
  return `${ehFalhaDeConsulta ? "consulta ao banco: " : ""}${texto}${codigoDe(base)}`;
}

/*
 * BANCO INALCANÇÁVEL × CONSULTA COM ERRO.
 *
 * Falha de CONEXÃO (rede, banco desligado, Neon sem cota, conexão derrubada pela suspensão) não executa
 * nada no banco — tentar de novo não gasta tempo de computação e é o único jeito de perceber que ele
 * voltou. Já uma consulta que FALHA com o banco respondendo (bug, dado inesperado) se repete igual em
 * toda tentativa: aí insistir só mantém o banco acordado. As rotinas usam esta distinção.
 */
const CODIGOS_DE_REDE = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "EPIPE"]);
// SQLSTATE: classe 08 (conexão), desligamento do servidor (57P01–57P03) e conexões esgotadas (53300).
const SQLSTATE_SEM_BANCO = new Set(["57P01", "57P02", "57P03", "53300"]);
const MENSAGENS_SEM_BANCO = /Connection terminated|Connection ended unexpectedly|timeout exceeded when trying to connect|compute time quota|data transfer quota/i;

export function ehBancoInalcancavel(erro: unknown): boolean {
  let atual = erro;
  // Segue a cadeia de causas (Drizzle → driver → rede), com limite para não girar em ciclo.
  for (let nivel = 0; nivel < 4 && atual instanceof Error; nivel += 1) {
    const codigo = (atual as { code?: unknown }).code;
    if (typeof codigo === "string" && (CODIGOS_DE_REDE.has(codigo) || SQLSTATE_SEM_BANCO.has(codigo) || codigo.startsWith("08"))) return true;
    // A mensagem do Drizzle carrega SQL e parâmetros do usuário: nunca é usada para classificar.
    if (!atual.message.startsWith("Failed query:") && MENSAGENS_SEM_BANCO.test(atual.message)) return true;
    atual = atual.cause;
  }
  return false;
}
