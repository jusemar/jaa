import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, integer, pgEnum, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { empresas } from "../empresas/empresas.js";
import { categoriasProduto } from "./categorias-produto.js";

// "indisponivel": continua existindo e administrável; futuramente não entra em pedidos novos.
export const disponibilidadeProduto = pgEnum("disponibilidade_produto", ["disponivel", "indisponivel"]);

/**
 * PRODUTO DA EMPRESA: um único domínio para todos os canais (administração Web, futura loja pública,
 * chat e app). Sem tabela "catálogo" nesta fase: o catálogo de uma empresa é o conjunto dos seus produtos.
 * Categorias, seções, ordenação e destaques poderão referenciar esta tabela sem alterá-la.
 *
 * `empresa_id` é estrutural e IMUTÁVEL (trigger `produtos_empresa_imutavel`, migration 0008): produto
 * nunca troca de empresa por edição. Sem DELETE nas APIs: exclusão futura será lógica, pois pedidos
 * históricos poderão referenciar o produto.
 */
export const produtos = pgTable(
  "produtos",
  {
    id: uuid().primaryKey().defaultRandom(),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id, { onDelete: "restrict" }),
    nome: text().notNull(),
    // null = sem descrição (nunca string vazia).
    descricao: text(),
    // Dinheiro em CENTAVOS inteiros (R$ 39,90 = 3990): sem ponto flutuante em nenhuma camada.
    precoCentavos: integer().notNull(),
    disponibilidade: disponibilidadeProduto().notNull().default("disponivel"),
    // Organização do catálogo; nulo = "Sem categoria". A FK composta abaixo garante a mesma empresa.
    categoriaId: uuid(),
    // CHAVE do objeto no armazenamento de arquivos (nunca uma URL completa): o endereço público é
    // montado pela API, então trocar de provedor não invalida o que já está gravado.
    imagemChave: text(),
    /*
     * Oferecido na COMPRA RÁPIDA (0082)? Escolha da empresa, produto a produto, sobre o MESMO cadastro
     * (sem cópia de preço, imagem ou categoria). Só vale com o produto disponível e sem escolha
     * obrigatória de opções — conferido na leitura e de novo na criação do pedido.
     */
    compraRapida: boolean().notNull().default(false),
    /*
     * DISPONIBILIDADE SEMANAL (0084): em quais dias (ISO, 1 = segunda … 7 = domingo) o produto é
     * OFERECIDO ao cliente. NULL = todos os dias — o comportamento de sempre, então nenhum produto antigo
     * precisa ser recadastrado. Só RESTRINGE: produto indisponível continua fora em qualquer dia. O dia é
     * o dia operacional da EMPRESA (fuso dela), decidido pelo servidor a cada consulta — nada é
     * atualizado por rotina no banco. Mesma convenção de `opcoes_produto_dias`.
     */
    diasSemana: smallint().array(),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (tabela) => [
    /*
     * A categoria precisa ser DA MESMA EMPRESA do produto — garantido pelo banco, não pela rota.
     *
     * NO ACTION (e não SET NULL) porque a chave é COMPOSTA: o SET NULL do PostgreSQL anularia TODAS
     * as colunas da referência, inclusive `empresa_id`, que é NOT NULL e estrutural. Apagar uma
     * categoria desfaz o vínculo dos produtos numa transação explícita (repositorio-categorias.ts):
     * eles voltam para "Sem categoria" sem nunca perder a empresa.
     */
    foreignKey({
      columns: [tabela.empresaId, tabela.categoriaId],
      foreignColumns: [categoriasProduto.empresaId, categoriasProduto.id],
      name: "produtos_categoria_da_empresa_fk",
    }),
    // Listagem administrativa (e futura consulta pública) sempre filtra por empresa.
    index("produtos_empresa_id_criado_em_idx").on(tabela.empresaId, tabela.criadoEm),
    // Busca unificada (0076): só o que está à venda entra na busca global.
    index("produtos_nome_busca_trgm").using("gin", sql`jaa_normalizar(${tabela.nome}) gin_trgm_ops`).where(sql`${tabela.disponibilidade} = 'disponivel'`),
    index("produtos_descricao_busca_trgm").using("gin", sql`jaa_normalizar(${tabela.descricao}) gin_trgm_ops`).where(sql`${tabela.disponibilidade} = 'disponivel' and ${tabela.descricao} is not null`),
    // Produtos de uma categoria encontrada pelo nome.
    index("produtos_categoria_disponiveis_idx").on(tabela.empresaId, tabela.categoriaId).where(sql`${tabela.disponibilidade} = 'disponivel' and ${tabela.categoriaId} is not null`),
    // Lista pública da Compra Rápida: só o que está marcado E à venda (índice parcial, pequeno).
    index("produtos_compra_rapida_idx").on(tabela.empresaId, tabela.criadoEm).where(sql`${tabela.compraRapida} and ${tabela.disponibilidade} = 'disponivel'`),
    // Alvo da FK composta dos itens de pedido: o produto do item é da mesma empresa do pedido.
    uniqueIndex("produtos_empresa_id_id_unico").on(tabela.empresaId, tabela.id),
    // Mantidos em sincronia com os schemas de @jaa/contratos (produtos/produto.ts).
    check("produtos_nome_valido", sql`char_length(${tabela.nome}) between 1 and 120 and ${tabela.nome} = btrim(${tabela.nome})`),
    check(
      "produtos_descricao_valida",
      sql`${tabela.descricao} is null or (char_length(${tabela.descricao}) between 1 and 1000 and ${tabela.descricao} = btrim(${tabela.descricao}))`,
    ),
    check("produtos_imagem_chave_valida", sql`${tabela.imagemChave} is null or char_length(${tabela.imagemChave}) between 1 and 300`),
    check(
      "produtos_dias_semana_validos",
      sql`${tabela.diasSemana} is null or (cardinality(${tabela.diasSemana}) between 1 and 7 and ${tabela.diasSemana} <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[])`,
    ),
    check("produtos_preco_centavos_valido", sql`${tabela.precoCentavos} between 1 and 99999999`),
  ],
);
