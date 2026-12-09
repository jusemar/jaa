import type { Banco } from "@jaa/banco";
import type { CobrancaPix, FormaPagamentoCompraRapida, IdProvedorPagamento } from "@jaa/contratos";
import type { PixDireto } from "../../pedidos/lib/pix-direto.js";
import { buscarCobrancaPix } from "../../pix/repositorios/repositorio-pix.js";
import { ultimaCobrancaDoPedido } from "../repositorios/repositorio-cobrancas-provedor.js";
import { cobrancaPixDaLinha, conciliarCobrancaMercadoPago, criarCobrancaMercadoPago, mercadoPagoProntoPara, type DependenciasCobrancaMercadoPago } from "./cobranca-mercado-pago.js";

/*
 * RECEBIMENTO DA COMPRA RÁPIDA pela Central de Pagamentos: a fronteira `PixDireto` que a Compra Rápida e
 * o Autoatendimento já usam, agora juntando os provedores (docs/pagamentos.md, E5).
 *
 * - ABERTA ao público quando ALGUM provedor está pronto (Pix direto com chave, liberado e ativo; ou Mercado
 *   Pago liberado, conectado, ativo e com cobranças ligadas). Desativar o Pix direto não fecha a Compra
 *   Rápida se o Mercado Pago estiver pronto, e vice-versa. Nenhum pronto: fechada (nada de pedido sem
 *   como pagar).
 * - UM PROVEDOR POR PEDIDO: a primeira cobrança decide (a escolha do cliente, se oferecida; senão o
 *   Mercado Pago, que confirma sozinho). Depois o pedido fica preso a ele: Pix direto emitido nunca vira
 *   Mercado Pago; cobrança do Mercado Pago em aberto nunca vira Pix direto. Só troca quando a anterior
 *   está comprovadamente ENCERRADA (expirada/cancelada no provedor, ou recusada na criação): nunca há
 *   dois Pix pagáveis para o mesmo pedido.
 */
const FORMA_MERCADO_PAGO: FormaPagamentoCompraRapida = { provedor: "mercado_pago", nome: "Pix pelo Mercado Pago", detalhe: "Confirmação automática do pagamento" };
const FORMA_PIX_DIRETO: FormaPagamentoCompraRapida = { provedor: "pix_direto", nome: "Pix direto", detalhe: "O estabelecimento confere o pagamento" };

export function criarRecebimentoCompraRapida({ pixDireto, mercadoPago }: { pixDireto: PixDireto; mercadoPago: DependenciasCobrancaMercadoPago | null }, banco: Banco): PixDireto {
  const mercadoPagoPronto = (empresaId: string) => (mercadoPago ? mercadoPagoProntoPara(mercadoPago, empresaId) : Promise.resolve(false));

  async function formasPagamento(empresaId: string): Promise<FormaPagamentoCompraRapida[]> {
    const [mp, pix] = await Promise.all([mercadoPagoPronto(empresaId), pixDireto.empresaRecebe(empresaId)]);
    return [...(mp ? [FORMA_MERCADO_PAGO] : []), ...(pix ? [FORMA_PIX_DIRETO] : [])];
  }

  async function cobrarPeloMercadoPago(pedido: { empresaId: string; pedidoId: string; totalCentavos: number }): Promise<CobrancaPix | null | "recusada"> {
    if (!mercadoPago) return null;
    const resultado = await criarCobrancaMercadoPago(mercadoPago, pedido);
    if (resultado.tipo === "recusada") return "recusada";
    return resultado.tipo === "cobranca" ? cobrancaPixDaLinha(resultado.cobranca) : null;
  }

  return {
    async empresaRecebe(empresaId) {
      return (await pixDireto.empresaRecebe(empresaId)) || (await mercadoPagoPronto(empresaId));
    },
    liberadoPara: (empresaId) => pixDireto.liberadoPara(empresaId),
    formasPagamento,

    async cobranca(pedido) {
      // Já preso ao Pix direto (o Copia e Cola foi entregue ao cliente): continua nele, sempre.
      if (await buscarCobrancaPix(banco, pedido.empresaId, pedido.pedidoId)) return pixDireto.cobranca(pedido);

      let ultima = await ultimaCobrancaDoPedido(banco, pedido.pedidoId);
      if (ultima && mercadoPago) {
        // Em aberto: é este o Pix do pedido. Vencido pelo relógio: confirma no provedor antes de decidir.
        if (ultima.situacao === "criando" || (ultima.situacao === "pendente" && ultima.expiraEm !== null && ultima.expiraEm.getTime() <= Date.now())) {
          ultima = await conciliarCobrancaMercadoPago(mercadoPago, ultima).catch(() => ultima);
        }
        if (ultima?.situacao === "criando" || ultima?.situacao === "pendente") return ultima ? cobrancaPixDaLinha(ultima) : null;
        // Paga: não há o que cobrar (a confirmação já foi ou está a caminho).
        if (ultima?.situacao === "paga") return null;
      } else if (ultima && (ultima.situacao === "criando" || ultima.situacao === "pendente")) {
        // Mercado Pago desligado no servidor com cobrança em aberto: não troca de provedor por baixo.
        return null;
      }

      // Sem cobrança aberta: escolhe o provedor (a anterior, se houve, está comprovadamente encerrada).
      const recusadaAntes = ultima?.situacao === "falhou" && ultima.detalheExterno === "recusada_na_criacao";
      const formas = await formasPagamento(pedido.empresaId);
      const oferecidas = new Set<IdProvedorPagamento>(formas.map((forma) => forma.provedor));
      if (recusadaAntes) oferecidas.delete("mercado_pago");
      const escolhido: IdProvedorPagamento | null =
        pedido.provedorPreferido && oferecidas.has(pedido.provedorPreferido)
          ? pedido.provedorPreferido
          : oferecidas.has("mercado_pago")
            ? "mercado_pago"
            : oferecidas.has("pix_direto")
              ? "pix_direto"
              : null;

      if (escolhido === "mercado_pago") {
        const cobranca = await cobrarPeloMercadoPago(pedido);
        // Recusada na criação = nada existe no Mercado Pago: cair no Pix direto não arrisca pagamento duplo.
        if (cobranca !== "recusada") return cobranca;
        return oferecidas.has("pix_direto") ? pixDireto.cobranca(pedido) : null;
      }
      return escolhido === "pix_direto" ? pixDireto.cobranca(pedido) : null;
    },
  };
}
