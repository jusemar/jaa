import type { Banco } from "@jaa/banco";
import type { CobrancaPix } from "@jaa/contratos";
import type { PixDireto } from "../../pedidos/lib/pix-direto.js";
import { buscarCobrancaPix, buscarRecebimentoPix, congelarCobrancaPix, empresaTemRecebimentoPix } from "../repositorios/repositorio-pix.js";
import { montarBrCodeEstatico, txidDoPedido } from "./br-code.js";

/*
 * PIX DIRETO de verdade (Pix Estático / BR Code), atrás da MESMA fronteira `PixDireto` que a Compra Rápida
 * já usa — não existe segunda estrutura de pagamento. Nada sai do servidor: sem gateway, sem API bancária.
 *
 * - `empresaRecebe`: a empresa cadastrou a chave Pix dela.
 * - `cobranca`: o Copia e Cola do pedido. Na PRIMEIRA vez é montado com a chave atual e CONGELADO em
 *   `cobrancas_pix`; dali em diante é sempre o mesmo, mesmo que a empresa troque ou remova a chave —
 *   a instrução de pagamento já dada ao cliente não muda por baixo dele.
 */
export function criarPixDireto(banco: Banco): PixDireto {
  return {
    empresaRecebe: (empresaId) => empresaTemRecebimentoPix(banco, empresaId),
    demonstracao: () => false,

    async cobranca({ empresaId, pedidoId, numero, totalCentavos }): Promise<CobrancaPix | null> {
      const existente = await buscarCobrancaPix(banco, empresaId, pedidoId);
      if (existente) return { copiaECola: existente.copiaECola };

      const recebimento = await buscarRecebimentoPix(banco, empresaId);
      if (!recebimento) return null;
      const txid = txidDoPedido(empresaId, numero);
      const copiaECola = montarBrCodeEstatico({
        chave: recebimento.chave,
        nomeRecebedor: recebimento.nomeRecebedor,
        cidade: recebimento.cidade,
        valorCentavos: totalCentavos,
        txid,
        infoAdicional: `Pedido ${String(numero).padStart(4, "0")}`,
      });
      const congelada = await congelarCobrancaPix(banco, { pedidoId, empresaId, txid, valorCentavos: totalCentavos, copiaECola });
      return congelada ? { copiaECola: congelada.copiaECola } : null;
    },
  };
}
