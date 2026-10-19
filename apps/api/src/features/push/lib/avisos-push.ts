import {
  canalPush,
  PREVIA_AUDIO,
  PREVIA_IMAGEM,
  TEXTO_PUSH_NOVA_MENSAGEM,
  TEXTO_PUSH_SUPORTE,
  TITULO_PUSH_SUPORTE,
  type Notificacao,
} from "@jaa/contratos";
import type { NotificacaoNovaMensagem } from "../../mensagens/lib/eventos-mensagens.js";
import type { AlvoPush } from "../repositorios/repositorio-dispositivos-push.js";
import type { MensagemPush } from "./provedor-push.js";

/*
 * O QUE O PUSH DIZ. Nunca o conteúdo da mensagem (passa por Expo e Google): só quem escreveu e o tipo,
 * como o rótulo da lista ("Foto", "Áudio"). Agendamento usa o MESMO texto do sino (`textoNotificacao`).
 * O canal Android sai da categoria e da escolha de som da conta do aparelho (com som ou "sem som").
 */
type Aviso = Omit<MensagemPush, "token">;

function textoDoTipo(tipo: NotificacaoNovaMensagem["tipoMensagem"]): string {
  switch (tipo) {
    case "imagem":
      return PREVIA_IMAGEM;
    case "audio":
      return PREVIA_AUDIO;
    case "pedido":
      return "Novo pedido";
    default:
      return TEXTO_PUSH_NOVA_MENSAGEM;
  }
}

export function avisoDeNovaMensagem(evento: NotificacaoNovaMensagem, alvo: AlvoPush): Aviso {
  const dados = {
    v: 1 as const,
    destino: "conversa" as const,
    identidadeId: alvo.identidadeId,
    conversaId: evento.conversaId,
    outra: { identidadeId: evento.remetente.identidadeId, tipo: evento.remetente.tipo, nomeExibicao: evento.remetente.nomeExibicao, nomeUsuario: evento.remetente.nomeUsuario },
  };
  // Atendimento do SUPORTE: o aviso é do Suporte, no aparelho de quem o opera (o cliente nunca vê quem é).
  const som = { canal: canalPush("mensagens", alvo.somMensagens), comSom: alvo.somMensagens };
  if (alvo.oficial === "suporte") return { titulo: TITULO_PUSH_SUPORTE, texto: TEXTO_PUSH_SUPORTE, dados, ...som };
  // Para uma EMPRESA que a conta opera, o título diz qual: o mesmo aparelho recebe por várias identidades.
  const titulo = alvo.tipoIdentidade === "empresarial" ? `${evento.remetente.nomeExibicao} · ${alvo.nomeExibicao}` : evento.remetente.nomeExibicao;
  return { titulo, texto: textoDoTipo(evento.tipoMensagem), dados, ...som };
}

export function avisoDeNotificacaoJaa(notificacao: Notificacao, alvo: AlvoPush): Aviso {
  return {
    titulo: notificacao.titulo,
    texto: notificacao.texto,
    dados: { v: 1, destino: "agendamento", identidadeId: alvo.identidadeId, agendamentoId: notificacao.agendamento.id, papel: notificacao.agendamento.papel },
    canal: canalPush("agendamentos", alvo.somAgendamentos),
    comSom: alvo.somAgendamentos,
  };
}
