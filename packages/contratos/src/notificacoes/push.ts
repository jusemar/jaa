import * as z from "zod";
import { papelNoAgendamentoSchema } from "../agendamentos/agendamento.ts";
import { ladoVinculoSchema } from "../equipe/vinculo-profissional.ts";

/*
 * PUSH no celular (Android agora; iOS previsto): o mesmo aviso que o realtime entrega com o app aberto,
 * levado ao sistema quando o app está em segundo plano ou fechado. Quem recebe é decidido no SERVIDOR
 * (identidade destinatária → contas que podem operá-la → dispositivos); o app só registra o aparelho.
 */

export const PLATAFORMAS_PUSH = ["android", "ios"] as const;
export const plataformaPushSchema = z.enum(PLATAFORMAS_PUSH);
export type PlataformaPush = z.infer<typeof plataformaPushSchema>;

// Formato do Expo Push Token (o único tipo de token que a API aceita: o envio passa pelo Expo).
export const expoPushTokenSchema = z
  .string()
  .max(200)
  .regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/, "Token de push inválido.");

/** Registrar (ou atualizar) ESTA instalação para a conta da sessão. A conta nunca vem no corpo. */
export const registrarDispositivoPushEntradaSchema = z.strictObject({
  instalacaoId: z.uuid(),
  token: expoPushTokenSchema,
  plataforma: plataformaPushSchema,
});
export type RegistrarDispositivoPushEntrada = z.infer<typeof registrarDispositivoPushEntradaSchema>;

export const removerDispositivoPushParametrosSchema = z.strictObject({ instalacaoId: z.uuid() });

/*
 * CANAIS do Android: a pessoa pode silenciar um sem perder o outro. O id é estável (o Android guarda as
 * preferências por id); o nome é o que aparece nas configurações do aparelho.
 *
 * Som e importância de um canal JÁ CRIADO não mudam mais pelo app (só a pessoa, nas configurações do
 * Android; recriar com o mesmo id devolve o canal antigo). Por isso "sem som" é OUTRO canal, criado sem
 * som desde o início, e o servidor escolhe o canal pela preferência da conta. Os ids com som são os
 * originais: aparelhos já registrados continuam no mesmo canal, com o que a pessoa já ajustou nele.
 */
export const CANAIS_PUSH = {
  mensagens: { id: "mensagens", nome: "Mensagens", comSom: true },
  mensagensSemSom: { id: "mensagens_sem_som", nome: "Mensagens (sem som)", comSom: false },
  agendamentos: { id: "agendamentos", nome: "Agendamentos", comSom: true },
  agendamentosSemSom: { id: "agendamentos_sem_som", nome: "Agendamentos (sem som)", comSom: false },
} as const;

export type CategoriaPush = "mensagens" | "agendamentos";

/** O canal de um aviso: a categoria e a escolha de som da conta. */
export function canalPush(categoria: CategoriaPush, comSom: boolean): string {
  if (categoria === "mensagens") return comSom ? CANAIS_PUSH.mensagens.id : CANAIS_PUSH.mensagensSemSom.id;
  return comSom ? CANAIS_PUSH.agendamentos.id : CANAIS_PUSH.agendamentosSemSom.id;
}

/*
 * SOM dos avisos no celular, por CONTA (como o dispositivo): vale em todos os aparelhos dela, para
 * qualquer identidade que ela opere. Sem escolha gravada = som ligado. O Android continua acima disto:
 * se a pessoa silenciou o canal no sistema, ele fica silencioso.
 */
export const preferenciasPushSchema = z.object({
  somMensagens: z.boolean(),
  somAgendamentos: z.boolean(),
});
export type PreferenciasPush = z.infer<typeof preferenciasPushSchema>;
export const PREFERENCIAS_PUSH_PADRAO: PreferenciasPush = { somMensagens: true, somAgendamentos: true };

export const atualizarPreferenciasPushEntradaSchema = z
  .strictObject({ somMensagens: z.boolean().optional(), somAgendamentos: z.boolean().optional() })
  .refine((entrada) => entrada.somMensagens !== undefined || entrada.somAgendamentos !== undefined, "Informe alguma preferência.");
export type AtualizarPreferenciasPushEntrada = z.infer<typeof atualizarPreferenciasPushEntradaSchema>;

// Textos seguros: o push NUNCA leva o conteúdo nem o autor da mensagem (passa por Expo e Google).
export const TITULO_PUSH_NOVA_MENSAGEM = "Nova mensagem";
export const TEXTO_PUSH_NOVA_MENSAGEM = "Você recebeu uma nova mensagem.";

/*
 * O que o toque no push abre — `data` VERSIONADO. São só endereços: o app nunca autoriza nada por eles
 * (confere a identidade nas operáveis vindas do servidor antes de trocar). `identidadeId` = identidade
 * DESTINATÁRIA (a que deve estar ativa para abrir o contexto).
 *
 * COMPATIBILIDADE: "nova-mensagem" é EXATAMENTE o formato do APK 0.7.0 (versionCode 4), que só conhece
 * ele. Por isso variantes novas entram com outro `evento` — o app antigo ignora o toque (não reconhece),
 * nunca abre o lugar errado. Mudar o formato de uma variante existente exige subir `v`.
 */
export const dadosPushSchema = z.discriminatedUnion("evento", [
  z.object({
    v: z.literal(1),
    evento: z.literal("nova-mensagem"),
    identidadeId: z.uuid(),
    conversaId: z.uuid(),
  }),
  z.object({
    v: z.literal(1),
    evento: z.literal("agendamento"),
    identidadeId: z.uuid(),
    agendamentoId: z.uuid(),
    papel: papelNoAgendamentoSchema,
  }),
  // 0072: aviso de vínculo profissional ↔ empresa (proposta, aceite, recusa, encerramento).
  z.object({
    v: z.literal(1),
    evento: z.literal("vinculo"),
    identidadeId: z.uuid(),
    vinculoId: z.uuid(),
    lado: ladoVinculoSchema,
  }),
  // 0073: chamada da fila de espera.
  z.object({
    v: z.literal(1),
    evento: z.literal("fila"),
    identidadeId: z.uuid(),
    filaId: z.uuid(),
  }),
  // 0072: agendamento visto pelo lado da EMPRESA (marcado pela equipe dela).
  z.object({
    v: z.literal(1),
    evento: z.literal("agendamento-equipe"),
    identidadeId: z.uuid(),
    agendamentoId: z.uuid(),
  }),
]);
export type DadosPush = z.infer<typeof dadosPushSchema>;
