import type { Banco } from "@jaa/banco";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import { processarLembretes, proximoMomentoDeLembrete } from "../casos-de-uso/lembretes-agendamento.js";
import { iniciarRotinaSobDemanda, type RegistroAtividade, type RotinaSobDemanda } from "../../../lib/rotina-sob-demanda.js";

/*
 * Lembretes de agendamento, de minuto em minuto — no mesmo padrão das rotinas de despacho e de
 * visitantes: o "quando" vive no BANCO (início do agendamento + lembretes escolhidos), a rotina só
 * pergunta "o que já está na hora?". Reiniciar a API não perde lembrete (na volta seguinte, o que está
 * na hora sai, e o mais próximo vence o atrasado); várias instâncias não duplicam (chave única).
 */
const INTERVALO_PADRAO_MS = 60 * 1000;

/*
 * Ritmo (ver `rotina-sob-demanda.ts`): sem atividade, a próxima pergunta ao banco é no instante do
 * próximo lembrete conhecido (no máximo 1 intervalo depois dele, como antes); sem lembrete futuro, só
 * depois de um novo comando.
 */
export function iniciarRotinaLembretes(
  dependencias: { banco: Banco; eventosMensagens: CanalEventosMensagens; aoFalhar?: (erro: unknown) => void },
  intervaloMs = INTERVALO_PADRAO_MS,
  atividade?: RegistroAtividade,
): RotinaSobDemanda {
  return iniciarRotinaSobDemanda({
    intervaloMs,
    atividade,
    // Nada se perde na falha: a próxima volta tenta de novo o que ainda estiver na hora.
    aoFalhar: dependencias.aoFalhar,
    executar: async () => {
      const agora = new Date();
      await processarLembretes(dependencias, agora);
      const proximo = await proximoMomentoDeLembrete(dependencias.banco, agora);
      return proximo ? proximo.getTime() : null;
    },
  });
}
