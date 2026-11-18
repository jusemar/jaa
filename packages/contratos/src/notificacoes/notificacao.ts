import * as z from "zod";
import { papelNoAgendamentoSchema } from "../agendamentos/agendamento.ts";

/*
 * NOTIFICAÇÕES DO JAAA — avisos do PRÓPRIO Jaaa para uma identidade (não são mensagens de ninguém e não
 * entram em conversa). Persistidas: quem estava offline encontra o aviso ao voltar; o realtime só
 * entrega na hora a quem está conectado. Nesta versão, só eventos do Agendamento:
 *
 * - `agendamento_novo`: para o PROFISSIONAL, quando um cliente marca (o cliente acabou de confirmar na
 *   própria tela e vê o card na conversa: não recebe aviso da própria ação);
 * - `agendamento_reagendado` e `agendamento_cancelado`: para a OUTRA parte (nunca para quem fez);
 * - `agendamento_lembrete`: para o CLIENTE, antes do atendimento (o profissional já tem a Agenda).
 *
 * Concluído e "não compareceu" não avisam ninguém: acontecem depois do atendimento, ninguém precisa
 * agir, e o card da conversa já mostra o status.
 */

export const TIPOS_NOTIFICACAO = ["agendamento_novo", "agendamento_reagendado", "agendamento_cancelado", "agendamento_lembrete"] as const;

export const tipoNotificacaoSchema = z.enum(TIPOS_NOTIFICACAO);

export type TipoNotificacao = z.infer<typeof tipoNotificacaoSchema>;

/**
 * O que o aviso diz, GRAVADO no momento do fato (o aviso de reagendamento continua dizendo "de 20/10 às
 * 10:00 para 21/10 às 14:00" mesmo que mude de novo depois). Dia e hora LOCAIS do atendimento.
 */
export const dadosNotificacaoAgendamentoSchema = z
  .object({
    // De que lado do agendamento o destinatário está: decide qual detalhe abrir.
    papel: papelNoAgendamentoSchema,
    servicoNome: z.string(),
    // O cliente (para o profissional) ou o profissional (para o cliente).
    outraParteNome: z.string(),
    data: z.string(),
    hora: z.string(),
    dataAnterior: z.string().optional(),
    horaAnterior: z.string().optional(),
    minutosAntes: z.number().int().optional(),
  })
  .strict();

export type DadosNotificacaoAgendamento = z.infer<typeof dadosNotificacaoAgendamentoSchema>;

export const notificacaoSchema = z
  .object({
    id: z.uuid(),
    tipo: tipoNotificacaoSchema,
    titulo: z.string(),
    texto: z.string(),
    // Aonde o toque leva: o detalhe do agendamento, do lado de quem recebeu.
    agendamento: z.object({ id: z.uuid(), papel: papelNoAgendamentoSchema }).strict(),
    lida: z.boolean(),
    criadoEm: z.iso.datetime(),
  })
  .strict();

export type Notificacao = z.infer<typeof notificacaoSchema>;

export const LIMITE_PAGINA_NOTIFICACOES = 30;

/*
 * RETENÇÃO DA CENTRAL: avisos RECENTES, não histórico (o histórico é do agendamento). Por destinatário
 * ficam só as 20 mais novas e nenhuma com mais de 30 dias — o que sai é APAGADO no servidor (lida ou
 * não). Por isso a lista vem inteira numa resposta só, sem paginação.
 */
export const MAXIMO_NOTIFICACOES = 20;
export const DIAS_RETENCAO_NOTIFICACOES = 30;
export const TEXTO_RETENCAO_NOTIFICACOES = `Exibimos suas ${MAXIMO_NOTIFICACOES} notificações mais recentes, por até ${DIAS_RETENCAO_NOTIFICACOES} dias.`;

// `antesDe` continua aceito (apps já instalados), mas não há mais o que buscar além da primeira resposta.
export const consultaNotificacoesSchema = z.object({ antesDe: z.uuid().optional() }).strict();

export const paginaNotificacoesSchema = z
  .object({
    itens: z.array(notificacaoSchema),
    naoLidas: z.number().int().min(0),
    // Sempre null desde a retenção (a resposta já traz todas); o campo fica pelos apps já instalados.
    proximoCursor: z.uuid().nullable(),
  })
  .strict();

export type PaginaNotificacoes = z.infer<typeof paginaNotificacoesSchema>;

// Sem `ids`: marca todas como lidas (abrir a lista de avisos).
export const marcarNotificacoesLidasEntradaSchema = z.object({ ids: z.array(z.uuid()).min(1).max(LIMITE_PAGINA_NOTIFICACOES).optional() }).strict();

export type MarcarNotificacoesLidasEntrada = z.input<typeof marcarNotificacoesLidasEntradaSchema>;

const quando = (data: string, hora: string) => `${data.slice(8, 10)}/${data.slice(5, 7)} às ${hora}`;
const falta = (minutos: number) => (minutos % 60 !== 0 ? `Faltam ${minutos} minutos.` : minutos === 60 ? "Falta 1 hora." : `Faltam ${minutos / 60} horas.`);

/** Título e texto do aviso (os mesmos na Web e no app), a partir do que foi gravado. */
export function textoNotificacao(tipo: TipoNotificacao, dados: DadosNotificacaoAgendamento): { titulo: string; texto: string } {
  const agora = quando(dados.data, dados.hora);
  switch (tipo) {
    case "agendamento_novo":
      return { titulo: "Novo agendamento", texto: `${dados.outraParteNome} marcou ${dados.servicoNome} para ${agora}.` };
    case "agendamento_reagendado": {
      const antes = dados.dataAnterior && dados.horaAnterior ? quando(dados.dataAnterior, dados.horaAnterior) : null;
      return { titulo: "Agendamento reagendado", texto: antes ? `${dados.servicoNome} com ${dados.outraParteNome} mudou de ${antes} para ${agora}.` : `${dados.servicoNome} com ${dados.outraParteNome} mudou para ${agora}.` };
    }
    case "agendamento_cancelado":
      return { titulo: "Agendamento cancelado", texto: `${dados.servicoNome} com ${dados.outraParteNome} de ${agora} foi cancelado.` };
    case "agendamento_lembrete":
      return { titulo: "Lembrete de atendimento", texto: `${dados.servicoNome} com ${dados.outraParteNome} — ${agora}.${dados.minutosAntes ? ` ${falta(dados.minutosAntes)}` : ""}` };
  }
}
