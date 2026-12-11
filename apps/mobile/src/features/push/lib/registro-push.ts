import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Linking, Platform } from "react-native";
import { Cores } from "@/constants/theme";
import { requisitarApi } from "@/lib/api";
import { gerarIdCliente } from "@/lib/id-cliente";
import { obterClienteRealtime } from "@/lib/realtime/cliente-realtime";
import { criarRegistradorPush, removerInstalacaoDaConta, type RegistradorPush } from "./registrador-push";
import { apresentacaoEmPrimeiroPlano, canaisAndroid, type EstadoCanal, type SituacaoPermissao } from "./regras-push";

/*
 * PUSH no aparelho: canais, permissão e o registro DESTA instalação na conta da sessão. Nenhuma regra de
 * quem recebe o quê mora aqui — o servidor decide; o app só diz "este aparelho, este token".
 * O token nunca vai para log.
 */

const CHAVE_INSTALACAO = "jaa.push.instalacao";
const sem = { parse: () => undefined };

/*
 * Id ESTÁVEL desta instalação (some ao desinstalar). UUID local, sem nenhum identificador do aparelho;
 * não depende da conta (trocar de conta no aparelho transfere a mesma instalação). Não é segredo nem dá
 * acesso a nada: só diz ao servidor qual linha atualizar — e remover exige a sessão da conta dona. O
 * gerador é o mesmo do `idCliente` (o React Native não tem `crypto.randomUUID`).
 */
async function instalacaoId(): Promise<string> {
  const guardado = await SecureStore.getItemAsync(CHAVE_INSTALACAO);
  if (guardado) return guardado;
  const novo = gerarIdCliente();
  await SecureStore.setItemAsync(CHAVE_INSTALACAO, novo);
  return novo;
}

/*
 * Identidade ATIVA no app (a da conexão realtime), informada pelo `ProvedorPush`. Com o app aberto, só o
 * push dela já foi avisado pelo realtime; o de outra identidade operada aparece com som
 * (ver `apresentacaoEmPrimeiroPlano`).
 */
let identidadeAtivaId: string | null = null;
export function definirIdentidadeAtivaDoPush(identidadeId: string | null): void {
  identidadeAtivaId = identidadeId;
}

Notifications.setNotificationHandler({
  handleNotification: async (notificacao) =>
    apresentacaoEmPrimeiroPlano(notificacao.request.content.data, identidadeAtivaId, obterClienteRealtime().connected),
});

/**
 * Canais do Android, criados ANTES de pedir a permissão (no Android 13+ o diálogo só aparece quando o
 * app já tem um canal). A pessoa pode silenciar Agendamentos sem perder Mensagens, e vice-versa.
 *
 * Os QUATRO existem em todo aparelho (com som e "sem som" de cada categoria), porque o servidor escolhe
 * o canal pela preferência da conta — que pode ter mudado em outro aparelho. Criar de novo um canal que
 * já existe não duplica nem muda som/importância (o Android só aceita nome e descrição); por isso os de
 * som são exatamente os de antes, sem `sound` (= som padrão do sistema), e os "sem som" nascem com
 * `sound: null` (ver `canaisAndroid`). O que a pessoa tiver ajustado no Android fica como está.
 */
export async function prepararCanais(): Promise<void> {
  if (Platform.OS !== "android") return;
  for (const { id, ...canal } of canaisAndroid()) {
    await Notifications.setNotificationChannelAsync(id, {
      ...canal,
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: Cores.marca,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
  }
}

/** Como o Android guarda o canal AGORA (inclui o que a pessoa mudou lá). null = sem canais ou ainda não criado. */
export async function lerEstadoCanal(id: string): Promise<EstadoCanal | null> {
  if (Platform.OS !== "android") return null;
  const canal = await Notifications.getNotificationChannelAsync(id).catch(() => null);
  if (!canal) return null;
  const { NONE, DEFAULT } = Notifications.AndroidImportance;
  // Abaixo de DEFAULT o Android não toca som, mesmo com som configurado no canal.
  return { bloqueado: canal.importance === NONE, comSom: canal.importance >= DEFAULT && canal.sound !== null };
}

/** Abre as configurações DESTE canal no Android (cai nas do app se o aparelho não abrir a do canal). */
export async function abrirConfiguracoesDoCanal(id: string): Promise<void> {
  const pacote = Constants.expoConfig?.android?.package;
  try {
    if (Platform.OS !== "android" || !pacote) throw new Error("sem canal");
    await Linking.sendIntent("android.settings.CHANNEL_NOTIFICATION_SETTINGS", [
      { key: "android.provider.extra.APP_PACKAGE", value: pacote },
      { key: "android.provider.extra.CHANNEL_ID", value: id },
    ]);
  } catch {
    await Linking.openSettings().catch(() => undefined);
  }
}

export async function lerPermissao(): Promise<SituacaoPermissao> {
  const atual = await Notifications.getPermissionsAsync();
  return { status: atual.status, podePerguntar: atual.canAskAgain };
}

export async function pedirPermissao(): Promise<SituacaoPermissao> {
  const resposta = await Notifications.requestPermissionsAsync();
  return { status: resposta.status, podePerguntar: resposta.canAskAgain };
}

/**
 * Registrador DESTA conta na sessão (`registrador-push.ts`: sem loop, sem PUT repetido, um por vez).
 * Sem Firebase no binário ou sem `projectId`, pedir o token falha: o registro devolve false e o app
 * segue sem push.
 */
export function criarRegistradorDoAparelho(contaId: string): RegistradorPush {
  return criarRegistradorPush(contaId, {
    tokenDoAparelho: async () => {
      const { data } = await Notifications.getDevicePushTokenAsync();
      if (typeof data !== "string") throw new Error("Token do aparelho em formato inesperado.");
      return data;
    },
    tokenExpo: async (tokenDoAparelho) => {
      const projectId: unknown = Constants.expoConfig?.extra?.eas?.projectId;
      if (typeof projectId !== "string") throw new Error("Projeto EAS ausente na configuração.");
      // Com `devicePushToken`, a biblioteca NÃO pede outro token ao sistema (que dispararia outro evento).
      const { data } = await Notifications.getExpoPushTokenAsync({ projectId, devicePushToken: { type: "android", data: tokenDoAparelho } });
      return data;
    },
    instalacaoId,
    enviar: async ({ instalacaoId: id, token }) => {
      const resposta = await requisitarApi("/dispositivos-push", sem, { method: "PUT", body: JSON.stringify({ instalacaoId: id, token, plataforma: "android" }) });
      return resposta.ok;
    },
  });
}

/**
 * Registra (ou atualiza) este aparelho na conta da sessão — só no Android e com a permissão já
 * concedida. `tokenDoEvento` = o token que o evento "token novo" trouxe (usado direto). O token nunca
 * vai para log.
 */
export async function registrarEsteAparelho(registrador: RegistradorPush, tokenDoEvento?: string): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  const permissao = await Notifications.getPermissionsAsync().catch(() => null);
  if (permissao?.status !== "granted") return false;
  return registrador.registrar(tokenDoEvento);
}

/**
 * Logout: tira este aparelho da conta ANTES de encerrar a sessão (depois dela, a API já não saberia de
 * quem é). Tempo curto e qualquer falha só é registrada — sair nunca fica preso nisto. Se não deu (sem
 * rede), o servidor ainda corta pela sessão: apagada no sign-out, o aparelho deixa de receber.
 */
export function removerEsteAparelho(): Promise<void> {
  return removerInstalacaoDaConta({
    instalacaoGuardada: () => SecureStore.getItemAsync(CHAVE_INSTALACAO),
    apagar: async (id) => (await requisitarApi(`/dispositivos-push/${encodeURIComponent(id)}`, sem, { method: "DELETE" })).ok,
    avisar: (texto) => console.warn(texto),
  });
}
