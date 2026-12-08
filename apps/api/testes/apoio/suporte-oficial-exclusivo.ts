import pg from "pg";
import { carregarAmbiente } from "../../src/lib/ambiente.js";

/*
 * O SUPORTE OFICIAL é um só no banco (@suporte é único): os arquivos de teste que o provisionam e depois
 * o apagam não podem rodar AO MESMO TEMPO — um apagava o Suporte no meio do outro (IDENTIDADE_NAO_ENCONTRADA)
 * e a limpeza que falhava deixava o processo com conexões abertas, travando a execução conjunta.
 *
 * Trava consultiva do PostgreSQL, de SESSÃO, numa conexão própria: segura do `before` ao fim do `after`.
 * Quem chega depois espera; arquivos que não mexem no Suporte não são afetados.
 */
const TRAVA_SUPORTE_OFICIAL = 704_120_261;

export async function reservarSuporteOficial(): Promise<() => Promise<void>> {
  const cliente = new pg.Client({ connectionString: carregarAmbiente().DATABASE_URL });
  await cliente.connect();
  await cliente.query("select pg_advisory_lock($1)", [TRAVA_SUPORTE_OFICIAL]);
  return async () => {
    // Fechar a conexão também solta a trava; o unlock explícito só deixa isso claro.
    await cliente.query("select pg_advisory_unlock($1)", [TRAVA_SUPORTE_OFICIAL]).catch(() => undefined);
    await cliente.end();
  };
}
