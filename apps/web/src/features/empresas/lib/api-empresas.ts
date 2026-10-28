import {
  catalogoTiposEmpresaSchema,
  empresaSchema,
  listaEmpresasSchema,
  type CapacidadeEmpresa,
  type CatalogoTiposEmpresa,
  type CriarEmpresaEntrada,
  type DefinirTipoEmpresaEntrada,
  type Empresa,
  type ListaEmpresas,
} from "@jaa/contratos";
import { requisitarApi, type ResultadoApi } from "@/lib/api";

// O proprietário é a conta da sessão: nunca é enviado pelo cliente.
export function criarEmpresa(entrada: CriarEmpresaEntrada): Promise<ResultadoApi<Empresa>> {
  return requisitarApi("/empresas", empresaSchema, { method: "POST", body: JSON.stringify(entrada) });
}

export function listarMinhasEmpresas(): Promise<ResultadoApi<ListaEmpresas>> {
  return requisitarApi("/empresas", listaEmpresasSchema);
}

export function obterEmpresa(empresaId: string): Promise<ResultadoApi<Empresa>> {
  return requisitarApi(`/empresas/${encodeURIComponent(empresaId)}`, empresaSchema);
}

// Segmentos e tipos ativos, com as capacidades padrão de cada um.
export function listarTiposEmpresa(): Promise<ResultadoApi<CatalogoTiposEmpresa>> {
  return requisitarApi("/tipos-empresa", catalogoTiposEmpresaSchema);
}

// Trocar o tipo nunca desliga recurso: só acrescenta os padrão do novo tipo.
export function definirTipoEmpresa(empresaId: string, entrada: DefinirTipoEmpresaEntrada): Promise<ResultadoApi<Empresa>> {
  return requisitarApi(`/empresas/${encodeURIComponent(empresaId)}/tipo`, empresaSchema, { method: "PUT", body: JSON.stringify(entrada) });
}

export function alterarCapacidadeEmpresa(empresaId: string, capacidade: CapacidadeEmpresa, ativa: boolean): Promise<ResultadoApi<Empresa>> {
  return requisitarApi(`/empresas/${encodeURIComponent(empresaId)}/capacidades/${capacidade}`, empresaSchema, { method: "PUT", body: JSON.stringify({ ativa }) });
}
