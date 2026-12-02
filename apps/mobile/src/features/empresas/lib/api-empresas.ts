import {
  catalogoTiposEmpresaSchema,
  disponibilidadeNomeUsuarioEmpresaSchema,
  empresaSchema,
  listaEmpresasSchema,
  type CapacidadeEmpresa,
  type CatalogoTiposEmpresa,
  type CriarEmpresaEntrada,
  type DefinirTipoEmpresaEntrada,
  type DisponibilidadeNomeUsuarioEmpresa,
  type Empresa,
  type ListaEmpresas,
} from "@jaa/contratos";
import { requisitarApi, type RespostaApi } from "@/lib/api";

/*
 * MINHAS EMPRESAS — as mesmas rotas da Web. O proprietário é a CONTA da sessão: nunca é enviado pelo
 * app, e quem decide o que cada conta pode ver ou fazer é o servidor (sem acesso = 404).
 */
// O @usuario (Link do Jaa) escolhido para a nova empresa está livre? Só orienta; a criação confere de novo.
export function verificarNomeUsuarioEmpresa(nomeUsuario: string): Promise<RespostaApi<DisponibilidadeNomeUsuarioEmpresa>> {
  return requisitarApi(`/empresas/disponibilidade?nomeUsuario=${encodeURIComponent(nomeUsuario)}`, disponibilidadeNomeUsuarioEmpresaSchema);
}

export function criarEmpresa(entrada: CriarEmpresaEntrada): Promise<RespostaApi<Empresa>> {
  return requisitarApi("/empresas", empresaSchema, { method: "POST", body: JSON.stringify(entrada) });
}

export function listarMinhasEmpresas(): Promise<RespostaApi<ListaEmpresas>> {
  return requisitarApi("/empresas", listaEmpresasSchema);
}

export function obterEmpresa(empresaId: string): Promise<RespostaApi<Empresa>> {
  return requisitarApi(`/empresas/${encodeURIComponent(empresaId)}`, empresaSchema);
}

// Segmentos e tipos ativos, com as capacidades padrão de cada um.
export function listarTiposEmpresa(): Promise<RespostaApi<CatalogoTiposEmpresa>> {
  return requisitarApi("/tipos-empresa", catalogoTiposEmpresaSchema);
}

// Trocar o tipo nunca desliga recurso: só acrescenta os padrão do novo tipo.
export function definirTipoEmpresa(empresaId: string, entrada: DefinirTipoEmpresaEntrada): Promise<RespostaApi<Empresa>> {
  return requisitarApi(`/empresas/${encodeURIComponent(empresaId)}/tipo`, empresaSchema, { method: "PUT", body: JSON.stringify(entrada) });
}

export function alterarCapacidadeEmpresa(empresaId: string, capacidade: CapacidadeEmpresa, ativa: boolean): Promise<RespostaApi<Empresa>> {
  return requisitarApi(`/empresas/${encodeURIComponent(empresaId)}/capacidades/${capacidade}`, empresaSchema, { method: "PUT", body: JSON.stringify({ ativa }) });
}
