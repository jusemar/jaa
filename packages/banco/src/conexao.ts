import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.js";

// Uso exclusivo de código confiável do servidor (API). Mobile e web nunca importam este pacote.
// Recebe a URL por parâmetro para que quem consome decida como carregar o ambiente.
export function criarConexaoBanco(urlBanco: string) {
  const pool = new Pool({
    connectionString: urlBanco,
    // Padrão do `pg` (repetido aqui de propósito): no máximo 10 conexões, uma instância da API.
    max: 10,
    // Conexão ociosa fecha em 30 s: nada fica aberto no banco quando ninguém usa o Jaaa.
    idleTimeoutMillis: 30_000,
    // O padrão do `pg` é esperar PARA SEMPRE. Banco indisponível (rede, cota esgotada) vira erro em 15 s
    // em vez de requisição pendurada. Folga ampla para o Neon acordar da suspensão (menos de 1 s).
    connectionTimeoutMillis: 15_000,
  });
  // Erro numa conexão OCIOSA (banco reiniciou/suspendeu, rede caiu) não pode derrubar a API: o pool
  // descarta a conexão e a próxima consulta abre outra. Sem este ouvinte, o Node encerra o processo.
  pool.on("error", () => undefined);

  const banco = drizzle({ client: pool, schema, casing: "snake_case" });

  return {
    banco,
    encerrar: () => pool.end(),
  };
}

export type ConexaoBanco = ReturnType<typeof criarConexaoBanco>;
export type Banco = ConexaoBanco["banco"];
