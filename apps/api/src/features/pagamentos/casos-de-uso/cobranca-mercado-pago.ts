import type { Banco } from "@jaa/banco";
import type { CobrancaPix } from "@jaa/contratos";
import { empresaTemCapacidade } from "../../empresas/repositorios/repositorio-tipos-empresa.js";
import { confirmarPagamentoAutomatico } from "../../pedidos/casos-de-uso/compra-rapida.js";
import type { CanalEventosPedidos } from "../../pedidos/lib/eventos-pedidos.js";
import type { Cifragem } from "../lib/cifragem.js";
import { centavosDaOrder, situacaoDaOrder, transicaoPermitida } from "../lib/situacao-order-mercado-pago.js";
import { ErroApiMercadoPago, EXPIRACAO_PIX_ORDER_MS, type OrderMercadoPago } from "../provedores/mercado-pago/cliente-orders-mercado-pago.js";
import { mercadoPagoLiberadoPara, type MercadoPagoNoServidor } from "../provedores/mercado-pago/mercado-pago-no-servidor.js";
import {
  aplicarSituacaoCobranca,
  marcarCobrancaConsultada,
  marcarCobrancaRecusada,
  marcarPagamentoExcedente,
  registrarCobrancaCriada,
  reservarCobranca,
  type CobrancaProvedorRegistro,
} from "../repositorios/repositorio-cobrancas-provedor.js";
import { buscarConexaoProvedor, provedorEstaAtivo } from "../repositorios/repositorio-pagamentos.js";
import { obterAcessoMercadoPago, type AcessoMercadoPago } from "./acesso-mercado-pago.js";

/*
 * COBRANÇA PIX PELO MERCADO PAGO (E4/E5), sempre na conta da EMPRESA (token OAuth dela).
 *
 * Criar: reserva a linha (o id vira a chave de idempotência E a `external_reference`) → cria a order →
 * guarda o Copia e Cola. Repetir a criação (queda de rede, duas abas) usa a MESMA chave: nunca duas
 * orders. Recusa definitiva (4xx): nada existe lá, a reserva é encerrada.
 *
 * Confirmar: SÓ consultando a order na API do Mercado Pago (nunca pelo conteúdo do webhook nem pelo
 * retorno do navegador). Antes de aceitar "pago" confere: referência = esta cobrança, valor = o do
 * pedido, moeda BRL (quando informada), conta recebedora = a conectada (quando informada) e a conexão
 * atual ainda ser a MESMA conta e o mesmo ambiente da cobrança. Divergência nunca confirma.
 */
export interface DependenciasCobrancaMercadoPago {
  banco: Banco;
  cifragem: Cifragem;
  mercadoPago: MercadoPagoNoServidor;
  eventosPedidos: CanalEventosPedidos;
  // Só identificadores e códigos — nunca token, Copia e Cola ou dado do pagador.
  aoAvisar?: (mensagem: string, dados: Record<string, string | number | boolean | null>) => void;
}

// Fora da liberação, o Mercado Pago não existe para a empresa (regra em `mercado-pago-no-servidor.ts`).
export { mercadoPagoLiberadoPara };

/**
 * PRONTO PARA COBRAR AGORA: liberado para a empresa, cobranças novas ligadas, Compra Rápida na
 * empresa, provedor ATIVO na Central e conexão válida deste ambiente. (O e-mail do comprador é de
 * cada pedido: conta verificada ou informado na compra.)
 */
export async function mercadoPagoProntoPara({ banco, mercadoPago }: { banco: Banco; mercadoPago: MercadoPagoNoServidor }, empresaId: string): Promise<boolean> {
  if (!mercadoPagoLiberadoPara(mercadoPago, empresaId) || !mercadoPago.novasCobrancas) return false;
  if (!(await empresaTemCapacidade(banco, empresaId, "compra_rapida"))) return false;
  if (!(await provedorEstaAtivo(banco, empresaId, "mercado_pago"))) return false;
  const conexao = await buscarConexaoProvedor(banco, empresaId, "mercado_pago");
  if (!conexao || conexao.revogadaEm || conexao.modoTeste !== mercadoPago.modoTeste) return false;
  return conexao.expiraEm === null || conexao.expiraEm.getTime() > Date.now() || conexao.refreshTokenCifrado !== null;
}

// Uma chamada com o token da empresa; token recusado (401) → renova uma vez (com trava) e repete.
async function comAcesso<T>(dependencias: DependenciasCobrancaMercadoPago, empresaId: string, acesso: AcessoMercadoPago, chamada: (token: string) => Promise<T>): Promise<T> {
  try {
    return await chamada(acesso.accessToken);
  } catch (erro) {
    if (!(erro instanceof ErroApiMercadoPago) || erro.status !== 401) throw erro;
    const novo = await obterAcessoMercadoPago(dependencias, empresaId, { tokenRecusado: acesso.accessToken });
    if (!novo || novo.accessToken === acesso.accessToken) throw erro;
    return chamada(novo.accessToken);
  }
}

export function cobrancaPixDaLinha(cobranca: CobrancaProvedorRegistro): CobrancaPix | null {
  if (cobranca.situacao !== "pendente" || !cobranca.copiaECola) return null;
  return { copiaECola: cobranca.copiaECola, confirmacaoAutomatica: true, expiraEm: cobranca.expiraEm?.toISOString() ?? null };
}

export type ResultadoCriacaoMercadoPago = { tipo: "cobranca"; cobranca: CobrancaProvedorRegistro } | { tipo: "recusada" } | { tipo: "sem-email" } | { tipo: "indisponivel" };

/**
 * Cria (ou retoma, com a mesma chave) a cobrança do pedido. `existente` = reserva `criando` de uma
 * tentativa anterior que não terminou. Quem chama já decidiu que o pedido é cobrado pelo Mercado Pago.
 * `emailPagador` = e-mail VERDADEIRO do comprador (`payer.email`, obrigatório na Orders API): sem ele,
 * nenhuma cobrança nova (`sem-email`); nunca um endereço genérico no lugar. Vai cifrado na reserva.
 */
export async function criarCobrancaMercadoPago(
  dependencias: DependenciasCobrancaMercadoPago,
  pedido: { empresaId: string; pedidoId: string; totalCentavos: number; emailPagador: string | null },
  existente: CobrancaProvedorRegistro | null = null,
): Promise<ResultadoCriacaoMercadoPago> {
  const { banco, mercadoPago, cifragem } = dependencias;
  if (!mercadoPago.novasCobrancas || !mercadoPagoLiberadoPara(mercadoPago, pedido.empresaId)) return { tipo: "indisponivel" };
  const emailNovo = pedido.emailPagador;
  if (!existente && !emailNovo) return { tipo: "sem-email" };
  const acesso = await obterAcessoMercadoPago(dependencias, pedido.empresaId);
  if (!acesso) return { tipo: "indisponivel" };
  // Retomada: a conta conectada mudou desde a reserva → não cria nada na conta nova com a chave antiga.
  if (existente && (existente.contaExternaId !== acesso.contaExternaId || existente.modoTeste !== acesso.modoTeste)) return { tipo: "indisponivel" };

  let reserva = existente;
  if (!reserva && emailNovo) {
    reserva = await reservarCobranca(banco, {
      empresaId: pedido.empresaId,
      pedidoId: pedido.pedidoId,
      provedor: "mercado_pago",
      contaExternaId: acesso.contaExternaId,
      modoTeste: acesso.modoTeste,
      valorCentavos: pedido.totalCentavos,
      emailPagadorCifrado: cifragem.cifrar(emailNovo),
    });
  }
  if (!reserva) return { tipo: "indisponivel" };
  if (reserva.situacao !== "criando") return { tipo: "cobranca", cobranca: reserva };

  // Retomada usa o e-mail guardado na reserva (o mesmo da primeira tentativa, com a mesma chave).
  const emailPagador = reserva.emailPagadorCifrado ? cifragem.decifrar(reserva.emailPagadorCifrado) : null;
  if (!emailPagador) return { tipo: "indisponivel" };
  let order: OrderMercadoPago;
  try {
    order = await comAcesso(dependencias, pedido.empresaId, acesso, (token) =>
      mercadoPago.orders.criarOrderPix(token, { chaveIdempotencia: reserva.id, referenciaExterna: reserva.id, valorCentavos: reserva.valorCentavos, emailPagador }),
    );
  } catch (erro) {
    if (erro instanceof ErroApiMercadoPago && erro.definitivo) {
      await marcarCobrancaRecusada(banco, reserva.id);
      dependencias.aoAvisar?.("Mercado Pago recusou criar a cobrança", { cobrancaId: reserva.id, status: erro.status });
      return { tipo: "recusada" };
    }
    // Rede, 5xx, 429: a reserva fica `criando` e a próxima leitura repete com a MESMA chave.
    dependencias.aoAvisar?.("Falha ao criar a cobrança no Mercado Pago", { cobrancaId: reserva.id, status: erro instanceof ErroApiMercadoPago ? erro.status : null });
    return { tipo: "indisponivel" };
  }
  if (order.referenciaExterna !== null && order.referenciaExterna !== reserva.id) {
    dependencias.aoAvisar?.("Order do Mercado Pago com referência divergente", { cobrancaId: reserva.id });
    return { tipo: "indisponivel" };
  }
  const criada = await registrarCobrancaCriada(banco, reserva.id, {
    idExterno: order.id,
    copiaECola: order.copiaECola,
    // Prazo pedido ao provedor; a confirmação do vencimento vem sempre dele.
    expiraEm: new Date(Date.now() + EXPIRACAO_PIX_ORDER_MS),
    statusExterno: order.status,
    detalheExterno: order.statusDetalhe,
  });
  return criada ? { tipo: "cobranca", cobranca: criada } : { tipo: "indisponivel" };
}

/*
 * CONCILIA uma cobrança com a verdade do Mercado Pago (webhook, rotina sob demanda, leitura do pedido ou
 * conciliação manual chamam isto). Devolve a linha como ficou.
 */
export async function conciliarCobrancaMercadoPago(dependencias: DependenciasCobrancaMercadoPago, cobranca: CobrancaProvedorRegistro): Promise<CobrancaProvedorRegistro> {
  const { banco } = dependencias;
  if (cobranca.situacao === "criando") {
    const resultado = await criarCobrancaMercadoPago(dependencias, { empresaId: cobranca.empresaId, pedidoId: cobranca.pedidoId, totalCentavos: cobranca.valorCentavos, emailPagador: null }, cobranca);
    return resultado.tipo === "cobranca" ? resultado.cobranca : cobranca;
  }
  if (!cobranca.idExterno) return cobranca;

  const acesso = await obterAcessoMercadoPago(dependencias, cobranca.empresaId);
  // A empresa reconectou OUTRA conta (ou de outro ambiente): esta cobrança não é mais verificável com o
  // token atual. Nunca é confirmada por suposição — fica registrada para conferência.
  if (!acesso || acesso.contaExternaId !== cobranca.contaExternaId || acesso.modoTeste !== cobranca.modoTeste) {
    await marcarCobrancaConsultada(banco, cobranca.id, acesso ? "conta_conectada_mudou" : "sem_acesso");
    return cobranca;
  }
  const idExterno = cobranca.idExterno;
  const order = await comAcesso(dependencias, cobranca.empresaId, acesso, (token) => dependencias.mercadoPago.orders.consultarOrder(token, idExterno));
  return aplicarOrder(dependencias, cobranca, order);
}

/*
 * ENCERRAR A COBRANÇA para o CLIENTE cancelar o pedido (só aguardando pagamento). Ordem segura: primeiro a
 * verdade do provedor (consulta); paga → o pedido é confirmado e NÃO se cancela; pendente → pede o
 * cancelamento da order ao Mercado Pago, e só com ela encerrada lá o pedido pode ser cancelado aqui (depois
 * disso o Pix não é mais pagável). Qualquer dúvida (rede, conta trocada, reserva ainda sendo criada) =
 * `aguarde`: nada é cancelado e o cliente tenta de novo.
 * - `livre`: nenhuma cobrança em aberto no provedor (expirada, cancelada ou recusada);
 * - `paga`: o pagamento entrou (a confirmação do pedido já foi aplicada);
 * - `aguarde`: não deu para garantir agora.
 */
export async function encerrarCobrancaMercadoPago(dependencias: DependenciasCobrancaMercadoPago, cobranca: CobrancaProvedorRegistro): Promise<"livre" | "paga" | "aguarde"> {
  const desfecho = (linha: CobrancaProvedorRegistro) =>
    linha.situacao === "paga" || linha.situacao === "estornada" ? "paga" : linha.situacao === "criando" || linha.situacao === "pendente" ? "aguarde" : "livre";
  // Reserva ainda sem order conhecida: conciliar aqui a CRIARIA. Fica para a rotina; o cliente espera.
  if (cobranca.situacao === "criando" || !cobranca.idExterno) return cobranca.situacao === "criando" ? "aguarde" : desfecho(cobranca);
  if (cobranca.situacao !== "pendente") return desfecho(cobranca);

  let atual = await conciliarCobrancaMercadoPago(dependencias, cobranca).catch(() => cobranca);
  if (atual.situacao !== "pendente" || !atual.idExterno) return desfecho(atual);

  const acesso = await obterAcessoMercadoPago(dependencias, atual.empresaId);
  if (!acesso || acesso.contaExternaId !== atual.contaExternaId || acesso.modoTeste !== atual.modoTeste) return "aguarde";
  const idExterno = atual.idExterno;
  try {
    // Chave estável por cobrança: repetir o cancelamento (dois toques, queda de rede) é o mesmo pedido ao provedor.
    const order = await comAcesso(dependencias, atual.empresaId, acesso, (token) => dependencias.mercadoPago.orders.cancelarOrder(token, idExterno, `cancelar-${atual.id}`));
    atual = await aplicarOrder(dependencias, atual, order);
  } catch (erro) {
    // Recusado (já pago, já encerrado) ou falha: a verdade é a consulta, nunca a suposição.
    dependencias.aoAvisar?.("Cancelamento da order do Mercado Pago não aplicado", { cobrancaId: atual.id, status: erro instanceof ErroApiMercadoPago ? erro.status : null });
    atual = await conciliarCobrancaMercadoPago(dependencias, atual).catch(() => atual);
  }
  return desfecho(atual);
}

async function aplicarOrder(dependencias: DependenciasCobrancaMercadoPago, cobranca: CobrancaProvedorRegistro, order: OrderMercadoPago): Promise<CobrancaProvedorRegistro> {
  const { banco } = dependencias;
  const divergencia =
    order.id !== cobranca.idExterno
      ? "id"
      : order.referenciaExterna !== cobranca.id
        ? "referencia"
        : order.valorTotal === null || centavosDaOrder(order.valorTotal) !== cobranca.valorCentavos
          ? "valor"
          : order.moeda !== null && order.moeda !== "BRL"
            ? "moeda"
            : order.contaRecebedora !== null && order.contaRecebedora !== cobranca.contaExternaId
              ? "conta"
              : null;
  if (divergencia) {
    await marcarCobrancaConsultada(banco, cobranca.id, `divergencia_${divergencia}`);
    dependencias.aoAvisar?.("Order do Mercado Pago divergente: não confirmada", { cobrancaId: cobranca.id, divergencia });
    return cobranca;
  }

  const { situacao, conhecida } = situacaoDaOrder(order.status, order.statusDetalhe);
  if (!conhecida) dependencias.aoAvisar?.("Estado de order desconhecido (mantida pendente)", { cobrancaId: cobranca.id, status: order.status, detalhe: order.statusDetalhe });
  if (!transicaoPermitida(cobranca.situacao, situacao)) {
    await marcarCobrancaConsultada(banco, cobranca.id);
    return cobranca;
  }
  const atualizada = await aplicarSituacaoCobranca(banco, cobranca.id, cobranca.situacao, {
    situacao,
    statusExterno: order.status,
    detalheExterno: order.statusDetalhe,
    idExterno: order.id,
  });
  // Outra consulta aplicou antes (webhook e rotina ao mesmo tempo): nada a repetir.
  if (!atualizada) return cobranca;
  if (situacao === "paga") await confirmarPedido(dependencias, atualizada);
  if (situacao === "estornada" && cobranca.situacao === "paga") {
    dependencias.aoAvisar?.("Pagamento do Mercado Pago estornado", { cobrancaId: cobranca.id, pedidoId: cobranca.pedidoId });
  }
  return atualizada;
}

/*
 * Pagamento comprovado → o pedido. Aguardando: confirma (e o cliente e o balcão veem na hora). Já não
 * esperava este dinheiro (cancelado, concluído ou pago por outra cobrança): PAGAMENTO EXCEDENTE, registrado
 * para a empresa devolver — nunca ignorado, nunca estornado sozinho.
 */
export async function confirmarPedido(dependencias: DependenciasCobrancaMercadoPago, cobranca: CobrancaProvedorRegistro): Promise<void> {
  const resultado = await confirmarPagamentoAutomatico(dependencias, cobranca.empresaId, cobranca.pedidoId);
  if (resultado === "confirmado") return;
  await marcarPagamentoExcedente(dependencias.banco, cobranca.id);
  dependencias.aoAvisar?.("Pagamento recebido com o pedido já encerrado ou pago (excedente)", { cobrancaId: cobranca.id, pedidoId: cobranca.pedidoId });
}
