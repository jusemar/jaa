import * as z from "zod";
import { modalidadesDaEmpresa, segmentoEmpresaSchema, type CapacidadeEmpresa, type SegmentoEmpresa } from "./tipos-empresa.ts";

/*
 * RECURSOS DA EMPRESA PARA O CLIENTE — a regra ÚNICA do que a conversa com uma empresa oferece (Web, app e
 * servidor leem daqui). O tipo de empresa sugere; a CAPACIDADE decide:
 * - catálogo só com `catalogo`; carrinho e pedido só com `pedidos` (que já exige o catálogo) E uma modalidade
 *   da conversa (entrega ou retirada) — empresa que vende SÓ pela Compra Rápida não recebe pedido pela conversa;
 * - a APRESENTAÇÃO do catálogo vem do segmento: "cardapio" (ícone de cardápio) só na Alimentação; nos outros
 *   segmentos, um catálogo genérico de produtos. Empresa ANTIGA, sem tipo (anterior aos tipos, que nasceram para
 *   restaurantes), continua com o cardápio de sempre — não muda nada para quem já vendia comida;
 * - empresa só de serviços fica com a agenda (que tem descoberta própria: `/identidades/:id/agenda` e a equipe).
 * Endpoint público próprio (`GET /publico/empresas/:identidadeId/recursos`): a identidade pública é `.strict()`
 * no APK em uso e não ganha campo novo.
 */
export const APRESENTACOES_CATALOGO = ["cardapio", "produtos"] as const;
export type ApresentacaoCatalogo = (typeof APRESENTACOES_CATALOGO)[number];

export const recursosPublicosEmpresaSchema = z
  .object({
    segmento: segmentoEmpresaSchema.nullable(),
    catalogo: z.boolean(),
    pedidos: z.boolean(),
    apresentacao: z.enum(APRESENTACOES_CATALOGO),
  })
  .strict();

export type RecursosPublicosEmpresa = z.infer<typeof recursosPublicosEmpresaSchema>;

export const apresentacaoDoCatalogo = (segmento: SegmentoEmpresa | null | undefined): ApresentacaoCatalogo => (segmento === "alimentacao" || segmento == null ? "cardapio" : "produtos");

/** O que o cliente pode usar na conversa com a empresa, pelas capacidades EFETIVAS e o segmento dela. */
export function recursosDaEmpresaParaCliente(capacidades: readonly CapacidadeEmpresa[], segmento: SegmentoEmpresa | null): RecursosPublicosEmpresa {
  const catalogo = capacidades.includes("catalogo");
  return { segmento, catalogo, pedidos: catalogo && modalidadesDaEmpresa(capacidades).length > 0, apresentacao: apresentacaoDoCatalogo(segmento) };
}

/** Sem resposta do servidor (ou não é empresa): nada de catálogo nem carrinho — nunca mostrar por padrão. */
export const SEM_RECURSOS_COMERCIAIS: RecursosPublicosEmpresa = { segmento: null, catalogo: false, pedidos: false, apresentacao: "cardapio" };
