import type { Banco } from "@jaa/banco";
import { serializarNotificacao } from "../../notificacoes/casos-de-uso/notificacoes.js";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import { buscarAlvosPush, invalidarTokensPush, type AlvoPush } from "../repositorios/repositorio-dispositivos-push.js";
import { avisoDeNotificacaoJaa, avisoDeNovaMensagem } from "./avisos-push.js";
import { ERRO_DISPOSITIVO_NAO_REGISTRADO, type MensagemPush, type ProvedorPush } from "./provedor-push.js";

// O Expo recomenda consultar o recibo ~15 min depois do envio (antes disso ele pode não existir).
const ESPERA_RECIBOS_MS = 15 * 60_000;
// Memória limitada: o que excede é descartado (o pior caso é não invalidar um token AGORA; o próximo envio a ele avisa).
const MAXIMO_RECIBOS_PENDENTES = 10_000;
// Janela da trava contra o mesmo fato chegar duas vezes ao mesmo aparelho (republicação, retry).
const JANELA_DEDUPLICACAO_MS = 60 * 60_000;

interface Fato {
  // Identifica o fato: "mensagem:<id>" ou "notificacao:<id>".
  chave: string;
  identidadeIds: readonly string[];
  // Conta que causou o fato: não recebe push dele em aparelho nenhum.
  autorUsuarioId: string | null;
  montar: (alvo: AlvoPush) => Omit<MensagemPush, "token">;
}

/**
 * PUSH — assinante dos fatos que o Jaaa JÁ decidiu avisar (nenhuma regra nova aqui):
 * - `notificacao-nova-mensagem`: o notificador já tirou o remetente e o card de agendamento;
 * - `notificacao-jaa`: avisos de agendamento e lembretes, gravados uma vez por ocorrência.
 *
 * Para cada fato: identidade destinatária → contas que podem operá-la → dispositivos válidos; no
 * máximo UM push por dispositivo (mesmo que a conta alcance o fato por mais de uma identidade).
 * Roda depois do commit e fora da transação: falhar aqui só perde o push, nunca desfaz o fato.
 * Sem novas tentativas: o fato continua no app (lista, não lidas, sino) para quando ele abrir.
 */
export function criarServicoPush({
  banco,
  eventosMensagens,
  provedor,
  aoFalhar,
  agora = () => Date.now(),
  intervaloRecibosMs = ESPERA_RECIBOS_MS,
}: {
  banco: Banco;
  eventosMensagens: CanalEventosMensagens;
  provedor: ProvedorPush;
  aoFalhar: (erro: unknown) => void;
  agora?: () => number;
  intervaloRecibosMs?: number;
}) {
  const emAndamento = new Set<Promise<void>>();
  const enviados = new Map<string, number>();
  let recibosPendentes: { id: string; token: string; enviadoEm: number }[] = [];

  function jaEnviado(chave: string): boolean {
    const momento = agora();
    for (const [enviado, em] of enviados) {
      if (momento - em <= JANELA_DEDUPLICACAO_MS) break;
      enviados.delete(enviado);
    }
    if (enviados.has(chave)) return true;
    enviados.set(chave, momento);
    return false;
  }

  async function processar(fato: Fato): Promise<void> {
    const alvos = await buscarAlvosPush(banco, fato.identidadeIds);
    const porDispositivo = new Map<string, AlvoPush>();
    for (const alvo of alvos) {
      if (alvo.usuarioId === fato.autorUsuarioId || porDispositivo.has(alvo.dispositivoId)) continue;
      porDispositivo.set(alvo.dispositivoId, alvo);
    }
    const escolhidos = [...porDispositivo.values()].filter((alvo) => !jaEnviado(`${fato.chave}:${alvo.dispositivoId}`));
    if (escolhidos.length === 0) return;

    const mensagens = escolhidos.map((alvo) => ({ token: alvo.token, ...fato.montar(alvo) }));
    const tickets = await provedor.enviar(mensagens);
    const invalidos: string[] = [];
    tickets.forEach((ticket, indice) => {
      const token = mensagens[indice]?.token;
      if (!token) return;
      if (ticket.status === "ok") recibosPendentes.push({ id: ticket.id, token, enviadoEm: agora() });
      else if (ticket.erro === ERRO_DISPOSITIVO_NAO_REGISTRADO) invalidos.push(token);
    });
    if (recibosPendentes.length > MAXIMO_RECIBOS_PENDENTES) recibosPendentes = recibosPendentes.slice(-MAXIMO_RECIBOS_PENDENTES);
    await invalidarTokensPush(banco, invalidos);
  }

  function executar(fato: Fato) {
    const execucao = processar(fato).catch(aoFalhar);
    emAndamento.add(execucao);
    void execucao.finally(() => emAndamento.delete(execucao));
  }

  const cancelar = eventosMensagens.inscrever((evento) => {
    if (evento.tipo === "notificacao-nova-mensagem") {
      executar({
        chave: `mensagem:${evento.mensagemId}`,
        identidadeIds: evento.destinatariosIdentidadeIds,
        autorUsuarioId: evento.operadorUsuarioId,
        montar: (alvo) => avisoDeNovaMensagem(evento, alvo),
      });
    } else if (evento.tipo === "notificacao-jaa") {
      const notificacao = serializarNotificacao(evento.notificacao);
      executar({
        chave: `notificacao:${notificacao.id}`,
        identidadeIds: [evento.notificacao.identidadeId],
        autorUsuarioId: null,
        montar: (alvo) => avisoDeNotificacaoJaa(notificacao, alvo),
      });
    }
  });

  /** Recibos de envios com mais de 15 min: token morto (`DeviceNotRegistered`) deixa de receber. Uma consulta só por envio. */
  async function verificarRecibos(): Promise<void> {
    const limite = agora() - ESPERA_RECIBOS_MS;
    const prontos = recibosPendentes.filter((pendente) => pendente.enviadoEm <= limite);
    if (prontos.length === 0) return;
    recibosPendentes = recibosPendentes.filter((pendente) => pendente.enviadoEm > limite);
    try {
      const recibos = await provedor.consultarRecibos(prontos.map((pendente) => pendente.id));
      const invalidos = prontos.filter((pendente) => {
        const recibo = recibos.get(pendente.id);
        return recibo?.status === "erro" && recibo.erro === ERRO_DISPOSITIVO_NAO_REGISTRADO;
      });
      await invalidarTokensPush(
        banco,
        invalidos.map((pendente) => pendente.token),
      );
    } catch (erro) {
      aoFalhar(erro);
    }
  }

  const relogio = setInterval(() => void verificarRecibos(), intervaloRecibosMs);
  relogio.unref();

  // Espera os envios em curso (testes e encerramento).
  async function ocioso() {
    while (emAndamento.size > 0) await Promise.all([...emAndamento]);
  }

  return {
    verificarRecibos,
    ocioso,
    async encerrar() {
      cancelar();
      clearInterval(relogio);
      await ocioso();
    },
  };
}
