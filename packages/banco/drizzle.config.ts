import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

// Executado via scripts do workspace, com diretório atual em packages/banco.
// Variáveis já definidas no ambiente têm prioridade sobre o arquivo .env.
if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const url = process.env.DATABASE_URL;

if (!url) {
  throw new Error(
    "DATABASE_URL não definida. Copie packages/banco/.env.example para packages/banco/.env.",
  );
}

/*
 * Comandos que CONECTAM no banco (migrate, push, pull, studio...) em host REMOTO (Neon) exigem
 * confirmação explícita na própria linha de comando: um `.env` trocado por engano não pode aplicar
 * migration em produção. `generate` e `check` só leem os arquivos e não passam por aqui.
 * Uso consciente: JAA_CONFIRMAR_BANCO_REMOTO=PRODUCTION DATABASE_URL=... npm run banco:migrar
 */
const HOSTS_LOCAIS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const SO_ARQUIVOS = new Set(["generate", "check", "up", "export"]);
const comando = process.argv.slice(2).find((argumento) => !argumento.startsWith("-"));
let hostDoBanco = "";
try {
  hostDoBanco = new URL(url).hostname;
} catch {
  throw new Error("DATABASE_URL inválida.");
}
if (comando && !SO_ARQUIVOS.has(comando) && !HOSTS_LOCAIS.has(hostDoBanco) && process.env.JAA_CONFIRMAR_BANCO_REMOTO !== "PRODUCTION") {
  throw new Error(
    `Recusado: "drizzle-kit ${comando}" em banco REMOTO exige JAA_CONFIRMAR_BANCO_REMOTO=PRODUCTION na linha de comando ` +
      "(e ensaio prévio numa branch do Neon, com autorização — CLAUDE.md, seção 3).",
  );
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./drizzle",
  // Código em camelCase (criadoEm) e banco em snake_case (criado_em), conforme CLAUDE.md.
  casing: "snake_case",
  // Tabelas/visões da própria extensão PostGIS (ex.: spatial_ref_sys) não são schema do Jaa: sem isto,
  // introspecção (pull/push) as trataria como tabelas nossas.
  extensionsFilters: ["postgis"],
  dbCredentials: { url },
  strict: true,
  verbose: true,
});
