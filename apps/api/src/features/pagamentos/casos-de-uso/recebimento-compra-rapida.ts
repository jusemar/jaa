import type { Banco } from "@jaa/banco";
import type { CobrancaPix, IdProvedorPagamento } from "@jaa/contratos";
import type { PixDireto } from "../../pedidos/lib/pix-direto.js";
import { buscarCobrancaPix } from "../../pix/repositorios/repositorio-pix.js";
import { emailVerdadeiroDoClienteDoPedido, emailVerdadeiroDoUsuario, ultimaCobrancaDoPedido } from "../repositorios/repositorio-cobrancas-provedor.js";
import { cobrancaPixDaLinha, conciliarCobrancaMercadoPago, criarCobrancaMercadoPago, encerrarCobrancaMercadoPago, mercadoPagoProntoPara, type DependenciasCobrancaMercadoPago } from "./cobranca-mercado-pago.js";

/*
 * RECEBIMENTO DA COMPRA RÁPIDA pela Central de Pagamentos: a fronteira `PixDireto` que a Compra Rápida e
 * o Autoatendimento já usam, agora juntando os provedores (docs/pagamentos.md, E5).
 *
 * - ABERTA ao público quando ALGUM provedor está pronto (Pix direto com chave, liberado e ativo; ou Mercado
 *   Pago liberado, conectado, ativo e com cobranças ligadas). Desativar o Pix direto não fecha a Compra
 *   Rápida se o Mercado Pago estiver pronto, e vice-versa. Nenhum pronto: fechada (nada de pedido sem
 *   como pagar).
 * - O SERVIDOR ESCOLHE O PROVEDOR (o cliente só toca "Pagar"): primeiro um provedor AUTOMÁTICO pronto
 *   (hoje o Mercado Pago, que confirma sozinho); o Pix direto só quando nenhum automático está pronto e
 *   ele próprio está configurado e ATIVO (desativado pela empresa, nunca é usado).
 * - UM PROVEDOR POR PEDIDO: a primeira cobrança decide. Depois o pedido fica preso a ele: Pix direto emitido nunca vira
 *   Mercado Pago; cobrança do Mercado Pago em aberto nunca vira Pix direto. Só troca quando a anterior
 *   está comprovadamente ENCERRADA (expirada/cancelada no provedor, ou recusada na criação): nunca há
 *   dois Pix pagáveis para o mesmo pedido.
 * - E-MAIL DO COMPRADOR (`payer.email`, obrigatório na Orders API): o verdadeiro — o verificado da conta
 *   ou, sem ele, o informado na compra (a API pede com EMAIL_PAGADOR_NECESSARIO antes de criar o pedido).
 *   Nunca um endereço genérico. A falta de e-mail não rebaixa a compra para o Pix direto: o e-mail é
 *   pedido. O Pix direto nunca pede e-mail.
 */

// Ordem de preferência: os AUTOMÁTICOS primeiro (confirmam sozinhos); o Pix direto por último. Um
// provedor automático novo entra no início da lista, sem tocar na tela do cliente.
const ORDEM_PREFERENCIA: readonly IdProvedorPagamento[] = ["mercado_pago", "pix_direto"];

export function escolherProvedor(prontos: ReadonlySet<IdProvedorPagamento>): IdProvedorPagamento | null {
  return ORDEM_PREFERENCIA.find((provedor) => prontos.has(provedor)) ?? null;
}

export function criarRecebimentoCompraRapida({ pixDireto, mercadoPago }: { pixDireto: PixDireto; mercadoPago: DependenciasCobrancaMercadoPago | null }, banco: Banco): PixDireto {
  const mercadoPagoPronto = (empresaId: string) => (mercadoPago ? mercadoPagoProntoPara(mercadoPago, empresaId) : Promise.resolve(false));

  // `pixDireto.empresaRecebe` já exige chave configurada, liberação E ativação na Central.
  async function provedoresProntos(empresaId: string): Promise<Set<IdProvedorPagamento>> {
    const [mp, pix] = await Promise.all([mercadoPagoPronto(empresaId), pixDireto.empresaRecebe(empresaId)]);
    return new Set<IdProvedorPagamento>([...(mp ? (["mercado_pago"] as const) : []), ...(pix ? (["pix_direto"] as const) : [])]);
  }

  async function cobrarPeloMercadoPago(pedido: { empresaId: string; pedidoId: string; totalCentavos: number; emailPagador: string | null }): Promise<CobrancaPix | null | "recusada"> {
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

    async exigeEmailPagador({ empresaId, usuarioId, emailPagador }) {
      if (emailPagador) return false;
      if (escolherProvedor(await provedoresProntos(empresaId)) !== "mercado_pago") return false;
      return (await emailVerdadeiroDoUsuario(banco, usuarioId)) === null;
    },

    // Pix direto (estático) não tem cobrança externa a encerrar; a do Mercado Pago, se houver, é encerrada lá antes.
    async encerrarCobranca({ pedidoId }) {
      const ultima = await ultimaCobrancaDoPedido(banco, pedidoId);
      if (!ultima) return "livre";
      if (mercadoPago) return encerrarCobrancaMercadoPago(mercadoPago, ultima);
      // Mercado Pago desligado no servidor: sem como consultar, cobrança em aberto (ou paga) nunca é cancelada às cegas.
      return ultima.situacao === "paga" || ultima.situacao === "estornada" ? "paga" : ultima.situacao === "criando" || ultima.situacao === "pendente" ? "aguarde" : "livre";
    },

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
      const prontos = await provedoresProntos(pedido.empresaId);
      if (recusadaAntes) prontos.delete("mercado_pago");
      // E-mail verdadeiro: o da conta (verificado), o informado agora, ou o guardado (cifrado) na cobrança
      // anterior deste pedido — o Pix que expirou é refeito para o mesmo comprador sem perguntar de novo.
      let emailPagador: Promise<string | null> | null = null;
      const obterEmail = () =>
        (emailPagador ??= (async () =>
          (await emailVerdadeiroDoClienteDoPedido(banco, pedido.pedidoId)) ??
          pedido.emailPagador ??
          (ultima?.emailPagadorCifrado && mercadoPago ? mercadoPago.cifragem.decifrar(ultima.emailPagadorCifrado) : null))());
      const escolhido = escolherProvedor(prontos);

      if (escolhido === "mercado_pago") {
        const cobranca = await cobrarPeloMercadoPago({ ...pedido, emailPagador: await obterEmail() });
        // Recusada na criação = nada existe no Mercado Pago: cair no Pix direto não arrisca pagamento duplo.
        if (cobranca !== "recusada") return cobranca;
        return prontos.has("pix_direto") ? pixDireto.cobranca(pedido) : null;
      }
      return escolhido === "pix_direto" ? pixDireto.cobranca(pedido) : null;
    },
  };
}
