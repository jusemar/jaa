import {
  catalogoTiposEmpresaSchema,
  listaLocaisBuscaSchema,
  parametrosDaBusca,
  regiaoDoPontoSchema,
  respostaBuscaUnificadaSchema,
  type CatalogoTiposEmpresa,
  type ConsultaBuscaCliente,
  type ListaLocaisBusca,
  type RegiaoDoPonto,
  type RespostaBuscaUnificada,
} from "@jaa/contratos";
import { requisitarApi, type ResultadoApi } from "@/lib/api";
import { cabecalhosIdentidadeAtuante } from "@/lib/identidade-atuante";

// A sessão só personaliza (agenda, bloqueios); o ponto é parâmetro da consulta e nada é gravado.

// `parametros` já prontos (`parametrosDaBusca`): é a mesma chave com que o agendador evita repetir consulta.
export function buscarPorParametros(parametros: string, sinal?: AbortSignal): Promise<ResultadoApi<RespostaBuscaUnificada>> {
  return requisitarApi(`/busca/unificada?${parametros}`, respostaBuscaUnificadaSchema, { headers: cabecalhosIdentidadeAtuante(), ...(sinal ? { signal: sinal } : {}) });
}

export function buscarUnificado(consulta: ConsultaBuscaCliente, sinal?: AbortSignal): Promise<ResultadoApi<RespostaBuscaUnificada>> {
  return requisitarApi(`/busca/unificada?${parametrosDaBusca(consulta)}`, respostaBuscaUnificadaSchema, { headers: cabecalhosIdentidadeAtuante(), ...(sinal ? { signal: sinal } : {}) });
}

export function listarTiposParaFiltro(): Promise<ResultadoApi<CatalogoTiposEmpresa>> {
  return requisitarApi("/publico/tipos-empresa", catalogoTiposEmpresaSchema);
}

export function buscarLocais(termo: string): Promise<ResultadoApi<ListaLocaisBusca>> {
  return requisitarApi(`/busca/locais?termo=${encodeURIComponent(termo)}`, listaLocaisBuscaSchema, { headers: cabecalhosIdentidadeAtuante() });
}

export function buscarRegiaoDoPonto(latitude: number, longitude: number): Promise<ResultadoApi<RegiaoDoPonto>> {
  return requisitarApi(`/busca/regiao?latitude=${latitude}&longitude=${longitude}`, regiaoDoPontoSchema, { headers: cabecalhosIdentidadeAtuante() });
}
