import type { Banco } from "@jaa/banco";
import type { PontoGeografico } from "@jaa/banco/geoespacial";
import { MAXIMO_PAGINAS_BUSCA, type BuscaUnificadaEntrada } from "@jaa/contratos";
import { sql, type SQL } from "drizzle-orm";
import { semBloqueioEntre } from "../../bloqueios/repositorios/repositorio-bloqueios.js";
import { resolverFotosVisiveis, type MontarUrlPublica } from "../../perfil/lib/visibilidade-foto.js";
import type { TextoBusca } from "../lib/texto-busca.js";

/*
 * FRONTEIRA dos provedores. O orquestrador entrega uma CONSULTA já interpretada; cada domínio responde com a
 * sua consulta indexada, sem conhecer os outros. Uma interpretação semântica futura produziria esta mesma
 * consulta (texto + tipo + filtros) e passaria pelos mesmos provedores: quem decide dados, geografia e
 * permissão continua sendo o banco e estas regras, nunca o interpretador.
 */

export type FiltrosConsulta = Omit<BuscaUnificadaEntrada, "termo" | "tipo" | "latitude" | "longitude" | "pagina">;

export interface ObservadorBusca {
  // Identidade ATUANTE: de quem é a agenda de contatos e quem é excluído dos resultados.
  identidadeId: string;
  // Identidade pessoal da conta (a pessoa nunca aparece como profissional para si mesma).
  identidadePessoalId: string;
  usuarioId: string;
  visitante: boolean;
}

export interface ConsultaBusca {
  // O texto como digitado (sem o @), para quem precisa do termo original.
  termo: string;
  texto: TextoBusca;
  // "@joao" procura identidade pelo @usuario: serviços, produtos e profissionais ficam de fora.
  modo: "usuario" | "livre";
  ponto: PontoGeografico | null;
  // null = sem sessão (descoberta pública).
  observador: ObservadorBusca | null;
  filtros: FiltrosConsulta;
  limite: number;
  deslocamento: number;
  agora: Date;
  urlPublica: MontarUrlPublica;
}

export interface PaginaProvedor<T> {
  total: number;
  itens: T[];
}

export const temMais = (consulta: ConsultaBusca, total: number): boolean => {
  const proximo = consulta.deslocamento + consulta.limite;
  return total > proximo && proximo / consulta.limite < MAXIMO_PAGINAS_BUSCA;
};

/** Filtros de visibilidade de TODO resultado: nunca a si mesmo, e nada com bloqueio em qualquer sentido. */
export function visivelParaObservador(identidade: SQL, observador: ObservadorBusca | null): SQL {
  if (!observador) return sql`true`;
  return sql`(${identidade} <> ${observador.identidadeId}::uuid and ${semBloqueioEntre(identidade, observador.identidadeId)})`;
}

// Sem sessão quem olha é um desconhecido: nunca é contato e não tem exceção de privacidade.
const OBSERVADOR_DESCONHECIDO = "00000000-0000-0000-0000-000000000000";

export function fotosParaObservador(banco: Banco, consulta: ConsultaBusca, identidadeIds: readonly string[]) {
  return resolverFotosVisiveis(banco, consulta.observador?.identidadeId ?? OBSERVADOR_DESCONHECIDO, identidadeIds, consulta.urlPublica);
}

/** Identidade VISITANTE (conta temporária) nunca aparece em pesquisa. */
export const naoVisitanteSql = (identidade: SQL) => sql`not exists (select 1 from identidades_visitantes iv where iv.identidade_id = ${identidade})`;
export const naoOficialSql = (identidade: SQL) => sql`not exists (select 1 from identidades_oficiais ofi where ofi.identidade_id = ${identidade})`;

