import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { PREFIXO_BANCO_TESTE, exigirBancoDeTeste } from "../../src/banco-de-teste.js";

/*
 * MIGRATION COM DADOS DE ANTES DELA: bancos descartáveis próprios (prefixo de teste, só no PostgreSQL
 * local do banco de teste) migrados ATÉ uma migration, para gravar o cenário de antes e só então
 * aplicar as seguintes. Usa uma cópia da pasta de migrations com o journal cortado (o formato que o
 * drizzle lê); a pasta real nunca é tocada.
 */

const PASTA_MIGRATIONS = resolve(import.meta.dirname, "../../drizzle");
const urlTeste = new URL(exigirBancoDeTeste());

type Entrada = { idx: number; tag: string };

function pastaAte(tag: string): string {
  const pasta = mkdtempSync(join(tmpdir(), "jaa-migrations-"));
  cpSync(PASTA_MIGRATIONS, pasta, { recursive: true });
  const jornal = JSON.parse(readFileSync(join(pasta, "meta/_journal.json"), "utf8")) as { entries: Entrada[] };
  const limite = jornal.entries.findIndex((entrada) => entrada.tag === tag);
  assert.ok(limite >= 0, `migration ${tag} não encontrada`);
  jornal.entries = jornal.entries.slice(0, limite + 1);
  writeFileSync(join(pasta, "meta/_journal.json"), JSON.stringify(jornal));
  return pasta;
}

async function comServidor<T>(executar: (cliente: Client) => Promise<T>): Promise<T> {
  const cliente = new Client({ connectionString: urlTeste.toString() });
  await cliente.connect();
  try {
    return await executar(cliente);
  } finally {
    await cliente.end();
  }
}

export interface BancoParcial {
  cliente: Client;
  // Para abrir mais conexões ao mesmo banco (testes de concorrência). Nunca impressa.
  url: string;
  /** Aplica as migrations seguintes, até `tag` (inclusive) ou até a última. */
  migrarAte: (tag?: string) => Promise<void>;
}

export function criarGerenciadorDeBancos() {
  const bancos: string[] = [];
  const clientes: Client[] = [];

  return {
    /** Um banco novo com as migrations até `tag`, com um cliente conectado. */
    async criar(sufixo: string, tag: string): Promise<BancoParcial> {
      // Identificador gerado aqui (prefixo + dígitos + sufixo fixo do teste): seguro no DDL.
      const nome = `${PREFIXO_BANCO_TESTE}${Date.now()}_${process.pid}_${sufixo}`;
      bancos.push(nome);
      await comServidor((cliente) => cliente.query(`create database "${nome}"`));
      const url = new URL(urlTeste);
      url.pathname = `/${nome}`;
      const migrarAte = async (ate?: string) => {
        const pasta = ate ? pastaAte(ate) : PASTA_MIGRATIONS;
        const conexao = new Client({ connectionString: url.toString() });
        await conexao.connect();
        try {
          await migrate(drizzle(conexao), { migrationsFolder: pasta });
        } finally {
          await conexao.end();
          if (ate) rmSync(pasta, { recursive: true, force: true });
        }
      };
      await migrarAte(tag);
      const cliente = new Client({ connectionString: url.toString() });
      await cliente.connect();
      clientes.push(cliente);
      return { cliente, url: url.toString(), migrarAte };
    },
    async apagarTodos() {
      for (const cliente of clientes) await cliente.end().catch(() => undefined);
      await comServidor(async (cliente) => {
        for (const nome of bancos) await cliente.query(`drop database if exists "${nome}" with (force)`);
      });
    },
  };
}

export function constraintDe(erro: unknown): string | undefined {
  return (erro as { constraint?: string } | null)?.constraint;
}
