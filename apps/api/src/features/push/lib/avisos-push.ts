import { canalPush, TEXTO_PUSH_NOVA_MENSAGEM, TITULO_PUSH_NOVA_MENSAGEM, type DadosPush, type Notificacao } from "@jaa/contratos";
import type { NotificacaoNovaMensagem } from "../../mensagens/lib/eventos-mensagens.js";
import type { AlvoPush } from "../repositorios/repositorio-dispositivos-push.js";
import type { MensagemPush } from "./provedor-push.js";

/*
 * O QUE O PUSH DIZ. Mensagem: texto FIXO — nunca o conteúdo nem o autor (passa por Expo e Google), e o
 * `data` é exatamente o formato que os APKs instalados conhecem (`dadosPushSchema`). Agendamento: o
 * MESMO texto do sino (`textoNotificacao`). O canal Android sai da categoria e da escolha de som da
 * conta do aparelho (com som ou "sem som").
 */
type Aviso = Omit<MensagemPush, "token">;

export function avisoDeNovaMensagem(evento: NotificacaoNovaMensagem, alvo: AlvoPush): Aviso {
  return {
    titulo: TITULO_PUSH_NOVA_MENSAGEM,
    texto: TEXTO_PUSH_NOVA_MENSAGEM,
    dados: { v: 1, evento: "nova-mensagem", identidadeId: alvo.identidadeId, conversaId: evento.conversaId },
    canal: canalPush("mensagens", alvo.somMensagens),
    comSom: alvo.somMensagens,
  };
}

/*
 * Para onde o toque leva. "agendamento" é o formato que o APK 0.7.0 conhece; o lado da EMPRESA e os avisos de
 * VÍNCULO (0072) usam eventos novos, que o app antigo ignora em vez de abrir o lugar errado.
 */
function dadosDoToque(notificacao: Notificacao, identidadeId: string): DadosPush {
  if (notificacao.fila) return { v: 1, evento: "fila", identidadeId, filaId: notificacao.fila.id };
  if (notificacao.vinculo) return { v: 1, evento: "vinculo", identidadeId, vinculoId: notificacao.vinculo.id, lado: notificacao.vinculo.lado };
  if (!notificacao.agendamento) throw new Error("Aviso sem destino.");
  if (notificacao.agendamento.papel === "empresa") return { v: 1, evento: "agendamento-equipe", identidadeId, agendamentoId: notificacao.agendamento.id };
  return { v: 1, evento: "agendamento", identidadeId, agendamentoId: notificacao.agendamento.id, papel: notificacao.agendamento.papel };
}

export function avisoDeNotificacaoJaa(notificacao: Notificacao, alvo: AlvoPush): Aviso {
  return {
    titulo: notificacao.titulo,
    texto: notificacao.texto,
    dados: dadosDoToque(notificacao, alvo.identidadeId),
    canal: canalPush("agendamentos", alvo.somAgendamentos),
    comSom: alvo.somAgendamentos,
  };
}
