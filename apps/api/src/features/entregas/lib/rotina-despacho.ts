import { processarFormacoesVencidas, publicarDespacho, type DependenciasDespacho } from "../casos-de-uso/despacho-automatico.js";
import { consultarOperacaoViva, listarEmpresasComSaidaPendente } from "../repositorios/repositorio-despacho.js";
import { iniciarRotinaSobDemanda, type RegistroAtividade } from "../../../lib/rotina-sob-demanda.js";
import { despacharPendentes } from "../casos-de-uso/despacho-automatico.js";
import { expirarPresencasEPublicar } from "./publicar-operacao.js";

/**
 * FECHAMENTO POR TEMPO, do lado do SERVIDOR.
 *
 * O prazo de cada formação está PERSISTIDO no banco, então esta rotina não é a dona do tempo: ela só
 * pergunta, de tempos em tempos, "o que já venceu?". Consequências disso, todas intencionais:
 * - nada depende do navegador do gestor, de `setTimeout` na tela ou de alguém dar F5;
 * - reiniciar a API não perde vencimento nenhum: na primeira volta, o que passou do prazo é fechado;
 * - não foi preciso introduzir fila, worker ou agendador externo nesta etapa (seção 22 do CLAUDE.md).
 *
 * Com várias instâncias da API, cada uma roda a rotina; a trava por empresa dentro da transação de
 * despacho garante que só uma atribua cada saída.
 */
const INTERVALO_PADRAO_MS = 15_000;

export interface RotinaDespacho {
  // Executa uma volta agora (usada no start e pelos testes, sem esperar o intervalo).
  executarAgora(): Promise<void>;
  encerrar(): void;
}

/*
 * Ritmo (ver `rotina-sob-demanda.ts`): com alguém na base, a volta segue a cada 15 s (a presença vence
 * pelo relógio); com formação aberta e ninguém na base, a próxima volta é no prazo dela; sem nada disso,
 * a rotina só volta a perguntar depois de um novo comando — o banco pode dormir.
 */
export function iniciarRotinaDespacho(
  dependencias: DependenciasDespacho & { aoFalhar?: (erro: unknown) => void },
  intervaloMs = INTERVALO_PADRAO_MS,
  atividade?: RegistroAtividade,
): RotinaDespacho {
  return iniciarRotinaSobDemanda({
    intervaloMs,
    atividade,
    aoFalhar: dependencias.aoFalhar,
    // Falha aqui não perde nada: o prazo continua no banco e a próxima volta tenta de novo.
    executar: async () => {
      // Antes de despachar: quem parou de confirmar a localização sai da fila (e todos são avisados).
      await expirarPresencasEPublicar(dependencias).catch(() => undefined);
      const fechadas = await processarFormacoesVencidas(dependencias);
      // Saídas que já estavam esperando alguém: um entregador pode ter ficado elegível no intervalo.
      for (const empresaId of await listarEmpresasComSaidaPendente(dependencias.banco)) {
        const despachadas = await despacharPendentes(dependencias, empresaId);
        if (despachadas.length > 0 || fechadas.length > 0) await publicarDespacho(dependencias, empresaId);
      }
      const viva = await consultarOperacaoViva(dependencias.banco);
      if (viva.alguemNaBase) return 0;
      return viva.proximoPrazoFormacao ? viva.proximoPrazoFormacao.getTime() : null;
    },
  });
}
