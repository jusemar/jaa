/*
 * ROTINAS PERIÓDICAS QUE DEIXAM O BANCO DORMIR.
 *
 * Em produção o PostgreSQL (Neon) só suspende depois de alguns minutos SEM NENHUMA consulta. Rotinas que
 * perguntam "o que venceu?" a cada 15 s ou 60 s mantinham o banco acordado 24 h por dia, mesmo sem
 * ninguém usando o Jaaa — e o plano mede o tempo acordado.
 *
 * O prazo de tudo continua no BANCO; o que muda é QUANDO a rotina pergunta. Uma volta só roda se:
 * - houve ATIVIDADE (resposta HTTP de comando ou leitura) desde o início da volta anterior — o banco já
 *   está acordado e qualquer comando pode ter criado trabalho novo; ou
 * - chegou o momento que a própria volta anterior informou (`proximaVolta`): o próximo vencimento
 *   conhecido no banco. `null` = nada vence sozinho: só um novo comando pode criar trabalho.
 *
 * Isso vale porque a API roda em UMA instância (CLAUDE.md, seção 3) e todo estado que gera trabalho
 * para as rotinas nasce de um comando HTTP desta instância. Com várias instâncias, cada uma só veria a
 * própria atividade — aí a regra precisa ser revista.
 *
 * Falha numa volta não perde nada (o prazo continua no banco). O que muda é quando tentar de novo:
 * - banco INALCANÇÁVEL (rede, banco fora, Neon sem cota): no intervalo normal. Nada roda no banco, então
 *   insistir não gasta computação — e é o que faz um lembrete sair logo que o banco volta, dentro da
 *   tolerância dele, em vez de esperar um backoff longo e perder a janela. O log registra só a 1ª, 2ª,
 *   4ª, 8ª… falha seguida, para uma queda longa não lotar o log;
 * - consulta com ERRO e o banco respondendo (bug): sem atividade, espera cada vez mais (1, 2, 4…
 *   intervalos, até ESPERA_MAXIMA_APOS_FALHA_MS) — repetir a cada intervalo manteria o Neon acordado
 *   para sempre. Com atividade, tenta no intervalo normal (o banco já está acordado servindo alguém).
 */

import { ehBancoInalcancavel } from "./erro-seguro.js";


export const ESPERA_MAXIMA_APOS_FALHA_MS = 15 * 60 * 1000;

/** Momento (epoch ms) em que a rotina precisa rodar de novo mesmo sem atividade; `null` = só com atividade. */
export type ProximaVolta = number | null;

export interface RegistroAtividade {
  registrar(): void;
  ultimaEm(): number;
}

export function criarRegistroAtividade(agora: () => number = Date.now): RegistroAtividade {
  // Começa "agora": a primeira volta de cada rotina, logo na subida, roda de qualquer jeito.
  let ultima = agora();
  return {
    registrar() {
      ultima = agora();
    },
    ultimaEm: () => ultima,
  };
}

export interface RotinaSobDemanda {
  /** Executa uma volta agora, sem olhar atividade nem prazo (subida da API e testes). */
  executarAgora(): Promise<void>;
  encerrar(): void;
}

export function iniciarRotinaSobDemanda({
  intervaloMs,
  atividade,
  executar,
  aoFalhar,
  reageAAtividade = true,
  agora = Date.now,
}: {
  intervaloMs: number;
  /*
   * `false`: a atividade HTTP não dispara volta — só a subida e `proximaVolta`. Para rotina que nenhum
   * comando torna urgente (retenção): reagir à atividade faria a última volta cair até 1 intervalo
   * DEPOIS do último uso e acordar o banco de novo depois que ele já podia ter dormido.
   */
  reageAAtividade?: boolean;
  // Sem registro (testes, uso isolado): a rotina roda em todo intervalo, como antes.
  atividade?: RegistroAtividade;
  executar: () => Promise<ProximaVolta>;
  aoFalhar?: (erro: unknown) => void;
  agora?: () => number;
}): RotinaSobDemanda {
  let rodando = false;
  let inicioDaUltimaVolta = Number.NEGATIVE_INFINITY;
  let proximaVolta: ProximaVolta = 0;
  let falhasSeguidas = 0;

  const executarAgora = async () => {
    // Uma volta por vez: se a anterior demorou, não empilhamos processamento concorrente.
    if (rodando) return;
    rodando = true;
    inicioDaUltimaVolta = agora();
    try {
      proximaVolta = await executar();
      falhasSeguidas = 0;
    } catch (erro) {
      falhasSeguidas += 1;
      const inalcancavel = ehBancoInalcancavel(erro);
      const espera = inalcancavel ? intervaloMs : Math.min(intervaloMs * 2 ** (falhasSeguidas - 1), Math.max(intervaloMs, ESPERA_MAXIMA_APOS_FALHA_MS));
      // `- 1`: a volta roda no primeiro tique em que a espera já passou (não um intervalo depois).
      proximaVolta = inicioDaUltimaVolta + espera - 1;
      // Potência de 2 (1, 2, 4, 8…): queda longa aparece no log sem uma linha por intervalo.
      const registrar = !inalcancavel || (falhasSeguidas & (falhasSeguidas - 1)) === 0;
      if (registrar) aoFalhar?.(erro);
    } finally {
      rodando = false;
    }
  };

  const talvezExecutar = () => {
    if (atividade) {
      // `>=`: atividade registrada durante a volta anterior também conta (o comando pode ter commitado depois da leitura).
      const houveAtividade = reageAAtividade && atividade.ultimaEm() >= inicioDaUltimaVolta;
      const venceu = proximaVolta !== null && agora() >= proximaVolta;
      if (!houveAtividade && !venceu) return;
    }
    void executarAgora();
  };

  const temporizador = setInterval(talvezExecutar, intervaloMs);
  // Não segura o processo aberto: é trabalho de manutenção, não a razão de a API existir.
  temporizador.unref?.();

  return {
    executarAgora,
    encerrar() {
      clearInterval(temporizador);
    },
  };
}
