import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Linking, Platform } from "react-native";
import { Cores } from "@/constants/theme";
import { requisitarApi } from "@/lib/api";
import { gerarIdCliente } from "@/lib/id-cliente";
import { apresentacaoEmPrimeiroPlano, canaisAndroid, type EstadoCanal, type SituacaoPermissao } from "./regras-push";

/*
 * PUSH no aparelho: canais, permissão e o registro DESTA instalação na conta da sessão. Nenhuma regra
 * de quem recebe o quê mora aqui — o servidor decide; o app só diz "este aparelho, este token".
 */

const CHAVE_INSTALACAO = "jaa.push.instalacao";
const sem = { parse: () => undefined };

/*
 * Id ESTÁVEL desta instalação (some ao desinstalar). Não é segredo nem dá acesso a nada: só diz ao
 * servidor qual linha atualizar — e remover exige a sessão da conta dona. O gerador é o mesmo do
 * `idCliente` (o React Native não tem `crypto.randomUUID`).
 */
async function instalacaoId(): Promise<string> {
  const guardado = await SecureStore.getItemAsync(CHAVE_INSTALACAO);
  if (guardado) return guardado;
  const novo = gerarIdCliente();
  await SecureStore.setItemAsync(CHAVE_INSTALACAO, novo);
  return novo;
}

// Com o app aberto, o realtime já avisou: o push não vira banner nem som (ver `apresentacaoEmPrimeiroPlano`).
Notifications.setNotificationHandler({ handleNotification: async () => apresentacaoEmPrimeiroPlano() });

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
 * Registra (ou atualiza) este aparelho na conta da sessão — só com a permissão já concedida. Chamado ao
 * entrar, ao voltar para o app e quando o sistema renova o token. Falhar não atrapalha nada: o app
 * continua com realtime e sino; tenta de novo na próxima vez.
 *
 * Sem Firebase no binário (ex.: a variante de produção antes de ter o próprio `google-services.json`),
 * o token não existe: devolve false e segue sem push.
 */
export async function registrarEsteAparelho(): Promise<boolean> {
  if (Platform.OS !== "android" && Platform.OS !== "ios") return false;
  try {
    if ((await Notifications.getPermissionsAsync()).status !== "granted") return false;
    const projectId: unknown = Constants.expoConfig?.extra?.eas?.projectId;
    if (typeof projectId !== "string") return false;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    const resposta = await requisitarApi("/dispositivos-push", sem, {
      method: "PUT",
      body: JSON.stringify({ instalacaoId: await instalacaoId(), token, plataforma: Platform.OS }),
    });
    return resposta.ok;
  } catch {
    return false;
  }
}

/**
 * Logout: tira este aparelho da conta ANTES de encerrar a sessão (depois dela, a API já não saberia de
 * quem é). Tempo curto e qualquer falha é ignorada — sair nunca fica preso nisto. Se não deu (sem rede),
 * o servidor ainda corta pela sessão: apagada no sign-out ou vencida, o aparelho deixa de receber.
 */
export async function removerEsteAparelho(): Promise<void> {
  try {
    const guardado = await SecureStore.getItemAsync(CHAVE_INSTALACAO);
    if (!guardado) return;
    await Promise.race([
      requisitarApi(`/dispositivos-push/${encodeURIComponent(guardado)}`, sem, { method: "DELETE" }),
      new Promise((pronto) => setTimeout(pronto, 3000)),
    ]);
  } catch {
    // Sem rede ou sem sessão: o logout continua.
  }
}
