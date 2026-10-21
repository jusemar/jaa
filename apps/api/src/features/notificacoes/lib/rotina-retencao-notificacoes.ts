import type { Banco } from "@jaa/banco";
import { aplicarRetencaoGeral } from "../repositorios/repositorio-notificacoes.js";

/*
 * Retenção da central, periódica — no mesmo padrão das rotinas de visitantes e lembretes: o prazo vive
 * no BANCO (criado_em + 30 dias), a rotina só apaga o que venceu (e o que passou de 20, se algo escapou
 * da retenção feita na gravação). Sem ninguém abrir a central, o vencido sai na próxima volta; a lista e
 * o contador já não mostram vencidas mesmo antes disso.
 */
const INTERVALO_PADRAO_MS = 10 * 60 * 1000;

export function iniciarRotinaRetencaoNotificacoes(dependencias: { banco: Banco; aoFalhar?: (erro: unknown) => void }, intervaloMs = INTERVALO_PADRAO_MS) {
  let rodando = false;

  const executarAgora = async () => {
    if (rodando) return;
    rodando = true;
    try {
      await aplicarRetencaoGeral(dependencias.banco);
    } catch (erro) {
      dependencias.aoFalhar?.(erro);
    } finally {
      rodando = false;
    }
  };

  const temporizador = setInterval(() => void executarAgora(), intervaloMs);
  temporizador.unref?.();

  return {
    executarAgora,
    encerrar() {
      clearInterval(temporizador);
    },
  };
}
