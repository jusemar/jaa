import type { Banco } from "@jaa/banco";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import { processarLembretes } from "../casos-de-uso/lembretes-agendamento.js";

/*
 * Lembretes de agendamento, de minuto em minuto — no mesmo padrão das rotinas de despacho e de
 * visitantes: o "quando" vive no BANCO (início do agendamento + lembretes escolhidos), a rotina só
 * pergunta "o que já está na hora?". Reiniciar a API não perde lembrete (na volta seguinte, o que está
 * na hora sai, e o mais próximo vence o atrasado); várias instâncias não duplicam (chave única).
 */
const INTERVALO_PADRAO_MS = 60 * 1000;

export function iniciarRotinaLembretes(
  dependencias: { banco: Banco; eventosMensagens: CanalEventosMensagens; aoFalhar?: (erro: unknown) => void },
  intervaloMs = INTERVALO_PADRAO_MS,
) {
  let rodando = false;

  const executarAgora = async () => {
    if (rodando) return;
    rodando = true;
    try {
      await processarLembretes(dependencias);
    } catch (erro) {
      // Nada se perde: a próxima volta tenta de novo o que ainda estiver na hora.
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
