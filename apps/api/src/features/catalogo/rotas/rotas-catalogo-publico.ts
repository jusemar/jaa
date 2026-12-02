import type { Banco } from "@jaa/banco";
import {
  buscarEmpresasPublicasConsultaSchema,
  modalidadesDaEmpresa,
  recursosDaEmpresaParaCliente,
  recursosPublicosEmpresaSchema,
  type CatalogoPublico,
  type ModalidadesPublicas,
  type ErroApi,
  type ListaEmpresasPublicas,
  type ProdutoPublicoDetalhe,
} from "@jaa/contratos";
import type { FastifyInstance, FastifyReply } from "fastify";
import * as z from "zod";
import { type ArmazenamentoDeArquivos } from "../../../lib/armazenamento/armazenamento-arquivos.js";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAutenticada } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { consultarCatalogo, consultarProdutoDoCatalogo } from "../casos-de-uso/consultar-catalogo.js";
import { serializarCategoriaPublica, serializarEmpresaPublica, serializarProdutoPublico } from "../lib/serializar-catalogo.js";
import { serializarGruposPublicos } from "../../produtos/lib/serializar-personalizacao.js";
import { buscarEmpresaPublicaPorIdentidade, buscarEmpresasPublicas } from "../repositorios/repositorio-empresas-publicas.js";
import { capacidadesDaEmpresa, segmentoDaEmpresa } from "../../empresas/repositorios/repositorio-tipos-empresa.js";

const parametrosEmpresaSchema = z.object({ identidadeId: z.uuid() });
const parametrosProdutoSchema = z.object({ identidadeId: z.uuid(), produtoId: z.uuid() });

function responder404(resposta: FastifyReply, tipo: "empresa-nao-encontrada" | "produto-nao-encontrado" | "catalogo-desligado") {
  const erro: ErroApi =
    tipo === "empresa-nao-encontrada"
      ? { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." }
      : tipo === "catalogo-desligado"
        ? { codigo: "RECURSO_NAO_HABILITADO", mensagem: "Esta empresa não oferece produtos pelo Jaaa." }
        : { codigo: "PRODUTO_NAO_ENCONTRADO", mensagem: "Produto não encontrado." };
  return resposta.code(404).send(erro);
}

function responderDadosInvalidos(resposta: FastifyReply) {
  const erro: ErroApi = { codigo: "DADOS_INVALIDOS", mensagem: "Dados inválidos." };
  return resposta.code(400).send(erro);
}

/**
 * API de CONSUMO (cliente), separada da administrativa (/empresas/:empresaId/produtos):
 * - `/publico/...`: catálogo sem autenticação (dados públicos, empresa ativa, só disponíveis);
 * - `/descoberta/empresas`: busca TÉCNICA temporária, autenticada, até existir o "Encontrar".
 * Pendente antes de abrir ao público: rate limit específico e cache.
 */
export function registrarRotasCatalogoPublico(
  servidor: FastifyInstance,
  dependencias: { banco: Banco; autenticacao: Autenticacao; armazenamento: ArmazenamentoDeArquivos },
) {
  const { banco, armazenamento } = dependencias;
  // Mesma montagem de URL da administração: o banco guarda a CHAVE do arquivo, nunca o endereço.
  const urlPublica = (chave: string) => armazenamento.urlPublica(chave);

  /*
   * O que a conversa com a empresa oferece ao cliente (catálogo, carrinho, cardápio ou produtos), pela regra única
   * `recursosDaEmpresaParaCliente`. Público como o catálogo: só capacidades comerciais e o segmento, nada interno.
   */
  servidor.get("/publico/empresas/:identidadeId/recursos", async (requisicao, resposta) => {
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    if (!parametros.success) return responderDadosInvalidos(resposta);
    const empresa = await buscarEmpresaPublicaPorIdentidade(banco, parametros.data.identidadeId);
    if (!empresa) return responder404(resposta, "empresa-nao-encontrada");
    const [capacidades, segmento] = await Promise.all([capacidadesDaEmpresa(banco, empresa.empresaId), segmentoDaEmpresa(banco, empresa.empresaId)]);
    return recursosPublicosEmpresaSchema.parse(recursosDaEmpresaParaCliente(capacidades, segmento));
  });

  servidor.get("/publico/empresas/:identidadeId/catalogo", async (requisicao, resposta) => {
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    if (!parametros.success) return responderDadosInvalidos(resposta);

    const resultado = await consultarCatalogo(banco, parametros.data.identidadeId);
    if (resultado.tipo !== "catalogo") return responder404(resposta, resultado.tipo);
    const catalogo: CatalogoPublico = {
      empresa: serializarEmpresaPublica(resultado.empresa),
      categorias: resultado.categorias.map(serializarCategoriaPublica),
      produtos: resultado.produtos.map((produto) =>
        serializarProdutoPublico(produto, { urlPublica, personalizavel: resultado.personalizaveis.has(produto.id) }),
      ),
      funcionamento: resultado.funcionamento,
      modalidades: resultado.modalidades,
    };
    return catalogo;
  });

  /*
   * Como esta empresa entrega os pedidos AGORA (entrega, retirada ou as duas) — consulta LEVE para o
   * checkout de um carrinho já montado, sem baixar o cardápio de novo. Mesma regra do catálogo e da
   * criação do pedido (que confere outra vez ao confirmar).
   */
  servidor.get("/publico/empresas/:identidadeId/modalidades", async (requisicao, resposta) => {
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    if (!parametros.success) return responderDadosInvalidos(resposta);
    const empresa = await buscarEmpresaPublicaPorIdentidade(banco, parametros.data.identidadeId);
    if (!empresa) return responder404(resposta, "empresa-nao-encontrada");
    const modalidades: ModalidadesPublicas = { modalidades: modalidadesDaEmpresa(await capacidadesDaEmpresa(banco, empresa.empresaId)) };
    return modalidades;
  });

  servidor.get("/publico/empresas/:identidadeId/catalogo/produtos/:produtoId", async (requisicao, resposta) => {
    const parametros = parametrosProdutoSchema.safeParse(requisicao.params);
    if (!parametros.success) return responderDadosInvalidos(resposta);

    const resultado = await consultarProdutoDoCatalogo(banco, parametros.data.identidadeId, parametros.data.produtoId);
    if (resultado.tipo !== "produto") return responder404(resposta, resultado.tipo);
    const grupos = serializarGruposPublicos(resultado.grupos);
    const detalhe: ProdutoPublicoDetalhe = {
      empresa: serializarEmpresaPublica(resultado.empresa),
      produto: serializarProdutoPublico(resultado.produto, { urlPublica, personalizavel: grupos.length > 0 }),
      grupos,
      funcionamento: resultado.funcionamento,
    };
    return detalhe;
  });

  servidor.get("/descoberta/empresas", { preHandler: exigirIdentidadeAutenticada(dependencias) }, async (requisicao, resposta) => {
    const consulta = buscarEmpresasPublicasConsultaSchema.safeParse(requisicao.query);
    if (!consulta.success) return responderDadosInvalidos(resposta);
    const lista: ListaEmpresasPublicas = { empresas: (await buscarEmpresasPublicas(banco, consulta.data.busca || undefined)).map(serializarEmpresaPublica) };
    return lista;
  });
}
