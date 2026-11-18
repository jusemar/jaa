/*
 * Cria (ou completa) o Suporte oficial do Jaaa e vincula a conta OPERADORA, localizada pelo @usuario da
 * identidade pessoal dela. Só no PostgreSQL LOCAL: recusa qualquer outro host (produção exige pedido e
 * autorização explícitos, com outro procedimento).
 *
 *   npx tsx --env-file-if-exists=.env scripts/criar-identidade-suporte.ts --operador=junior
 */
import { criarConexaoBanco } from "@jaa/banco";
import { identidades, identidadesVisitantes } from "@jaa/banco/schema";
import { and, eq, isNull } from "drizzle-orm";
import { provisionarSuporte } from "../src/features/oficiais/casos-de-uso/provisionar-suporte.js";

const url = process.env.DATABASE_URL ?? "";
const host = (() => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
})();
if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
  console.error("Recusado: este script só roda no PostgreSQL local (DATABASE_URL em 127.0.0.1/localhost).");
  process.exit(1);
}
const operador = process.argv.find((argumento) => argumento.startsWith("--operador="))?.slice("--operador=".length).replace(/^@/, "").toLowerCase();
if (!operador) {
  console.error("Informe a conta operadora: --operador=<@usuario da identidade pessoal>");
  process.exit(1);
}

const conexao = criarConexaoBanco(url);
try {
  const encontradas = await conexao.banco
    .select({ usuarioId: identidades.usuarioId })
    .from(identidades)
    .leftJoin(identidadesVisitantes, eq(identidadesVisitantes.identidadeId, identidades.id))
    .where(and(eq(identidades.nomeUsuario, operador), eq(identidades.tipo, "pessoal"), isNull(identidadesVisitantes.identidadeId)));
  const usuarioId = encontradas.length === 1 ? encontradas[0]?.usuarioId : null;
  if (!usuarioId) {
    console.error(`Nenhuma conta com identidade pessoal @${operador}.`);
    process.exitCode = 1;
  } else {
    const { identidadeId, criado } = await provisionarSuporte(conexao.banco, usuarioId);
    console.log(criado ? `Suporte criado (identidade ${identidadeId}) e vinculado a @${operador}.` : `Suporte já existia (identidade ${identidadeId}); vínculo de @${operador} garantido.`);
  }
} finally {
  await conexao.encerrar();
}
