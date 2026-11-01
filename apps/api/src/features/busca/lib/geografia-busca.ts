import { pontoGeografico, type PontoGeografico } from "@jaa/banco/geoespacial";
import { basesEmpresa, empresas } from "@jaa/banco/schema";
import { ESCADA_RAIOS_BUSCA_KM, MINIMO_RESULTADOS_SEM_AMPLIAR, RAIO_BUSCA_PADRAO_KM } from "@jaa/contratos";
import { sql, type SQL } from "drizzle-orm";

/*
 * ONDE se busca. O ponto é PARÂMETRO da consulta: nada é gravado.
 *
 * Empresa, e o que ela oferece, usa a BASE confirmada: produto e serviço de empresa HERDAM essa
 * localização, nunca têm coordenada própria. Empresa sem base confirmada não tem distância: continua
 * aparecendo, depois das que têm. Proximidade NÃO é cobertura de entrega (`dados-comerciais.ts`).
 */

// A MESMA expressão do índice `bases_empresa_ponto_gist` (migration 0076).
const pontoDaBase = (alias: string) =>
  sql`(ST_SetSRID(ST_MakePoint((${sql.raw(alias)}.longitude)::double precision, (${sql.raw(alias)}.latitude)::double precision), 4326)::geography)`;

/** Distância da base (`b`) ao ponto; null sem ponto na consulta ou sem base confirmada. */
export function distanciaDaBaseSql(ponto: PontoGeografico | null, alias = "b"): SQL {
  if (!ponto) return sql`null::double precision`;
  return sql`case when ${sql.raw(alias)}.latitude is not null then ST_Distance(${pontoDaBase(alias)}, ${pontoGeografico(ponto)}) end`;
}

/**
 * CTE `empresas_no_raio`: as bases perto do ponto (pelo índice GiST) + as empresas sem base confirmada, que
 * ficam sem distância. Resolvida UMA vez e ANTES do texto: palavra comum em muitos produtos não faz o banco
 * ler o Brasil inteiro para depois descartar quase tudo.
 */
export function empresasNoRaioCte(ponto: PontoGeografico, raioKm: number): SQL {
  return sql`empresas_no_raio as materialized (
    select bp.empresa_id as id from ${basesEmpresa} bp
     where bp.latitude is not null and ST_DWithin(${pontoDaBase("bp")}, ${pontoGeografico(ponto)}, ${raioKm * 1000}::double precision)
    union all
    select e0.id from ${empresas} e0
     where not exists (select 1 from ${basesEmpresa} bc where bc.empresa_id = e0.id and bc.latitude is not null)
  )`;
}

export interface FaixaDeBusca<T> {
  resultado: T;
  raioKm: number;
  ampliado: boolean;
}

/**
 * RAIO AUTOMÁTICO. Raio escolhido à mão vale como está. Sem ele: começa no padrão e, com poucos resultados,
 * confere o raio máximo; se lá não há mais nada, fica no padrão (o caso "não existe": duas consultas, não
 * quatro). Se há, sobe degrau por degrau e para no primeiro que satisfaz.
 */
export async function comRaioAutomatico<T extends { total: number }>(raioManual: number | undefined, consultar: (raioKm: number) => Promise<T>): Promise<FaixaDeBusca<T>> {
  if (raioManual !== undefined) return { resultado: await consultar(raioManual), raioKm: raioManual, ampliado: false };

  const padrao = await consultar(RAIO_BUSCA_PADRAO_KM);
  if (padrao.total >= MINIMO_RESULTADOS_SEM_AMPLIAR) return { resultado: padrao, raioKm: RAIO_BUSCA_PADRAO_KM, ampliado: false };

  const degraus = ESCADA_RAIOS_BUSCA_KM.filter((km) => km > RAIO_BUSCA_PADRAO_KM);
  const maximo = degraus.at(-1);
  if (maximo === undefined) return { resultado: padrao, raioKm: RAIO_BUSCA_PADRAO_KM, ampliado: false };
  const noMaximo = await consultar(maximo);
  if (noMaximo.total <= padrao.total) return { resultado: padrao, raioKm: RAIO_BUSCA_PADRAO_KM, ampliado: false };

  for (const km of degraus.slice(0, -1)) {
    const resultado = await consultar(km);
    if (resultado.total >= MINIMO_RESULTADOS_SEM_AMPLIAR) return { resultado, raioKm: km, ampliado: true };
  }
  return { resultado: noMaximo, raioKm: maximo, ampliado: true };
}
