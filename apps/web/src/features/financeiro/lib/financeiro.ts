import {
  CONDICOES_FINANCEIRAS_PADRAO,
  NOME_PERIODICIDADE_ACERTO,
  NOME_QUEM_CONCEDE_DESCONTO,
  NOME_RECEBEDOR,
  PONTOS_BASE_INTEIRO,
  periodoDeAcerto,
  rotuloDoEfeito,
  somarDias,
  type CondicoesFinanceiras,
  type LadoFinanceiro,
  type LancamentoFinanceiro,
  type PedidoCorrecao,
  type PeriodicidadeAcerto,
  type QuemConcedeDesconto,
  type RegraComissao,
  type TipoComissao,
} from "@jaa/contratos";
import { centavosParaCampo, formatarPrecoCentavos, interpretarPrecoDigitado } from "@/features/produtos/lib/precos";

/*
 * FINANCEIRO — regras de TELA (quem calcula e confere é o servidor). Dinheiro e percentual viram inteiros por TEXTO,
 * nunca por número fracionário. Cópia em apps/mobile/src/features/financeiro/lib/financeiro.ts: os apps não importam
 * código um do outro — mudou aqui, muda lá.
 */

/** "12,5" → 1250 pontos-base; null se não for um percentual de 0 a 100 com até duas casas. */
export function percentualParaPontosBase(texto: string): number | null {
  const partes = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(texto.trim().replace("%", "").trim());
  if (!partes) return null;
  const pontos = Number(partes[1]) * 100 + Number((partes[2] ?? "").padEnd(2, "0"));
  return pontos <= PONTOS_BASE_INTEIRO ? pontos : null;
}

export function pontosBaseParaCampo(pontos: number): string {
  const resto = pontos % 100;
  const inteiro = (pontos - resto) / 100;
  if (resto === 0) return String(inteiro);
  return `${inteiro},${String(resto).padStart(2, "0").replace(/0$/, "")}`;
}

export const textoDoPercentual = (pontos: number) => `${pontosBaseParaCampo(pontos)}%`;

export function textoDaRegra(regra: RegraComissao): string {
  if (regra.tipo === "percentual") return textoDoPercentual(regra.percentualBp);
  if (regra.tipo === "fixo") return `${formatarPrecoCentavos(regra.valorCentavos)} fixos`;
  return "Sem comissão";
}

/* ---------- Rascunho das condições ---------- */

export interface RascunhoRegra {
  tipo: TipoComissao;
  percentual: string;
  fixo: string;
}

export interface RascunhoFinanceiro {
  // Sem condições na versão de partida, combinar é opcional; depois de combinado, só se muda.
  combinar: boolean;
  regra: RascunhoRegra;
  recebedor: LadoFinanceiro;
  descontoQuem: QuemConcedeDesconto;
  descontoLimite: string;
  periodicidade: PeriodicidadeAcerto;
}

export const rascunhoDaRegra = (regra: RegraComissao | null | undefined): RascunhoRegra => ({
  tipo: regra?.tipo ?? "sem_comissao",
  percentual: regra?.tipo === "percentual" ? pontosBaseParaCampo(regra.percentualBp) : "",
  fixo: regra?.tipo === "fixo" ? centavosParaCampo(regra.valorCentavos) : "",
});

export function rascunhoFinanceiroDe(condicoes: CondicoesFinanceiras | null | undefined): RascunhoFinanceiro {
  const base = condicoes ?? CONDICOES_FINANCEIRAS_PADRAO;
  return {
    combinar: Boolean(condicoes),
    regra: rascunhoDaRegra(base.comissao),
    recebedor: base.recebedor,
    descontoQuem: base.desconto.quem,
    descontoLimite: pontosBaseParaCampo(base.desconto.limitePercentualBp),
    periodicidade: base.periodicidade,
  };
}

/** A regra digitada, ou o que está errado em linguagem de quem usa. */
export function regraDoRascunho(rascunho: RascunhoRegra): { ok: true; regra: RegraComissao } | { ok: false; erro: string } {
  if (rascunho.tipo === "sem_comissao") return { ok: true, regra: { tipo: "sem_comissao" } };
  if (rascunho.tipo === "percentual") {
    const percentualBp = percentualParaPontosBase(rascunho.percentual);
    if (!percentualBp) return { ok: false, erro: "Informe a comissão como um percentual, como 20 ou 12,5." };
    return { ok: true, regra: { tipo: "percentual", percentualBp } };
  }
  const valorCentavos = interpretarPrecoDigitado(rascunho.fixo);
  if (!valorCentavos || valorCentavos <= 0) return { ok: false, erro: "Informe a comissão fixa em reais, como 30,00." };
  return { ok: true, regra: { tipo: "fixo", valorCentavos } };
}

export function condicoesDoRascunhoFinanceiro(rascunho: RascunhoFinanceiro): { ok: true; condicoes: CondicoesFinanceiras } | { ok: false; erro: string } {
  const regra = regraDoRascunho(rascunho.regra);
  if (!regra.ok) return regra;
  const limite = percentualParaPontosBase(rascunho.descontoLimite || "0");
  if (limite === null) return { ok: false, erro: "Informe o limite de desconto como um percentual, como 10." };
  return { ok: true, condicoes: { comissao: regra.regra, recebedor: rascunho.recebedor, desconto: { quem: rascunho.descontoQuem, limitePercentualBp: limite }, periodicidade: rascunho.periodicidade } };
}

/** As condições em frases curtas, as mesmas na proposta e na conta. */
export function frasesDasCondicoes(condicoes: CondicoesFinanceiras, excecoes: readonly { nome: string; comissao: RegraComissao | null }[] = []): string[] {
  const { comissao, recebedor, desconto, periodicidade } = condicoes;
  const comExcecao = excecoes.filter((servico) => servico.comissao);
  return [
    `Comissão da empresa: ${textoDaRegra(comissao)}`,
    ...comExcecao.map((servico) => `${servico.nome}: ${servico.comissao ? textoDaRegra(servico.comissao) : ""}`),
    NOME_RECEBEDOR[recebedor],
    `Desconto: ${NOME_QUEM_CONCEDE_DESCONTO[desconto.quem].toLowerCase()}${desconto.limitePercentualBp > 0 ? `, até ${textoDoPercentual(desconto.limitePercentualBp)} sem pedir aceite` : ", sempre com o aceite do outro lado"}`,
    `Acerto: ${NOME_PERIODICIDADE_ACERTO[periodicidade].toLowerCase()}`,
  ];
}

/* ---------- Período ---------- */

export type OpcaoPeriodo = { id: string; rotulo: string; de: string; ate: string };

export function opcoesDePeriodo(hoje: string, periodicidades: readonly PeriodicidadeAcerto[]): OpcaoPeriodo[] {
  const mes = periodoDeAcerto("mensal", hoje);
  const anterior = periodoDeAcerto("mensal", somarDias(mes.de, -1));
  const opcoes: OpcaoPeriodo[] = [
    { id: "mes", rotulo: "Este mês", ...mes },
    { id: "anterior", rotulo: "Mês passado", ...anterior },
  ];
  // A referência de acerto combinada, quando não é o próprio mês: só filtro, nunca fechamento.
  for (const periodicidade of new Set(periodicidades)) {
    if (periodicidade === "mensal") continue;
    const rotulo = periodicidade === "diario" ? "Hoje" : periodicidade === "semanal" ? "Esta semana" : "Esta quinzena";
    opcoes.unshift({ id: periodicidade, rotulo, ...periodoDeAcerto(periodicidade, hoje) });
  }
  return opcoes;
}

export const dataCurta = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}/${data.slice(0, 4)}`;

/* ---------- Lançamentos ---------- */

const PELO_LADO: Record<LadoFinanceiro, string> = { empresa: "pela empresa", profissional: "pelo profissional" };

/** O valor de um lançamento em uma frase, de quem olha. */
export function textoDoEfeito(item: Pick<LancamentoFinanceiro, "tipo" | "efeitoParaMimCentavos">): { texto: string; tom: "receber" | "pagar" | "neutro" } {
  const { tipo, efeitoParaMimCentavos: efeito } = item;
  const rotulo = rotuloDoEfeito(tipo, efeito);
  if (efeito === 0) return { texto: rotulo, tom: "neutro" };
  return { texto: `${rotulo} ${formatarPrecoCentavos(Math.abs(efeito))}`, tom: tipo === "acerto" ? "neutro" : efeito > 0 ? "receber" : "pagar" };
}

/** A linha de título de um lançamento. */
export function tituloDoLancamento(item: LancamentoFinanceiro): string {
  switch (item.tipo) {
    case "atendimento":
      return item.atendimento ? `${item.atendimento.itens.map((servico) => servico.nome).join(" + ")} · ${item.atendimento.clienteNome}` : "Atendimento";
    case "acerto":
      return `Acerto pago ${item.pagador ? PELO_LADO[item.pagador] : "por uma das partes"}`;
    case "ajuste":
      return `Ajuste registrado ${PELO_LADO[item.autor]}`;
    case "estorno":
      return `Estorno registrado ${PELO_LADO[item.autor]}`;
  }
}

/** Um pedido de correção em uma frase, de quem olha. */
export function textoDoPedido(pedido: Pick<PedidoCorrecao, "tipo" | "valorCentavos" | "podeResponder" | "outraParteNome">): string {
  const valor = formatarPrecoCentavos(pedido.valorCentavos);
  const nome = pedido.tipo === "estorno" ? "estorno" : "ajuste";
  return pedido.podeResponder ? `${pedido.outraParteNome} pediu um ${nome} de ${valor} na conta entre vocês. Só vale com o seu aceite.` : `Você pediu um ${nome} de ${valor}. Aguardando ${pedido.outraParteNome} responder.`;
}

/** Reais digitados para o acerto/ajuste: inteiros, sem conta com número fracionário. */
export const valorDigitado = (texto: string): number | null => {
  const valor = interpretarPrecoDigitado(texto);
  return valor && valor > 0 ? valor : null;
};
