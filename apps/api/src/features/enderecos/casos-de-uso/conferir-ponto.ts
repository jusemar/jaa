import type { Banco } from "@jaa/banco";
import { pontoGeografico } from "@jaa/banco/geoespacial";
import { malhasMunicipio, municipios } from "@jaa/banco/schema";
import { LIMITE_FORA_DA_CIDADE_METROS, LIMITE_LONGE_DO_NUMERO_METROS, type ConferenciaPonto, type Coordenadas } from "@jaa/contratos";
import { sql } from "drizzle-orm";
import type { EnderecoGeocodificavel, GeocodificadorEndereco } from "../lib/geocodificador.js";

/*
 * CONFERÊNCIA DO PONTO (critérios em `@jaa/contratos`, `LIMITE_*`): o marcador está onde o endereço digitado diz?
 * Só AVISA, e só com indício confiável; nunca move o ponto, nunca corrige o texto, nunca impede salvar. Nada é
 * gravado. Primeiro a cidade (malha oficial local, sem serviço externo); só sem aviso dela, o número
 * (geocodificador, e só quando ele encontrou rua E número).
 */
export async function conferirPonto(banco: Banco, geocodificador: GeocodificadorEndereco, entrada: { endereco: EnderecoGeocodificavel; coordenadas: Coordenadas }): Promise<ConferenciaPonto> {
  const { endereco, coordenadas } = entrada;

  // Cidade digitada reconhecida (nome sem acento/caixa + UF) e com malha vigente; senão, nada a dizer por aqui.
  const linhas = await banco.execute<{ nome: string; uf: string; distancia: number; cidade_do_ponto: string | null }>(sql`
    with cidade as (
      select m.codigo_ibge, m.nome, m.uf from ${municipios} m
       where m.uf = ${endereco.uf.toUpperCase()} and jaa_normalizar(m.nome) = jaa_normalizar(${endereco.cidade})
       limit 1
    )
    select c.nome, c.uf,
           ST_Distance(g.geometria::geography, ${pontoGeografico(coordenadas)}) as distancia,
           (select m2.nome || '/' || m2.uf from ${malhasMunicipio} g2 join ${municipios} m2 on m2.codigo_ibge = g2.codigo_ibge
             where g2.vigente and ST_Covers(g2.geometria, (${pontoGeografico(coordenadas)})::geometry) limit 1) as cidade_do_ponto
      from cidade c join ${malhasMunicipio} g on g.codigo_ibge = c.codigo_ibge and g.vigente`);
  const cidade = linhas.rows[0];
  if (cidade && Number(cidade.distancia) > LIMITE_FORA_DA_CIDADE_METROS) {
    return { aviso: { motivo: "fora-da-cidade", cidadeInformada: `${cidade.nome}/${cidade.uf}`, cidadeDoPonto: cidade.cidade_do_ponto, distanciaMetros: Math.round(Number(cidade.distancia)) } };
  }

  if (!geocodificador.disponivel || !geocodificador.localizarNumero) return { aviso: null };
  const doNumero = await geocodificador.localizarNumero(endereco);
  if (!doNumero) return { aviso: null };
  const distancia = distanciaMetros(coordenadas, doNumero);
  if (distancia <= LIMITE_LONGE_DO_NUMERO_METROS) return { aviso: null };
  return { aviso: { motivo: "longe-do-numero", enderecoInformado: `${endereco.logradouro.trim()}, ${endereco.numero.trim()}`, distanciaMetros: Math.round(distancia) } };
}

// Haversine: precisão de metros, suficiente para comparar com limites de centenas de metros.
function distanciaMetros(a: Coordenadas, b: Coordenadas): number {
  const raio = 6_371_000;
  const rad = (grau: number) => (grau * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * raio * Math.asin(Math.sqrt(h));
}
