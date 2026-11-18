import { canalPush, TEXTO_PUSH_NOVA_MENSAGEM, TITULO_PUSH_NOVA_MENSAGEM, type Notificacao } from "@jaa/contratos";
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

export function avisoDeNotificacaoJaa(notificacao: Notificacao, alvo: AlvoPush): Aviso {
  return {
    titulo: notificacao.titulo,
    texto: notificacao.texto,
    dados: { v: 1, evento: "agendamento", identidadeId: alvo.identidadeId, agendamentoId: notificacao.agendamento.id, papel: notificacao.agendamento.papel },
    canal: canalPush("agendamentos", alvo.somAgendamentos),
    comSom: alvo.somAgendamentos,
  };
}
