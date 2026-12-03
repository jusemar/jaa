import type { Banco } from "@jaa/banco";
import { diaOperacionalDaEmpresa, modalidadesDaEmpresa, type FuncionamentoPublico, type ModalidadePedido } from "@jaa/contratos";
import { consultarFuncionamentoPublico } from "../../empresas/casos-de-uso/funcionamento.js";
import { listarCategorias, type CategoriaComContagem } from "../../produtos/repositorios/repositorio-categorias.js";
import { idsDeProdutosPersonalizaveis, listarGruposDisponiveisDoProduto, type GrupoComOpcoes } from "../../produtos/repositorios/repositorio-personalizacao.js";
import { buscarProdutoDisponivelDaEmpresa, listarProdutosDisponiveisDaEmpresa, type ProdutoRegistro } from "../../produtos/repositorios/repositorio-produtos.js";
import { buscarEmpresaPublicaPorIdentidade, type EmpresaPublicaRegistro } from "../repositorios/repositorio-empresas-publicas.js";
import { capacidadesDaEmpresa, empresaTemCapacidade } from "../../empresas/repositorios/repositorio-tipos-empresa.js";

/*
 * Catálogo para CLIENTE (chat, app e futura /loja/<slug>), sem nenhuma autorização administrativa:
 * resolve a empresa PÚBLICA (identidade empresarial de empresa ativa) e devolve só produtos disponíveis.
 * Não há parâmetro que troque para a visão administrativa. Resolver por slug no futuro = outra função
 * que também chegue a EmpresaPublicaRegistro, reutilizando o restante.
 *
 * Categorias e personalização vêm do MESMO domínio da administração — nada é copiado para um
 * "catálogo do chat". A lista traz apenas o SINAL de que o produto tem montagem (`personalizaveis`),
 * em uma consulta só para a página inteira; os grupos completos vêm no detalhe do produto.
 */

// A empresa acabou de ser lida: só não existe mais se foi apagada no meio da consulta.
async function funcionamentoDe(banco: Banco, empresaId: string, agora: Date): Promise<FuncionamentoPublico> {
  const funcionamento = await consultarFuncionamentoPublico(banco, empresaId, agora);
  if (!funcionamento) throw new Error("Empresa do catálogo não encontrada ao ler o funcionamento.");
  return funcionamento;
}

export async function consultarCatalogo(
  banco: Banco,
  identidadeId: string,
  // Instante da consulta (o relógio do SERVIDOR). Parâmetro só para o teste fixar o dia.
  agora: Date = new Date(),
): Promise<
  | {
      tipo: "catalogo";
      empresa: EmpresaPublicaRegistro;
      categorias: CategoriaComContagem[];
      produtos: ProdutoRegistro[];
      personalizaveis: Set<string>;
      funcionamento: FuncionamentoPublico;
      modalidades: ModalidadePedido[];
    }
  | { tipo: "empresa-nao-encontrada" }
  | { tipo: "catalogo-desligado" }
> {
  const empresa = await buscarEmpresaPublicaPorIdentidade(banco, identidadeId);
  if (!empresa) return { tipo: "empresa-nao-encontrada" };
  // A capacidade decide (`recursosDaEmpresaParaCliente`): sem `catalogo`, não há catálogo para o cliente.
  if (!(await empresaTemCapacidade(banco, empresa.empresaId, "catalogo"))) return { tipo: "catalogo-desligado" };

  // Programação semanal (produtos e opções): o dia é o da EMPRESA (fuso dela), nunca o de quem está olhando.
  const dia = diaOperacionalDaEmpresa(agora, empresa.fusoHorario);
  const produtos = await listarProdutosDisponiveisDaEmpresa(banco, empresa.empresaId, dia);
  const [categorias, personalizaveis, funcionamento, capacidades] = await Promise.all([
    listarCategorias(banco, empresa.empresaId),
    idsDeProdutosPersonalizaveis(
      banco,
      empresa.empresaId,
      produtos.map((produto) => produto.id),
      dia,
    ),
    // Aberta ou fechada AGORA: a mesma regra que a criação do pedido aplica.
    funcionamentoDe(banco, empresa.empresaId, agora),
    // Como a empresa entrega os pedidos (entrega/retirada): a mesma regra que a criação do pedido aplica.
    capacidadesDaEmpresa(banco, empresa.empresaId),
  ]);
  return { tipo: "catalogo", empresa, categorias, produtos, personalizaveis, funcionamento, modalidades: modalidadesDaEmpresa(capacidades) };
}

export async function consultarProdutoDoCatalogo(
  banco: Banco,
  identidadeId: string,
  produtoId: string,
  agora: Date = new Date(),
): Promise<
  | { tipo: "produto"; empresa: EmpresaPublicaRegistro; produto: ProdutoRegistro; grupos: GrupoComOpcoes[]; funcionamento: FuncionamentoPublico }
  | { tipo: "empresa-nao-encontrada" }
  | { tipo: "produto-nao-encontrado" }
  | { tipo: "catalogo-desligado" }
> {
  const empresa = await buscarEmpresaPublicaPorIdentidade(banco, identidadeId);
  if (!empresa) return { tipo: "empresa-nao-encontrada" };
  if (!(await empresaTemCapacidade(banco, empresa.empresaId, "catalogo"))) return { tipo: "catalogo-desligado" };
  const dia = diaOperacionalDaEmpresa(agora, empresa.fusoHorario);
  // Produto de outra empresa, indisponível ou fora dos dias dele: não encontrado.
  const produto = await buscarProdutoDisponivelDaEmpresa(banco, empresa.empresaId, produtoId, dia);
  if (!produto) return { tipo: "produto-nao-encontrado" };

  // Só opções oferecidas HOJE: disponíveis e, em grupo com programação semanal, programadas para o dia.
  const grupos = await listarGruposDisponiveisDoProduto(banco, empresa.empresaId, produtoId, dia);
  return { tipo: "produto", empresa, produto, grupos, funcionamento: await funcionamentoDe(banco, empresa.empresaId, agora) };
}
