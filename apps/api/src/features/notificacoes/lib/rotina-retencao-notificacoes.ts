import type { Banco } from "@jaa/banco";
import { aplicarRetencaoGeral } from "../repositorios/repositorio-notificacoes.js";
import { iniciarRotinaSobDemanda, type RegistroAtividade, type RotinaSobDemanda } from "../../../lib/rotina-sob-demanda.js";

/*
 * Retenção da central, periódica — no mesmo padrão das rotinas de visitantes e lembretes: o prazo vive
 * no BANCO (criado_em + 30 dias), a rotina só apaga o que venceu (e o que passou de 20, se algo escapou
 * da retenção feita na gravação). Sem ninguém abrir a central, o vencido sai na próxima volta; a lista e
 * o contador já não mostram vencidas mesmo antes disso.
 */
const INTERVALO_PADRAO_MS = 10 * 60 * 1000;
/*
 * Ritmo (ver `rotina-sob-demanda.ts`): na subida e depois uma volta por dia, com ou sem uso. Nenhum
 * comando torna a retenção urgente — a gravação já mantém as 20 mais recentes de cada destinatário, e a
 * lista e o contador já escondem o vencido. Reagir à atividade fazia a última volta cair até 10 min
 * DEPOIS do último uso (medido: banco acordado de novo depois de poder dormir), e seguir o vencimento de
 * cada aviso acordaria o banco o dia inteiro durante 30 dias.
 */
const VOLTA_SEM_ATIVIDADE_MS = 24 * 60 * 60 * 1000;

export function iniciarRotinaRetencaoNotificacoes(
  dependencias: { banco: Banco; aoFalhar?: (erro: unknown) => void },
  intervaloMs = INTERVALO_PADRAO_MS,
  atividade?: RegistroAtividade,
): RotinaSobDemanda {
  return iniciarRotinaSobDemanda({
    intervaloMs,
    atividade,
    reageAAtividade: false,
    aoFalhar: dependencias.aoFalhar,
    executar: async () => {
      await aplicarRetencaoGeral(dependencias.banco);
      return Date.now() + VOLTA_SEM_ATIVIDADE_MS;
    },
  });
}
