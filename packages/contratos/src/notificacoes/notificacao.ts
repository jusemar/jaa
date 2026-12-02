import * as z from "zod";
import { formaAcertoSchema, formatarCentavos, type FormaAcerto } from "../financeiro/regras.ts";
import { papelNoAgendamentoSchema } from "../agendamentos/agendamento.ts";
import { ladoVinculoSchema } from "../equipe/vinculo-profissional.ts";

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

export const TIPOS_NOTIFICACAO_AGENDAMENTO = ["agendamento_novo", "agendamento_reagendado", "agendamento_cancelado", "agendamento_lembrete"] as const;

/*
 * VÍNCULO profissional ↔ empresa (0072): uma proposta chegou (convite, contraproposta ou nova condição), foi
 * aceita (o vínculo ativa ou muda de condição), recusada/retirada, ou o vínculo foi encerrado. Sempre para o
 * OUTRO lado de quem agiu. Apps antigos não pedem estes tipos (`incluir=vinculos`) e não os recebem.
 */
export const TIPOS_NOTIFICACAO_VINCULO = ["vinculo_proposta", "vinculo_aceito", "vinculo_recusado", "vinculo_encerrado", "vinculo_financeiro"] as const;

/*
 * OPERAÇÃO do atendimento (0073), também só para apps novos: um pedido de resposta ao cliente (antecipar,
 * trocar profissional, serviço extra), o aviso de atraso que quem administra decidiu mandar, e a chamada da
 * fila (assunto = a entrada da fila).
 */
export const TIPOS_NOTIFICACAO_OPERACAO = ["agendamento_resposta_pedida", "agendamento_atraso"] as const;
export const TIPOS_NOTIFICACAO_FILA = ["fila_chamada"] as const;

export const TIPOS_NOTIFICACAO = [...TIPOS_NOTIFICACAO_AGENDAMENTO, ...TIPOS_NOTIFICACAO_VINCULO, ...TIPOS_NOTIFICACAO_OPERACAO, ...TIPOS_NOTIFICACAO_FILA] as const;

export type TipoNotificacaoAgendamento = (typeof TIPOS_NOTIFICACAO_AGENDAMENTO)[number] | (typeof TIPOS_NOTIFICACAO_OPERACAO)[number];
export type TipoNotificacaoFila = (typeof TIPOS_NOTIFICACAO_FILA)[number];
export type TipoNotificacaoVinculo = (typeof TIPOS_NOTIFICACAO_VINCULO)[number];
/**
 * Só para os apps a partir da 0072: avisos de vínculo e os de agendamento pelo lado da EMPRESA (equipe).
 * O app 0.7.0 não sabe abrir nenhum dos dois: a lista (`incluir=vinculos`), o realtime
 * (`notificacao:equipe`) e o push (eventos novos) só os entregam a quem os conhece.
 */
export const notificacaoSoParaAppsNovos = (tipo: TipoNotificacao, papel: string | undefined): boolean =>
  ehNotificacaoDeVinculo(tipo) || papel === "empresa" || (TIPOS_NOTIFICACAO_OPERACAO as readonly string[]).includes(tipo) || (TIPOS_NOTIFICACAO_FILA as readonly string[]).includes(tipo);

export const ehNotificacaoDeFila = (tipo: TipoNotificacao): tipo is TipoNotificacaoFila => (TIPOS_NOTIFICACAO_FILA as readonly string[]).includes(tipo);

export const ehNotificacaoDeVinculo = (tipo: TipoNotificacao): tipo is TipoNotificacaoVinculo => (TIPOS_NOTIFICACAO_VINCULO as readonly string[]).includes(tipo);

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
    // Operação: o que se pede ao cliente.
    pedido: z.enum(["antecipar", "trocar_profissional", "servico_extra", "desconto"]).optional(),
  })
  .strict();

export type DadosNotificacaoAgendamento = z.infer<typeof dadosNotificacaoAgendamentoSchema>;

export const dadosNotificacaoVinculoSchema = z
  .object({
    // De que lado do vínculo o destinatário está (qual tela abrir).
    lado: ladoVinculoSchema,
    // A outra parte: a empresa (para o profissional) ou o profissional (para a empresa).
    outraParteNome: z.string(),
    // Proposta: é a primeira (convite) ou uma resposta (contraproposta/nova condição).
    convite: z.boolean().optional(),
    // Encerramento: foi uma negociação que terminou sem acordo (o vínculo nunca chegou a valer).
    negociacao: z.boolean().optional(),
    // Financeiro: o que a outra parte registrou na conta do vínculo.
    lancamento: z.enum(["acerto", "ajuste", "estorno"]).optional(),
    valorCentavos: z.number().int().optional(),
    // Pagamento (acerto): como foi feito, FORA do Jaaa (campo novo; avisos antigos não têm).
    forma: formaAcertoSchema.optional(),
    // Pedido de correção da conta: feito, aceito ou recusado pela outra parte.
    correcao: z.enum(["pedida", "aceita", "recusada"]).optional(),
  })
  .strict();

export type DadosNotificacaoVinculo = z.infer<typeof dadosNotificacaoVinculoSchema>;

export const dadosNotificacaoFilaSchema = z.object({ prestadorNome: z.string(), servicoNome: z.string() }).strict();
export type DadosNotificacaoFila = z.infer<typeof dadosNotificacaoFilaSchema>;

export const textoNotificacaoFila = (dados: DadosNotificacaoFila) => ({ titulo: "É a sua vez", texto: `${dados.prestadorNome} chamou você para ${dados.servicoNome}.` });

export const notificacaoSchema = z
  .object({
    id: z.uuid(),
    tipo: tipoNotificacaoSchema,
    titulo: z.string(),
    texto: z.string(),
    // Aonde o toque leva: o detalhe do agendamento, do lado de quem recebeu (null nos avisos de vínculo).
    agendamento: z.object({ id: z.uuid(), papel: papelNoAgendamentoSchema }).strict().nullable(),
    // Avisos de vínculo: qual vínculo e de que lado (só para quem pede `incluir=vinculos`).
    vinculo: z.object({ id: z.uuid(), lado: ladoVinculoSchema }).strict().nullable().optional(),
    // Chamada da fila de espera.
    fila: z.object({ id: z.uuid() }).strict().nullable().optional(),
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
// `incluir=vinculos` (apps a partir da 0072): também os avisos de vínculo e os de agendamento da EMPRESA pela equipe.
export const consultaNotificacoesSchema = z.object({ antesDe: z.uuid().optional(), incluir: z.literal("vinculos").optional() }).strict();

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

const COMO_FOI_PAGO: Record<FormaAcerto, string> = { pix: "via Pix", dinheiro: "em dinheiro", transferencia: "por transferência", outro: "" };

/** Título e texto do aviso de VÍNCULO. */
export function textoNotificacaoVinculo(tipo: TipoNotificacaoVinculo, dados: DadosNotificacaoVinculo): { titulo: string; texto: string } {
  switch (tipo) {
    case "vinculo_proposta":
      return dados.convite
        ? { titulo: "Convite para a equipe", texto: `${dados.outraParteNome} convidou você para atender pela empresa.` }
        : { titulo: "Nova proposta", texto: `${dados.outraParteNome} enviou uma nova proposta de condições.` };
    case "vinculo_aceito":
      return { titulo: "Proposta aceita", texto: `${dados.outraParteNome} aceitou a proposta. As novas condições já valem.` };
    case "vinculo_recusado":
      return { titulo: "Proposta recusada", texto: `${dados.outraParteNome} recusou a proposta.` };
    case "vinculo_financeiro": {
      const valor = formatarCentavos(dados.valorCentavos ?? 0);
      // Para quem usa, toda correção é um AJUSTE (o "estorno" é só como o histórico guarda a reversão).
      if (dados.correcao === "pedida") return { titulo: "Pedido de ajuste", texto: `${dados.outraParteNome} pediu um ajuste de ${valor} na conta. Só vale se você aceitar.` };
      if (dados.correcao) return { titulo: dados.correcao === "aceita" ? "Ajuste aceito" : "Ajuste recusado", texto: `${dados.outraParteNome} ${dados.correcao === "aceita" ? "aceitou" : "recusou"} o ajuste de ${valor}.` };
      // Pagamento registrado por quem deve: um REGISTRO do que foi pago fora do Jaaa (não verificado por banco).
      if (dados.lancamento === "acerto") {
        const para = dados.lado === "profissional" ? "para você" : "para a empresa";
        return { titulo: "Pagamento registrado", texto: `${dados.outraParteNome} registrou um pagamento de ${valor} ${para}${dados.forma ? ` ${COMO_FOI_PAGO[dados.forma]}` : ""}.`.replace(/ \./, ".") };
      }
      return { titulo: "Ajuste registrado", texto: `${dados.outraParteNome} registrou um ajuste de ${valor} na conta.` };
    }
    case "vinculo_encerrado":
      return dados.negociacao
        ? { titulo: "Negociação encerrada", texto: `${dados.outraParteNome} encerrou a negociação.` }
        : { titulo: "Vínculo encerrado", texto: `${dados.outraParteNome} encerrou o vínculo. O histórico continua disponível.` };
  }
}

/** Título e texto do aviso (os mesmos na Web e no app), a partir do que foi gravado. */
export function textoNotificacao(tipo: TipoNotificacaoAgendamento, dados: DadosNotificacaoAgendamento): { titulo: string; texto: string } {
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
    case "agendamento_resposta_pedida": {
      const pergunta = dados.pedido === "antecipar" ? `Disponível mais cedo: ${agora}. Deseja antecipar?` : dados.pedido === "trocar_profissional" ? "Pode ser com outro profissional?" : dados.pedido === "desconto" ? "Há um pedido de desconto para você responder." : "Há um serviço extra para você autorizar.";
      return { titulo: "Sua resposta é necessária", texto: `${dados.servicoNome} com ${dados.outraParteNome}. ${pergunta}` };
    }
    case "agendamento_atraso":
      return { titulo: "Seu atendimento pode atrasar", texto: `${dados.servicoNome} com ${dados.outraParteNome} (${agora}) pode começar um pouco depois do horário.` };
    case "agendamento_lembrete":
      return { titulo: "Lembrete de atendimento", texto: `${dados.servicoNome} com ${dados.outraParteNome} — ${agora}.${dados.minutosAntes ? ` ${falta(dados.minutosAntes)}` : ""}` };
  }
}
