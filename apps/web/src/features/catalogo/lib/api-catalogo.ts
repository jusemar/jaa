import {
  catalogoPublicoSchema,
  funcionamentoPublicoSchema,
  modalidadesPublicasSchema,
  produtoPublicoDetalheSchema,
  recursosPublicosEmpresaSchema,
  type CatalogoPublico,
  type FuncionamentoPublico,
  type ModalidadesPublicas,
  type ProdutoPublicoDetalhe,
  type RecursosPublicosEmpresa,
} from "@jaa/contratos";
import { requisitarApi, type ResultadoApi } from "@/lib/api";

// Consulta de CLIENTE (pública): nunca usa as rotas administrativas de produtos.
export function obterCatalogo(identidadeEmpresaId: string): Promise<ResultadoApi<CatalogoPublico>> {
  return requisitarApi(`/publico/empresas/${encodeURIComponent(identidadeEmpresaId)}/catalogo`, catalogoPublicoSchema);
}

export function obterProdutoDoCatalogo(identidadeEmpresaId: string, produtoId: string): Promise<ResultadoApi<ProdutoPublicoDetalhe>> {
  return requisitarApi(`/publico/empresas/${encodeURIComponent(identidadeEmpresaId)}/catalogo/produtos/${encodeURIComponent(produtoId)}`, produtoPublicoDetalheSchema);
}

// Aberta ou fechada AGORA (decidido no servidor, no fuso da empresa): a mesma informação que vem com o cardápio.
export function obterFuncionamento(identidadeEmpresaId: string): Promise<ResultadoApi<FuncionamentoPublico>> {
  return requisitarApi(`/publico/empresas/${encodeURIComponent(identidadeEmpresaId)}/funcionamento`, funcionamentoPublicoSchema);
}

// A descoberta de empresas saiu daqui: procurar pessoa OU empresa agora é a busca única
// "Pesquisar no Jaa" (features/contatos), que já respeita contatos e privacidade.

// Como a empresa entrega AGORA (entrega/retirada): consulta leve para o checkout de um carrinho já montado.
export function obterModalidades(identidadeEmpresaId: string): Promise<ResultadoApi<ModalidadesPublicas>> {
  return requisitarApi(`/publico/empresas/${encodeURIComponent(identidadeEmpresaId)}/modalidades`, modalidadesPublicasSchema);
}

// O que a conversa com a empresa oferece (catálogo, carrinho, cardápio ou produtos): regra única do servidor.
export function obterRecursosDaEmpresa(identidadeEmpresaId: string): Promise<ResultadoApi<RecursosPublicosEmpresa>> {
  return requisitarApi(`/publico/empresas/${encodeURIComponent(identidadeEmpresaId)}/recursos`, recursosPublicosEmpresaSchema);
}
