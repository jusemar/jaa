/*
 * Amplia o teto de empresas CRIADAS por UMA conta (`limites_empresas_conta`), localizada pelo @usuario
 * da identidade pessoal. Regra geral intacta para todas as outras contas. Só no PostgreSQL LOCAL:
 * recusa qualquer outro host (produção exigiria pedido e autorização explícitos, com outro procedimento).
 *
 *   npx tsx --env-file-if-exists=.env scripts/definir-limite-empresas.ts --conta=demo_exemplo --maximo=3
 *   npx tsx --env-file-if-exists=.env scripts/definir-limite-empresas.ts --conta=demo_exemplo --remover
 */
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
if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
  console.error("Recusado: este script só roda no PostgreSQL local (DATABASE_URL em 127.0.0.1/localhost).");
  process.exit(1);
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
