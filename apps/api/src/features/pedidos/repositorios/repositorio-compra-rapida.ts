import type { Banco } from "@jaa/banco";
import { cobrancasProvedorPagamento, historicoStatusPedido, itensPedido, pedidos } from "@jaa/banco/schema";
import { and, asc, count, desc, eq, gte, inArray, isNull, notExists, sql } from "drizzle-orm";
import type { PedidoRegistro } from "./repositorio-pedidos.js";

/*
 * Consultas próprias da COMPRA RÁPIDA sobre as MESMAS tabelas `pedidos`/`itens_pedido`. Toda leitura do
 * cliente é escopada pela identidade cliente (da sessão) e pela origem: um id de pedido de outra pessoa,
 * ou de outro canal, simplesmente não é encontrado.
 */

export interface ItemCompraRapidaRegistro {
  pedidoId: string;
  nomeProduto: string;
  quantidade: number;
  precoUnitarioCentavos: number;
  subtotalCentavos: number;
}

export interface CompraRapidaRegistro {
  pedido: PedidoRegistro;
  itens: ItemCompraRapidaRegistro[];
}

// Itens de VÁRIOS pedidos numa consulta só (sem N+1), em ordem estável.
async function itensDosPedidos(banco: Banco, pedidoIds: string[]): Promise<Map<string, ItemCompraRapidaRegistro[]>> {
  const porPedido = new Map<string, ItemCompraRapidaRegistro[]>();
  if (pedidoIds.length === 0) return porPedido;
  const linhas = await banco
    .select({
      pedidoId: itensPedido.pedidoId,
      nomeProduto: itensPedido.nomeProduto,
      quantidade: itensPedido.quantidade,
      precoUnitarioCentavos: itensPedido.precoUnitarioCentavos,
      subtotalCentavos: itensPedido.subtotalCentavos,
    })
    .from(itensPedido)
    .where(inArray(itensPedido.pedidoId, pedidoIds))
    .orderBy(asc(itensPedido.pedidoId), asc(itensPedido.nomeProduto), asc(itensPedido.id));
  for (const linha of linhas) porPedido.set(linha.pedidoId, [...(porPedido.get(linha.pedidoId) ?? []), linha]);
  return porPedido;
}

/** Um pedido da Compra Rápida DESTE cliente (outra identidade ou outra origem = não encontrado). */
export async function buscarCompraRapidaDoCliente(banco: Banco, clienteIdentidadeId: string, pedidoId: string): Promise<CompraRapidaRegistro | null> {
  const [pedido] = await banco
    .select()
    .from(pedidos)
    .where(and(eq(pedidos.id, pedidoId), eq(pedidos.clienteIdentidadeId, clienteIdentidadeId), eq(pedidos.origem, "compra_rapida")))
    .limit(1);
  if (!pedido) return null;
  return { pedido, itens: (await itensDosPedidos(banco, [pedido.id])).get(pedido.id) ?? [] };
}

/**
 * Os pedidos mais recentes deste cliente NESTA empresa. Usa o índice (cliente_identidade_id, id): a
 * consulta percorre só os pedidos da própria identidade, do mais novo para o mais antigo.
 */
export async function listarComprasRapidasDoCliente(banco: Banco, clienteIdentidadeId: string, empresaId: string, limite: number): Promise<CompraRapidaRegistro[]> {
  const linhas = await banco
    .select()
    .from(pedidos)
    .where(and(eq(pedidos.clienteIdentidadeId, clienteIdentidadeId), eq(pedidos.empresaId, empresaId), eq(pedidos.origem, "compra_rapida")))
    .orderBy(desc(pedidos.id))
    .limit(limite);
  const itens = await itensDosPedidos(
    banco,
    linhas.map((pedido) => pedido.id),
  );
  return linhas.map((pedido) => ({ pedido, itens: itens.get(pedido.id) ?? [] }));
}

/** Quantos pedidos desta identidade AGUARDAM PAGAMENTO e foram criados a partir de `desde` (anti-abuso). */
export async function contarComprasRapidasAguardando(banco: Banco, clienteIdentidadeId: string, desde: Date): Promise<number> {
  const [linha] = await banco
    .select({ total: count() })
    .from(pedidos)
    .where(
      and(
        eq(pedidos.clienteIdentidadeId, clienteIdentidadeId),
        eq(pedidos.origem, "compra_rapida"),
        eq(pedidos.status, "recebido"),
        isNull(pedidos.pagamentoConfirmadoEm),
        gte(pedidos.criadoEm, desde),
      ),
    );
  return linha?.total ?? 0;
}

export type ResultadoConfirmacaoPagamento =
  | { tipo: "confirmado"; pedido: PedidoRegistro }
  // Já estava confirmado (repetição do toque ou outro operador): o fato não muda, devolve como está.
  | { tipo: "ja-confirmado"; pedido: PedidoRegistro }
  // Não é Compra Rápida desta empresa, ou já terminou (entregue/cancelado) sem confirmação.
  | { tipo: "nao-confirmavel"; pedido: PedidoRegistro | null };

/**
 * CONFIRMA O PAGAMENTO: grava quando e QUEM (auditoria) numa instrução só, que só se aplica a pedido da
 * Compra Rápida desta empresa, ainda em aberto e ainda não confirmado. Dois operadores ao mesmo tempo:
 * um grava, o outro recebe "já confirmado". O trigger do banco impede desfazer ou trocar a confirmação.
 *
 * `usuarioId` null = confirmação AUTOMÁTICA (provedor externo comprovou o pagamento consultando a API dele).
 * A MANUAL é recusada no próprio UPDATE quando o pedido tem cobrança viva num provedor externo: ali só o
 * provedor confirma (o balcão não "confirma" um Pix que ainda não chegou).
 */
export async function confirmarPagamentoCompraRapida(
  banco: Banco,
  dados: { empresaId: string; pedidoId: string; usuarioId: string | null },
): Promise<ResultadoConfirmacaoPagamento> {
  const filtros = [
    eq(pedidos.id, dados.pedidoId),
    eq(pedidos.empresaId, dados.empresaId),
    eq(pedidos.origem, "compra_rapida"),
    eq(pedidos.status, "recebido"),
    isNull(pedidos.pagamentoConfirmadoEm),
  ];
  if (dados.usuarioId !== null) {
    filtros.push(
      notExists(
        banco
          .select({ um: sql`1` })
          .from(cobrancasProvedorPagamento)
          // `"pedidos"."id"` qualificado à mão: no UPDATE o Drizzle escreve só `"id"` (seria o da cobrança).
          .where(and(sql`${cobrancasProvedorPagamento.pedidoId} = ${sql.identifier("pedidos")}.${sql.identifier("id")}`, inArray(cobrancasProvedorPagamento.situacao, ["criando", "pendente", "paga"]))),
      ),
    );
  }
  const [confirmado] = await banco
    .update(pedidos)
    .set({ pagamentoConfirmadoEm: sql`now()`, pagamentoConfirmadoPorUsuarioId: dados.usuarioId })
    .where(and(...filtros))
    .returning();
  if (confirmado) return { tipo: "confirmado", pedido: confirmado };

  const [atual] = await banco
    .select()
    .from(pedidos)
    .where(and(eq(pedidos.id, dados.pedidoId), eq(pedidos.empresaId, dados.empresaId)))
    .limit(1);
  if (atual?.origem === "compra_rapida" && atual.pagamentoConfirmadoEm) return { tipo: "ja-confirmado", pedido: atual };
  return { tipo: "nao-confirmavel", pedido: atual ?? null };
}

export type ResultadoCancelamentoPeloCliente = { tipo: "cancelado"; pedido: PedidoRegistro } | { tipo: "nao-cancelado"; pedido: PedidoRegistro | null };

/**
 * O CLIENTE cancela o PRÓPRIO pedido da Compra Rápida, num UPDATE só e protegido contra a corrida com o
 * pagamento: só se ainda aguarda (recebido, sem pagamento confirmado) E não há cobrança do provedor em aberto
 * ou paga (quem chama encerrou a dela antes). Se a confirmação chegar no mesmo instante, um dos dois vence e o
 * outro não muda nada. Histórico na mesma transação; sem operador (o evento nasce do próprio cliente).
 */
export async function cancelarCompraRapidaPeloCliente(
  banco: Banco,
  dados: { clienteIdentidadeId: string; pedidoId: string; motivo: string },
): Promise<ResultadoCancelamentoPeloCliente> {
  return banco.transaction(async (transacao) => {
    const [cancelado] = await transacao
      .update(pedidos)
      .set({ status: "cancelado", motivoCancelamento: dados.motivo })
      .where(
        and(
          eq(pedidos.id, dados.pedidoId),
          eq(pedidos.clienteIdentidadeId, dados.clienteIdentidadeId),
          eq(pedidos.origem, "compra_rapida"),
          eq(pedidos.status, "recebido"),
          isNull(pedidos.pagamentoConfirmadoEm),
          notExists(
            transacao
              .select({ um: sql`1` })
              .from(cobrancasProvedorPagamento)
              // `"pedidos"."id"` qualificado à mão: no UPDATE o Drizzle escreve só `"id"` (seria o da cobrança).
              .where(and(sql`${cobrancasProvedorPagamento.pedidoId} = ${sql.identifier("pedidos")}.${sql.identifier("id")}`, inArray(cobrancasProvedorPagamento.situacao, ["criando", "pendente", "paga"]))),
          ),
        ),
      )
      .returning();
    if (cancelado) {
      await transacao.insert(historicoStatusPedido).values({ pedidoId: cancelado.id, status: "cancelado", motivo: dados.motivo, operadorUsuarioId: null });
      return { tipo: "cancelado", pedido: cancelado };
    }
    const [atual] = await transacao
      .select()
      .from(pedidos)
      .where(and(eq(pedidos.id, dados.pedidoId), eq(pedidos.clienteIdentidadeId, dados.clienteIdentidadeId), eq(pedidos.origem, "compra_rapida")))
      .limit(1);
    return { tipo: "nao-cancelado", pedido: atual ?? null };
  });
}
