import { iniciarRotinaSobDemanda, type RegistroAtividade, type RotinaSobDemanda } from "../../../lib/rotina-sob-demanda.js";
import { conciliarCobrancaMercadoPago, confirmarPedido, type DependenciasCobrancaMercadoPago } from "../casos-de-uso/cobranca-mercado-pago.js";
import { processarNotificacoesVencidas } from "../casos-de-uso/notificacoes-mercado-pago.js";
import { listarCobrancasParaConciliar, listarPagasSemConfirmacao, proximaNotificacaoPendente } from "../repositorios/repositorio-cobrancas-provedor.js";

/*
 * CONCILIAÇÃO SOB DEMANDA dos pagamentos por provedor (`rotina-sob-demanda.ts`: nada de consulta ao banco
 * sem motivo — o Neon dorme). Uma volta:
 * 1. notificações pendentes (as que falharam e as gravadas antes de uma queda da API);
 * 2. cobranças em aberto criadas há menos de 2 h, cada uma consultada no Mercado Pago no máximo a cada
 *    20 s — a rede de segurança se o webhook não vier;
 * 3. recuperação: cobrança PAGA cujo pedido não registrou a confirmação (queda entre as gravações).
 * Sem atividade HTTP, só volta na próxima notificação a retentar. Cobrança em aberto sem ninguém usando
 * o Jaaa: o webhook dela é uma requisição — acorda a rotina.
 */
export const INTERVALO_ROTINA_PAGAMENTOS_MS = 20 * 1000;
const JANELA_CONCILIACAO_MS = 2 * 60 * 60 * 1000;

export async function executarVoltaPagamentos(dependencias: DependenciasCobrancaMercadoPago): Promise<number | null> {
  await processarNotificacoesVencidas(dependencias);
  const abertas = await listarCobrancasParaConciliar(dependencias.banco, { intervaloMs: INTERVALO_ROTINA_PAGAMENTOS_MS, janelaMs: JANELA_CONCILIACAO_MS, limite: 10 });
  for (const cobranca of abertas) {
    await conciliarCobrancaMercadoPago(dependencias, cobranca).catch((erro: unknown) => {
      dependencias.aoAvisar?.("Falha ao conciliar cobrança", { cobrancaId: cobranca.id, erro: erro instanceof Error ? erro.name : "erro" });
    });
  }
  for (const cobranca of await listarPagasSemConfirmacao(dependencias.banco, 10)) await confirmarPedido(dependencias, cobranca);
  const proxima = await proximaNotificacaoPendente(dependencias.banco);
  return proxima ? Math.max(proxima.getTime(), Date.now()) : null;
}

export function iniciarRotinaPagamentos(dependencias: DependenciasCobrancaMercadoPago & { aoFalhar?: (erro: unknown) => void }, atividade?: RegistroAtividade, intervaloMs = INTERVALO_ROTINA_PAGAMENTOS_MS): RotinaSobDemanda {
  return iniciarRotinaSobDemanda({ intervaloMs, atividade, aoFalhar: dependencias.aoFalhar, executar: () => executarVoltaPagamentos(dependencias) });
}
