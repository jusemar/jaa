/*
 * Cria (ou confere) os perfis de ATENDIMENTO das plataformas parceiras — empresas comuns do Jaaa, só
 * de conversa, cuja proprietária é a conta OPERADORA (localizada pelo @usuario da identidade pessoal).
 * Idempotente: rodar de novo não duplica nem altera nome/logo já ajustados pela tela. Não mexe no
 * @suporte oficial nem em nenhuma outra empresa. Logo: depois, pela tela de perfil da própria empresa
 * (mesmo envio de foto de sempre).
 *
 *   Local:     npx tsx --env-file-if-exists=.env scripts/provisionar-perfis-atendimento.ts --operador=junior
 *   Produção:  DATABASE_URL=<Neon> npx tsx scripts/provisionar-perfis-atendimento.ts --operador=junior --producao
 *              (só com autorização explícita; pede para digitar "PRODUCTION")
 */
import { createInterface } from "node:readline/promises";
import { criarConexaoBanco } from "@jaa/banco";
import { identidades, identidadesVisitantes } from "@jaa/banco/schema";
import { and, eq, isNull } from "drizzle-orm";
import { provisionarEmpresaDeAtendimento } from "../src/features/empresas/casos-de-uso/provisionar-empresa-de-atendimento.js";

// "." não é permitido no @usuario do Jaaa (contrato e constraint do banco): o separador é "_".
const PERFIS = [
  { nome: "Suporte Vincis", nomeUsuario: "suporte_vincis" },
  { nome: "Suporte Netviu", nomeUsuario: "suporte_netviu" },
  { nome: "Suporte Nooo", nomeUsuario: "suporte_nooo" },
] as const;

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
    for (const perfil of PERFIS) {
      const resultado = await provisionarEmpresaDeAtendimento(conexao.banco, usuarioId, perfil);
      if (resultado.tipo === "criada") console.log(`@${perfil.nomeUsuario}: criado (identidade ${resultado.identidadeId}), proprietária @${operador}.`);
      else if (resultado.tipo === "existente") console.log(`@${perfil.nomeUsuario}: já existia como empresa de @${operador} (identidade ${resultado.identidadeId}); nada alterado.`);
      else {
        console.error(`@${perfil.nomeUsuario}: NÃO criado — ${resultado.tipo === "nome-usuario-invalido" ? resultado.mensagem : "@usuario em uso por outra identidade."}`);
        process.exitCode = 1;
      }
    }
  }
} finally {
  await conexao.encerrar();
}
