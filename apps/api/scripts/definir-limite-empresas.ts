/*
 * Amplia o teto de empresas CRIADAS por UMA conta (`limites_empresas_conta`), localizada pelo @usuario
 * da identidade pessoal. Regra geral intacta para todas as outras contas. Banco remoto só com --producao e
 * digitando "PRODUCTION" (e autorização explícita).
 *
 *   npx tsx --env-file-if-exists=.env scripts/definir-limite-empresas.ts --conta=demo_exemplo --maximo=3
 *   npx tsx --env-file-if-exists=.env scripts/definir-limite-empresas.ts --conta=demo_exemplo --remover
 */
import { createInterface } from "node:readline/promises";
import { criarConexaoBanco } from "@jaa/banco";
import { identidades, identidadesVisitantes, limitesEmpresasConta } from "@jaa/banco/schema";
import { and, eq, isNull } from "drizzle-orm";

const url = process.env.DATABASE_URL ?? "";
const host = (() => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
})();
const local = ["127.0.0.1", "localhost", "::1"].includes(host);
if (!host) {
  console.error("DATABASE_URL ausente ou inválida.");
  process.exit(1);
}
if (!local) {
  if (!process.argv.includes("--producao")) {
    console.error(`Recusado: ${host} não é o PostgreSQL local. Banco remoto exige --producao (e autorização explícita).`);
    process.exit(1);
  }
  const leitor = createInterface({ input: process.stdin, output: process.stdout });
  const resposta = (await leitor.question(`Banco REMOTO (${host}). Digite "PRODUCTION" para continuar: `)).trim();
  leitor.close();
  if (resposta !== "PRODUCTION") {
    console.error("Cancelado. Nada foi alterado.");
    process.exit(1);
  }
}

const argumento = (nome: string) => process.argv.find((valor) => valor.startsWith(`--${nome}=`))?.slice(nome.length + 3);
const conta = argumento("conta")?.replace(/^@/, "").toLowerCase();
const remover = process.argv.includes("--remover");
const maximo = Number(argumento("maximo"));
if (!conta || (!remover && !(Number.isInteger(maximo) && maximo >= 1 && maximo <= 20))) {
  console.error("Uso: --conta=<@usuario da identidade pessoal> e --maximo=<1 a 20> (ou --remover).");
  process.exit(1);
}

const conexao = criarConexaoBanco(url);
try {
  const encontradas = await conexao.banco
    .select({ usuarioId: identidades.usuarioId })
    .from(identidades)
    .leftJoin(identidadesVisitantes, eq(identidadesVisitantes.identidadeId, identidades.id))
    .where(and(eq(identidades.nomeUsuario, conta), eq(identidades.tipo, "pessoal"), isNull(identidadesVisitantes.identidadeId)));
  const usuarioId = encontradas.length === 1 ? encontradas[0]?.usuarioId : null;
  if (!usuarioId) {
    console.error(`Nenhuma conta com identidade pessoal @${conta}.`);
    process.exitCode = 1;
  } else if (remover) {
    await conexao.banco.delete(limitesEmpresasConta).where(eq(limitesEmpresasConta.usuarioId, usuarioId));
    console.log(`@${conta} volta à regra geral de empresas por conta.`);
  } else {
    await conexao.banco
      .insert(limitesEmpresasConta)
      .values({ usuarioId, maximoEmpresasCriadas: maximo })
      .onConflictDoUpdate({ target: limitesEmpresasConta.usuarioId, set: { maximoEmpresasCriadas: maximo, atualizadoEm: new Date() } });
    console.log(`@${conta} pode criar até ${maximo} empresas.`);
  }
} finally {
  await conexao.encerrar();
}
