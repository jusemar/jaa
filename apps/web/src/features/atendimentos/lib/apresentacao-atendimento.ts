import { ROTULO_ETAPA_ATENDIMENTO, ROTULO_ETAPA_CLIENTE, ROTULO_SITUACAO_FILA_ESPERA, type Agendamento, type EtapaAtendimento } from "@jaa/contratos";

/*
 * OPERAÇÃO DO ATENDIMENTO — textos de TELA, puros e testáveis; o que pode ser feito vem pronto do servidor
 * (`operacao.acoes`). Mesmo arquivo no Mobile.
 */

export { ROTULO_ETAPA_ATENDIMENTO, ROTULO_ETAPA_CLIENTE, ROTULO_SITUACAO_FILA_ESPERA };

export type AcaoPrincipal = "cheguei" | "registrar_chegada" | "iniciar" | "concluir";

export const ROTULO_ACAO_PRINCIPAL: Record<AcaoPrincipal, string> = {
  cheguei: "Cheguei",
  registrar_chegada: "Cliente chegou",
  iniciar: "Iniciar",
  concluir: "Concluir",
};

export const AVISO_DA_ACAO: Record<AcaoPrincipal, string> = {
  cheguei: "Avisamos que você chegou",
  registrar_chegada: "Chegada registrada",
  iniciar: "Atendimento iniciado",
  concluir: "Atendimento concluído",
};

/**
 * O próximo passo do dia, um só (poucos toques): com o cliente ainda não presente, "Cliente chegou"; presente,
 * "Iniciar"; em atendimento, "Concluir". Quem já passou do horário sem iniciar segue podendo iniciar.
 */
export function acaoPrincipal(agendamento: Pick<Agendamento, "operacao">): AcaoPrincipal | null {
  const operacao = agendamento.operacao;
  if (!operacao) return null;
  const { acoes, etapa } = operacao;
  if (acoes.includes("cheguei")) return "cheguei";
  if (etapa === "em_atendimento" && acoes.includes("concluir")) return "concluir";
  if (etapa === "chegou" && acoes.includes("iniciar")) return "iniciar";
  if (etapa === "agendado" && acoes.includes("registrar_chegada")) return "registrar_chegada";
  return null;
}

/**
 * O que dá para fazer a um toque na lista do dia. Concluir um atendimento com condições financeiras pede a forma de
 * pagamento: nele, o toque abre o detalhe em vez de concluir sem o registro.
 */
export function acaoRapida(agendamento: Pick<Agendamento, "operacao">): AcaoPrincipal | null {
  const acao = acaoPrincipal(agendamento);
  return acao === "concluir" && agendamento.operacao?.financeiro ? null : acao;
}

/** A etapa em palavras, do lado de quem vê. Só o dia a dia: desfecho já aparece no status. */
export function rotuloEtapa(etapa: EtapaAtendimento | undefined, papel: "cliente" | "profissional" | "empresa"): string | null {
  if (!etapa || etapa === "agendado" || etapa === "concluido" || etapa === "cancelado" || etapa === "nao_compareceu") return null;
  return (papel === "cliente" ? ROTULO_ETAPA_CLIENTE : ROTULO_ETAPA_ATENDIMENTO)[etapa];
}

/*
 * ESTADO do atendimento para QUEM ADMINISTRA (empresa e profissional), com a mesma hierarquia nas duas telas:
 * agendado → cliente chegou → em atendimento → concluído (ou cancelado / não compareceu). Sem `operacao` (resposta
 * antiga), o status basta. Cor nunca sozinha: cada estado tem texto e ícone próprios.
 */
export function etapaVisivel(agendamento: Pick<Agendamento, "status" | "operacao">): EtapaAtendimento {
  if (agendamento.operacao?.etapa) return agendamento.operacao.etapa;
  return agendamento.status === "confirmado" ? "agendado" : agendamento.status;
}

export const ROTULO_ESTADO_ADMIN: Record<EtapaAtendimento, string> = {
  agendado: "Agendado",
  chegou: "Cliente chegou",
  em_atendimento: "Em atendimento",
  concluido: "Concluído",
  cancelado: "Cancelado",
  nao_compareceu: "Não compareceu",
};

// Tom (e ícone) de cada estado; quem desenha traduz para o tema da plataforma.
export const TOM_ESTADO: Record<EtapaAtendimento, "marca" | "atencao" | "ativo" | "neutro" | "perigo" | "aviso"> = {
  agendado: "marca",
  chegou: "atencao",
  em_atendimento: "ativo",
  concluido: "neutro",
  cancelado: "perigo",
  nao_compareceu: "aviso",
};

/** Atraso em uma frase simples. Para o cliente, sem dizer de quem nem por quê. */
export function textoAtraso(minutos: number | null | undefined, papel: "cliente" | "profissional" | "empresa"): string | null {
  if (!minutos || minutos < 1) return null;
  return papel === "cliente" ? `Seu atendimento pode atrasar cerca de ${minutos} min.` : `Passando ${minutos} min do previsto.`;
}

/** "HH:MM" de agora + hora digitada viram o horário da oferta; a conferência é do servidor. */
export const horaValida = (hora: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(hora);
