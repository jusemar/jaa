import type { Banco } from "@jaa/banco";
import { categoriasProduto, gruposOpcoesProduto, produtos } from "@jaa/banco/schema";
import type { DiaSemana, DisponibilidadeProduto } from "@jaa/contratos";
import { and, asc, count, desc, eq, ilike, inArray, isNull, sql, type SQL } from "drizzle-orm";

export type ProdutoRegistro = typeof produtos.$inferSelect;

/*
 * Toda leitura/escrita é ESCOPADA pela empresa: o produto só é encontrado com o par (empresa_id, id).
 * Assim um id de produto de outra empresa nunca "vaza" por uma rota autorizada para a empresa errada.
 * `empresa_id` só é definido na criação e nunca aparece em UPDATE (o banco também impede a troca).
 */

export async function listarProdutosDaEmpresa(banco: Banco, empresaId: string): Promise<ProdutoRegistro[]> {
  return banco.select().from(produtos).where(eq(produtos.empresaId, empresaId)).orderBy(asc(produtos.criadoEm), asc(produtos.id));
}

export async function buscarProdutoDaEmpresa(banco: Banco, empresaId: string, produtoId: string): Promise<ProdutoRegistro | null> {
  const [produto] = await banco
    .select()
    .from(produtos)
    .where(and(eq(produtos.empresaId, empresaId), eq(produtos.id, produtoId)))
    .limit(1);
  return produto ?? null;
}

export async function inserirProduto(
  banco: Banco,
  dados: { empresaId: string; nome: string; descricao: string | null; precoCentavos: number; disponibilidade: DisponibilidadeProduto; categoriaId?: string | null; diasSemana?: DiaSemana[] | null },
): Promise<ProdutoRegistro> {
  const [produto] = await banco.insert(produtos).values(dados).returning();
  if (!produto) throw new Error("Inserção de produto não retornou registro.");
  return produto;
}

export async function atualizarProdutoDaEmpresa(
  banco: Banco,
  empresaId: string,
  produtoId: string,
  dados: {
    nome?: string | undefined;
    descricao?: string | null | undefined;
    precoCentavos?: number | undefined;
    disponibilidade?: DisponibilidadeProduto | undefined;
    categoriaId?: string | null | undefined;
    diasSemana?: DiaSemana[] | null | undefined;
  },
): Promise<ProdutoRegistro | null> {
  // Lista explícita de colunas editáveis: nada fora dela (como empresaId) chega ao UPDATE.
  const alteracoes = {
    ...(dados.nome !== undefined ? { nome: dados.nome } : {}),
    ...(dados.descricao !== undefined ? { descricao: dados.descricao } : {}),
    ...(dados.precoCentavos !== undefined ? { precoCentavos: dados.precoCentavos } : {}),
    ...(dados.disponibilidade !== undefined ? { disponibilidade: dados.disponibilidade } : {}),
    ...(dados.categoriaId !== undefined ? { categoriaId: dados.categoriaId } : {}),
    ...(dados.diasSemana !== undefined ? { diasSemana: dados.diasSemana } : {}),
    atualizadoEm: new Date(),
  };
  const [produto] = await banco
    .update(produtos)
    .set(alteracoes)
    .where(and(eq(produtos.empresaId, empresaId), eq(produtos.id, produtoId)))
    .returning();
  return produto ?? null;
}

/*
 * REGRA ÚNICA: este produto é OFERECIDO ao cliente neste dia?
 *
 *   disponível  +  (sem disponibilidade semanal  OU  `dia` entre os dias dele)
 *
 * `dia` é o dia operacional da EMPRESA (`diaOperacionalDaEmpresa`, fuso dela), decidido pelo servidor a
 * cada consulta. Cardápio, detalhe, pedido da conversa e Compra Rápida filtram por ESTA condição, no
 * banco — o carrinho montado ontem não compra o prato que hoje não é servido. A mesma regra, pura, é
 * `produtoOferecidoNoDia` (@jaa/contratos). "qualquer" ignora o dia: só para "a empresa tem cardápio?".
 */
export type DiaDaOferta = DiaSemana | "qualquer";

function oferecidoNoDia(dia: DiaDaOferta): SQL | undefined {
  const disponivel = eq(produtos.disponibilidade, "disponivel");
  if (dia === "qualquer") return disponivel;
  return and(disponivel, sql`(${produtos.diasSemana} is null or ${dia}::smallint = any(${produtos.diasSemana}))`);
}

// Consulta de CLIENTE: somente produtos oferecidos no dia (mesmo domínio da administração).
export async function listarProdutosDisponiveisDaEmpresa(banco: Banco, empresaId: string, dia: DiaDaOferta): Promise<ProdutoRegistro[]> {
  return banco
    .select()
    .from(produtos)
    .where(and(eq(produtos.empresaId, empresaId), oferecidoNoDia(dia)))
    .orderBy(asc(produtos.criadoEm), asc(produtos.id));
}

export async function buscarProdutoDisponivelDaEmpresa(banco: Banco, empresaId: string, produtoId: string, dia: DiaSemana): Promise<ProdutoRegistro | null> {
  const [produto] = await banco
    .select()
    .from(produtos)
    .where(and(eq(produtos.empresaId, empresaId), eq(produtos.id, produtoId), oferecidoNoDia(dia)))
    .limit(1);
  return produto ?? null;
}

// Produtos OFERECIDOS HOJE desta empresa entre os ids pedidos (base do recálculo de preços do pedido).
export async function listarProdutosDisponiveisPorIds(banco: Banco, empresaId: string, produtoIds: string[], dia: DiaSemana): Promise<ProdutoRegistro[]> {
  if (produtoIds.length === 0) return [];
  return banco
    .select()
    .from(produtos)
    .where(and(eq(produtos.empresaId, empresaId), oferecidoNoDia(dia), inArray(produtos.id, produtoIds)));
}

/*
 * COMPRA RÁPIDA: comprar é só escolher a quantidade. Entra o produto que a empresa marcou, que está à
 * venda e que NÃO tem montagem — nenhum grupo de opções, obrigatório ou não (tamanho, sabor, adicionais,
 * "monte o seu"). A mesma regra vale na marcação, na página e na criação do pedido: produto que ganhar um
 * grupo depois de marcado simplesmente deixa de aparecer.
 */
const semMontagem = sql`not exists (select 1 from ${gruposOpcoesProduto} where ${gruposOpcoesProduto.produtoId} = ${produtos.id})`;

const vendavelNaCompraRapida = (empresaId: string, dia: DiaSemana) => and(eq(produtos.empresaId, empresaId), eq(produtos.compraRapida, true), oferecidoNoDia(dia), semMontagem);

export type ProdutoCompraRapidaRegistro = ProdutoRegistro & { categoria: { id: string; nome: string } | null };

/*
 * O que a Compra Rápida oferece, com a CATEGORIA REAL do catálogo (as abas da página). Uma consulta só:
 * a ordem é a que a empresa escolheu para as categorias (posição, depois nome), "Sem categoria" por
 * último e, dentro de cada uma, a ordem de cadastro dos produtos.
 */
export async function listarProdutosCompraRapida(banco: Banco, empresaId: string, dia: DiaSemana): Promise<ProdutoCompraRapidaRegistro[]> {
  const linhas = await banco
    .select({ produto: produtos, categoriaId: categoriasProduto.id, categoriaNome: categoriasProduto.nome })
    .from(produtos)
    .leftJoin(categoriasProduto, and(eq(categoriasProduto.empresaId, produtos.empresaId), eq(categoriasProduto.id, produtos.categoriaId)))
    .where(vendavelNaCompraRapida(empresaId, dia))
    .orderBy(sql`${categoriasProduto.posicao} asc nulls last`, asc(categoriasProduto.nome), asc(produtos.criadoEm), asc(produtos.id));
  return linhas.map(({ produto, categoriaId, categoriaNome }) => ({ ...produto, categoria: categoriaId && categoriaNome !== null ? { id: categoriaId, nome: categoriaNome } : null }));
}

// Base do recálculo do pedido: só o que AINDA é vendável na Compra Rápida entre os ids pedidos.
export async function listarProdutosCompraRapidaPorIds(banco: Banco, empresaId: string, produtoIds: string[], dia: DiaSemana): Promise<ProdutoRegistro[]> {
  if (produtoIds.length === 0) return [];
  return banco.select().from(produtos).where(and(vendavelNaCompraRapida(empresaId, dia), inArray(produtos.id, produtoIds)));
}

export async function produtoTemMontagem(banco: Banco, empresaId: string, produtoId: string): Promise<boolean> {
  const [linha] = await banco
    .select({ total: count() })
    .from(gruposOpcoesProduto)
    .where(and(eq(gruposOpcoesProduto.empresaId, empresaId), eq(gruposOpcoesProduto.produtoId, produtoId)));
  return (linha?.total ?? 0) > 0;
}

export async function definirCompraRapidaDoProduto(banco: Banco, empresaId: string, produtoId: string, ativa: boolean): Promise<ProdutoRegistro | null> {
  const [produto] = await banco
    .update(produtos)
    .set({ compraRapida: ativa, atualizadoEm: new Date() })
    .where(and(eq(produtos.empresaId, empresaId), eq(produtos.id, produtoId)))
    .returning();
  return produto ?? null;
}

/*
 * LISTAGEM PAGINADA da administração, com filtros. O catálogo de uma empresa cresce e a tela não pode
 * baixar tudo: a paginação é do SERVIDOR (o cliente só pede a página) e o total vem junto para a
 * interface saber quantas páginas existem.
 */
export interface ConsultaProdutosAdministracao {
  pagina: number;
  limite: number;
  categoriaId?: string | "sem-categoria" | undefined;
  disponibilidade?: DisponibilidadeProduto | undefined;
  busca?: string | undefined;
}

export type ProdutoComCategoria = ProdutoRegistro & { categoriaNome: string | null };

export async function listarProdutosPaginados(
  banco: Banco,
  empresaId: string,
  consulta: ConsultaProdutosAdministracao,
): Promise<{ produtos: ProdutoComCategoria[]; total: number }> {
  const filtros = [eq(produtos.empresaId, empresaId)];
  if (consulta.categoriaId === "sem-categoria") filtros.push(isNull(produtos.categoriaId));
  else if (consulta.categoriaId) filtros.push(eq(produtos.categoriaId, consulta.categoriaId));
  if (consulta.disponibilidade) filtros.push(eq(produtos.disponibilidade, consulta.disponibilidade));
  if (consulta.busca) filtros.push(ilike(produtos.nome, `%${consulta.busca}%`));

  const condicao = and(...filtros);
  const [contagem] = await banco.select({ total: count() }).from(produtos).where(condicao);

  const linhas = await banco
    .select({
      produto: produtos,
      categoriaNome: categoriasProduto.nome,
    })
    .from(produtos)
    .leftJoin(categoriasProduto, eq(categoriasProduto.id, produtos.categoriaId))
    .where(condicao)
    // Mais recentes primeiro: é o que a empresa acabou de cadastrar e quer conferir.
    .orderBy(desc(produtos.criadoEm), desc(produtos.id))
    .limit(consulta.limite)
    .offset((consulta.pagina - 1) * consulta.limite);

  return { produtos: linhas.map(({ produto, categoriaNome }) => ({ ...produto, categoriaNome })), total: contagem?.total ?? 0 };
}

export async function buscarProdutoComCategoria(banco: Banco, empresaId: string, produtoId: string): Promise<ProdutoComCategoria | null> {
  const [linha] = await banco
    .select({ produto: produtos, categoriaNome: categoriasProduto.nome })
    .from(produtos)
    .leftJoin(categoriasProduto, eq(categoriasProduto.id, produtos.categoriaId))
    .where(and(eq(produtos.empresaId, empresaId), eq(produtos.id, produtoId)))
    .limit(1);
  return linha ? { ...linha.produto, categoriaNome: linha.categoriaNome } : null;
}

/**
 * Troca a imagem e devolve a chave ANTERIOR, para remover o arquivo velho do armazenamento.
 * Ler e trocar acontecem com a linha TRAVADA: duas trocas simultâneas se enfileiram e cada uma remove
 * exatamente a imagem que substituiu (nunca a mesma duas vezes, nunca deixando uma órfã sem saber).
 */
export async function definirImagemDoProduto(banco: Banco, empresaId: string, produtoId: string, imagemChave: string | null): Promise<string | null | undefined> {
  return banco.transaction(async (transacao) => {
    const escopo = and(eq(produtos.empresaId, empresaId), eq(produtos.id, produtoId));
    const [anterior] = await transacao.select({ chave: produtos.imagemChave }).from(produtos).where(escopo).for("update");
    // undefined = produto não existe nesta empresa (diferente de "existe e não tem imagem").
    if (!anterior) return undefined;

    await transacao.update(produtos).set({ imagemChave, atualizadoEm: new Date() }).where(escopo);
    return anterior.chave;
  });
}
