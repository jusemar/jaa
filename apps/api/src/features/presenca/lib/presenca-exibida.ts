import type { ConfiguracaoAtendimento } from "../repositorios/repositorio-disponibilidade-atendimento.js";
import { atendimentoDisponivel } from "./disponibilidade-atendimento.js";
import type { RegistroPresenca } from "./registro-presenca.js";

// O horário muda de minuto em minuto: a reavaliação é só em memória (nenhuma consulta ao banco).
export const INTERVALO_REAVALIACAO_MS = 60_000;

export type OuvintePresencaExibida = (mudanca: { identidadeId: string; online: boolean }) => void;

/**
 * O "online" que os OUTROS veem = presença da conexão OU disponibilidade para atendimento.
 *
 * Só identidades OBSERVADAS (alguém com a conversa aberta, decidido por `observadas()`) entram aqui: a
 * configuração delas é lida do banco ao observar (`carregar`, junto da autorização que já consulta o
 * banco) e fica em memória enquanto houver quem observe. Quem anuncia é este módulo: avisa só quando o
 * valor EXIBIDO muda — a conexão cair com a empresa ainda em atendimento não gera "offline", e o
 * horário abrir/fechar gera o evento no minuto em que acontece.
 */
export function criarPresencaExibida({
  presenca,
  buscarConfiguracoes,
  observadas,
  aoFalhar,
  agora = () => new Date(),
  intervaloMs = INTERVALO_REAVALIACAO_MS,
}: {
  presenca: RegistroPresenca;
  buscarConfiguracoes: (identidadeIds: readonly string[]) => Promise<Map<string, ConfiguracaoAtendimento>>;
  observadas: () => Iterable<string>;
  aoFalhar: (erro: unknown) => void;
  agora?: () => Date;
  intervaloMs?: number;
}) {
  // null = identidade sem atendimento (pessoa): vale só a conexão.
  const configuracoes = new Map<string, ConfiguracaoAtendimento | null>();
  const anunciados = new Map<string, boolean>();
  const ouvintes = new Set<OuvintePresencaExibida>();

  function estaOnline(identidadeId: string): boolean {
    if (presenca.estaOnline(identidadeId)) return true;
    const configuracao = configuracoes.get(identidadeId);
    return configuracao ? atendimentoDisponivel(configuracao, agora()) : false;
  }

  function anunciarSeMudou(identidadeId: string) {
    const online = estaOnline(identidadeId);
    const anterior = anunciados.get(identidadeId);
    anunciados.set(identidadeId, online);
    if (anterior === undefined || anterior === online) return;
    for (const ouvinte of ouvintes) {
      try {
        ouvinte({ identidadeId, online });
      } catch {
        // Falha na entrega realtime não corrompe o estado anunciado.
      }
    }
  }

  function reavaliar() {
    const vigentes = new Set(observadas());
    for (const identidadeId of [...anunciados.keys(), ...configuracoes.keys()]) {
      if (vigentes.has(identidadeId)) continue;
      anunciados.delete(identidadeId);
      configuracoes.delete(identidadeId);
    }
    for (const identidadeId of vigentes) anunciarSeMudou(identidadeId);
  }

  // A conexão mudou: só importa para quem é observado (sem observador, ninguém recebe o evento).
  const cancelarPresenca = presenca.inscrever(({ identidadeId }) => {
    for (const observada of observadas()) {
      if (observada === identidadeId) {
        anunciarSeMudou(identidadeId);
        return;
      }
    }
  });

  const relogio = setInterval(() => {
    try {
      reavaliar();
    } catch (erro) {
      aoFalhar(erro);
    }
  }, intervaloMs);
  relogio.unref();

  return {
    estaOnline,
    /**
     * Lê (de novo) a configuração das identidades que passam a ser observadas. Relida a cada observação:
     * horário salvo ou aparelho que saiu da conta valem na próxima vez que alguém abrir a conversa.
     */
    async carregar(identidadeIds: readonly string[]): Promise<void> {
      if (identidadeIds.length === 0) return;
      const encontradas = await buscarConfiguracoes(identidadeIds);
      for (const identidadeId of identidadeIds) {
        configuracoes.set(identidadeId, encontradas.get(identidadeId) ?? null);
        // Primeira vez: só registra. Já anunciada e mudou com a releitura: avisa quem já observava.
        anunciarSeMudou(identidadeId);
      }
    },
    inscrever(ouvinte: OuvintePresencaExibida): () => void {
      ouvintes.add(ouvinte);
      return () => {
        ouvintes.delete(ouvinte);
      };
    },
    reavaliar,
    encerrar() {
      cancelarPresenca();
      clearInterval(relogio);
      configuracoes.clear();
      anunciados.clear();
      ouvintes.clear();
    },
  };
}

export type PresencaExibida = ReturnType<typeof criarPresencaExibida>;
