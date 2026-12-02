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
  RECEBEDOR_DAS_NOVAS_PROPOSTAS,
  dataLocalDoInstante,
  horarioLocal,
  NOME_FORMA_PAGAMENTO_CLIENTE,
  type ContaDoVinculo,
  type FiltroLancamento,
  type FormaAcerto,
  type TotaisFinanceiros,
  MOTIVO_PADRAO_AJUSTE,
  MAXIMO_MOTIVO_AJUSTE,
  divisaoDepoisDoAjuste,
  ehAjusteDeRemuneracao,
  sinalDoAjusteNoExtrato,
  tituloDoAjusteNoExtrato,
  type PendenciasPagaveis,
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
  // Proposta NOVA: quem recebe do cliente é sempre a empresa (o servidor recusa o contrário). A condição antiga, se
  // ainda dizia "profissional", só muda quando esta proposta for aceita.
  return { ok: true, condicoes: { comissao: regra.regra, recebedor: RECEBEDOR_DAS_NOVAS_PROPOSTAS, desconto: { quem: rascunho.descontoQuem, limitePercentualBp: limite }, periodicidade: rascunho.periodicidade } };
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

export const ID_PERIODOS = ["hoje", "ontem", "semana", "mes", "anterior", "ultimos30"] as const;
export type IdPeriodo = (typeof ID_PERIODOS)[number];
export type OpcaoPeriodo = { id: IdPeriodo; rotulo: string; de: string; ate: string };

/** Os atalhos do controle de período (o "hoje" vem do servidor, no fuso da conta). */
export function opcoesDePeriodo(hoje: string): OpcaoPeriodo[] {
  const mes = periodoDeAcerto("mensal", hoje);
  const ontem = somarDias(hoje, -1);
  return [
    { id: "hoje", rotulo: "Hoje", de: hoje, ate: hoje },
    { id: "ontem", rotulo: "Ontem", de: ontem, ate: ontem },
    { id: "semana", rotulo: "Esta semana", ...periodoDeAcerto("semanal", hoje) },
    { id: "mes", rotulo: "Este mês", ...mes },
    { id: "anterior", rotulo: "Mês anterior", ...periodoDeAcerto("mensal", somarDias(mes.de, -1)) },
    { id: "ultimos30", rotulo: "Últimos 30 dias", de: somarDias(hoje, -29), ate: hoje },
  ];
}

/** "01/11/2026 a 30/11/2026" (um dia só: "29/11/2026") — o controle mostra SÓ o intervalo. */
export const textoDoPeriodo = ({ de, ate }: { de: string; ate: string }) => (de === ate ? dataCurta(de) : `${dataCurta(de)} a ${dataCurta(ate)}`);

/** "01/11/2026" → "2026-11-01"; null se não for uma data válida. */
export function dataDigitada(texto: string): string | null {
  const partes = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto.trim());
  if (!partes) return null;
  const [, dia, mes, ano] = partes;
  const data = new Date(Date.UTC(Number(ano), Number(mes) - 1, Number(dia)));
  if (data.getUTCMonth() !== Number(mes) - 1 || data.getUTCDate() !== Number(dia)) return null;
  return `${ano}-${mes}-${dia}`;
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

/* ---------- Extrato ---------- */

/*
 * O EXTRATO: cada lançamento vira UMA linha, do ponto de vista de quem olha — a mesma movimentação alimenta os
 * dois extratos (um registro só, duas perspectivas). Só ENTRADA (dinheiro que chegou a quem olha) e SAÍDA (que saiu
 * dele) levam sinal e cor; ganho apurado é NEUTRO (atendimento concluído não é dinheiro recebido). O AJUSTE DE
 * REMUNERAÇÃO é um pagamento (ou devolução) feito por fora: uma linha só, nome automático, sai (−) ou entra (+) como
 * um pagamento e muda a divisão do atendimento (o original fica como foi). As correções antigas de saldo (estorno,
 * ajuste solto) têm outro nome. O que falta PAGAR de atendimentos é uma linha própria por vínculo
 * (`pendenciasDoExtrato`); ajuste nunca vira cobrança. Tudo é registro: o Jaaa não movimenta nem verifica dinheiro.
 */
export type NaturezaExtrato = "entrada" | "saida" | "pendente" | "ajuste";

// A identificação curta da linha (mostrada na aba "Todos"): o que aquela movimentação É.
export type SituacaoExtrato = "a_pagar" | "a_receber" | "pago" | "recebido" | "ganho" | "ajuste";

export interface LinhaExtrato {
  id: string;
  natureza: NaturezaExtrato;
  situacao: SituacaoExtrato;
  rotuloSituacao: string;
  titulo: string;
  // Vazio no ajuste: o motivo fica só nos detalhes.
  subtitulo: string;
  // "+ R$ 40,00", "− R$ 24,00" ou "R$ 24,00" (ganho apurado, sem sinal).
  valor: string;
  // "28/11/2026 às 21:35" — data e hora SEMPRE na mesma linha. Pagamento informado em outro dia: só a data informada.
  quando: string;
}

const COMO_PAGOU: Record<FormaAcerto, string> = { pix: "Pix", dinheiro: "Dinheiro", transferencia: "Transferência", outro: "Outra forma" };

/** "28/11/2026 às 21:35", no fuso de quem olha. */
export function dataHora(instante: string, fuso: string): string {
  const data = new Date(instante);
  return `${dataCurta(dataLocalDoInstante(data, fuso))} às ${horarioLocal(data, fuso).hora}`;
}

/*
 * Quando um PAGAMENTO aconteceu: a data é a informada por quem registrou; o horário só existe se o registro foi no
 * mesmo dia (aí a hora do registro é a do evento). Pagamento informado em outro dia mostra só a data — nunca a data
 * informada com a hora do registro, que seria uma informação inventada.
 */
export function quandoDoPagamento(item: Pick<LancamentoFinanceiro, "data" | "em">, fuso: string): { quando: string; registradoEmOutroDia: boolean } {
  const diaDoRegistro = dataLocalDoInstante(new Date(item.em), fuso);
  if (diaDoRegistro === item.data) return { quando: dataHora(item.em, fuso), registradoEmOutroDia: false };
  return { quando: dataCurta(item.data), registradoEmOutroDia: true };
}

export const ROTULO_SITUACAO: Record<SituacaoExtrato, string> = { a_pagar: "A pagar", a_receber: "A receber", pago: "Pago", recebido: "Recebido", ganho: "Ganho apurado", ajuste: "Ajuste" };

/** O motivo que vale mostrar (o padrão gravado quando ninguém escreveu nada não diz nada). */
export const motivoInformado = (motivo: string | null) => (motivo && motivo !== MOTIVO_PADRAO_AJUSTE ? motivo : null);

const servicosDo = (atendimento: LancamentoFinanceiro["atendimento"]) => (atendimento ? atendimento.itens.map((servico) => servico.nome).join(" + ") : "Atendimento");

export function linhaDoExtrato(item: LancamentoFinanceiro, meuLado: LadoFinanceiro, fuso: string): LinhaExtrato {
  const valor = (centavos: number) => formatarPrecoCentavos(Math.abs(centavos));
  const empresa = meuLado === "empresa";
  const comSituacao = (situacao: SituacaoExtrato, rotulo = ROTULO_SITUACAO[situacao]) => ({ id: item.id, situacao, rotuloSituacao: rotulo });
  switch (item.tipo) {
    case "atendimento": {
      const atendimento = item.atendimento;
      const servicos = servicosDo(atendimento);
      const quando = dataHora(atendimento?.concluidoEm ?? item.em, fuso);
      const forma = atendimento?.formaPagamento ? NOME_FORMA_PAGAMENTO_CLIENTE[atendimento.formaPagamento] : "Forma não informada";
      // O cliente pagou a QUEM OLHA: entrada. (Atendimento pela empresa: a empresa recebe; condição antiga: o profissional.)
      if (atendimento && atendimento.recebedor === meuLado) {
        return { ...comSituacao("recebido"), natureza: "entrada", titulo: servicos, subtitulo: `${atendimento.clienteNome} · ${forma}`, valor: `+ ${valor(atendimento.cobradoCentavos)}`, quando };
      }
      // O cliente pagou ao OUTRO lado: quem olha só APUROU a parte dele (ainda não é dinheiro; o pendente é o saldo).
      const minhaParte = Math.max(0, item.efeitoParaMimCentavos);
      return {
        ...comSituacao("ganho", empresa ? "Comissão apurada" : "Ganho apurado"),
        natureza: "pendente",
        titulo: servicos,
        subtitulo: `${item.outraParteNome}${atendimento ? ` · ${atendimento.clienteNome}` : ""}`,
        valor: valor(minhaParte),
        quando,
      };
    }
    case "acerto": {
      const paguei = item.pagador === meuLado;
      const forma = item.forma ? COMO_PAGOU[item.forma] : "";
      const { quando } = quandoDoPagamento(item, fuso);
      // Um nome só para os dois lados: "Pagamento a X" (saiu de quem olha) e "Pagamento de X" (chegou a quem olha).
      return paguei
        ? { ...comSituacao("pago"), natureza: "saida", titulo: `Pagamento a ${item.outraParteNome}`, subtitulo: forma || "Pagamento registrado", valor: `− ${valor(item.valorCentavos)}`, quando }
        : { ...comSituacao("recebido"), natureza: "entrada", titulo: `Pagamento de ${item.outraParteNome}`, subtitulo: forma || "Pagamento registrado", valor: `+ ${valor(item.valorCentavos)}`, quando };
    }
    case "ajuste":
    case "estorno": {
      const efeito = item.efeitoParaMimCentavos;
      if (ehAjusteDeRemuneracao(item)) {
        const saiu = item.pagador === meuLado;
        return {
          ...comSituacao(saiu ? "pago" : "recebido", "Ajuste"),
          natureza: saiu ? "saida" : "entrada",
          titulo: tituloDoAjusteNoExtrato(item, meuLado),
          subtitulo: "",
          valor: `${saiu ? "−" : "+"} ${valor(item.valorCentavos)}`,
          quando: dataHora(item.em, fuso),
        };
      }
      return { ...comSituacao("ajuste"), natureza: "ajuste", titulo: tituloDoAjusteNoExtrato(item, meuLado), subtitulo: "", valor: `${sinalDoAjusteNoExtrato(efeito)} ${valor(efeito)}`, quando: dataHora(item.em, fuso) };
    }
  }
}

/* ---------- Detalhes (o accordion) ---------- */

export type LinhaDetalhe = { rotulo: string; valor: string };

const percentualUnico = (itens: readonly { regra: RegraComissao }[]): number | null => {
  const primeira = itens[0]?.regra;
  if (!primeira || primeira.tipo !== "percentual") return null;
  return itens.every((servico) => servico.regra.tipo === "percentual" && servico.regra.percentualBp === primeira.percentualBp) ? primeira.percentualBp : null;
};

/** Valor do serviço, comissão e remuneração de UM atendimento (sem repetir serviço, cliente ou data da linha). */
export function divisaoDoAtendimento(atendimento: NonNullable<LancamentoFinanceiro["atendimento"]>, meuLado: LadoFinanceiro): LinhaDetalhe[] {
  const linhas: LinhaDetalhe[] = [];
  if (atendimento.itens.length > 1) for (const servico of atendimento.itens) linhas.push({ rotulo: servico.nome, valor: formatarPrecoCentavos(servico.precoCentavos) });
  else linhas.push({ rotulo: "Valor do serviço", valor: formatarPrecoCentavos(atendimento.brutoCentavos) });
  if (atendimento.descontoCentavos > 0) linhas.push({ rotulo: "Desconto", valor: `− ${formatarPrecoCentavos(atendimento.descontoCentavos)}` });
  const percentual = percentualUnico(atendimento.itens);
  const daEmpresa = percentual === null ? "" : ` (${textoDoPercentual(percentual)})`;
  const doProfissional = percentual === null ? "" : ` (${textoDoPercentual(PONTOS_BASE_INTEIRO - percentual)})`;
  linhas.push({ rotulo: `Comissão da empresa${daEmpresa}`, valor: formatarPrecoCentavos(atendimento.comissaoCentavos) });
  linhas.push({ rotulo: `${meuLado === "empresa" ? `Remuneração de ${atendimento.profissionalNome}` : "Meus ganhos"}${doProfissional}`, valor: formatarPrecoCentavos(atendimento.profissionalCentavos) });
  return linhas;
}

/** "Comissão anterior → após ajuste" (empresa) ou "Remuneração anterior → após ajuste" (profissional). */
function antesEDepoisDoAjuste(item: LancamentoFinanceiro, meuLado: LadoFinanceiro): LinhaDetalhe[] {
  const antes = item.atendimento;
  if (!antes) return [];
  const depois = divisaoDepoisDoAjuste({ cobradoCentavos: antes.cobradoCentavos, remuneracaoCentavos: antes.profissionalCentavos }, item.aFavorDe === "profissional" ? "aumentar" : "reduzir", item.valorCentavos);
  return meuLado === "empresa"
    ? [
        { rotulo: "Comissão anterior", valor: formatarPrecoCentavos(antes.comissaoCentavos) },
        { rotulo: "Comissão após ajuste", valor: formatarPrecoCentavos(depois.comissaoCentavos) },
      ]
    : [
        { rotulo: "Remuneração anterior", valor: formatarPrecoCentavos(antes.profissionalCentavos) },
        { rotulo: "Remuneração após ajuste", valor: formatarPrecoCentavos(depois.remuneracaoCentavos) },
      ];
}

const quemRegistrou = (autor: LadoFinanceiro, meuLado: LadoFinanceiro, outra: string) => (autor === meuLado ? "Você" : outra);

/** O que só aparece ao expandir uma movimentação: o relevante, sem identificadores técnicos. */
export function detalhesDaLinha(item: LancamentoFinanceiro, meuLado: LadoFinanceiro, fuso: string): LinhaDetalhe[] {
  // Corrigido depois por um ajuste (o antigo estorno): o valor original fica, a correção aparece como linha própria.
  const ajustado = item.estornadoCentavos > 0 ? [{ rotulo: "Ajustado depois", valor: `− ${formatarPrecoCentavos(item.estornadoCentavos)}` }] : [];
  switch (item.tipo) {
    case "atendimento":
      return [...(item.atendimento ? divisaoDoAtendimento(item.atendimento, meuLado) : []), ...ajustado];
    case "acerto": {
      const { registradoEmOutroDia } = quandoDoPagamento(item, fuso);
      return [
        ...(registradoEmOutroDia ? [{ rotulo: "Registrado no Jaaa", valor: dataHora(item.em, fuso) }] : []),
        { rotulo: "Registrado por", valor: quemRegistrou(item.autor, meuLado, item.outraParteNome) },
        ...(item.observacao ? [{ rotulo: "Observação", valor: item.observacao }] : []),
        ...ajustado,
      ];
    }
    case "ajuste":
    case "estorno": {
      const motivo = motivoInformado(item.motivo);
      if (ehAjusteDeRemuneracao(item)) return [...antesEDepoisDoAjuste(item, meuLado), ...(motivo ? [{ rotulo: "Motivo", valor: motivo }] : [])];
      return [
        { rotulo: "A favor de", valor: item.efeitoParaMimCentavos >= 0 ? "Você" : item.outraParteNome },
        ...(motivo ? [{ rotulo: "Motivo", valor: motivo }] : []),
        { rotulo: "Registrado por", valor: quemRegistrou(item.autor, meuLado, item.outraParteNome) },
        ...(item.aceitoPor ? [{ rotulo: "Aceito por", valor: quemRegistrou(item.aceitoPor, meuLado, item.outraParteNome) }] : []),
      ];
    }
  }
}

/* ---------- Pendências: o que falta pagar de atendimentos, numa linha do extrato ---------- */

/*
 * O que falta PAGAR vem do servidor (`/pendencias`): a parte do saldo que nasce de atendimentos ainda não pagos,
 * nunca de ajuste — corrigir um registro não cria cobrança nem botão "Pagar" (o saldo inteiro continua nos
 * indicadores). UMA linha por profissional (ou empresa); o accordion mostra os atendimentos mais recentes que somam
 * esse valor, o que já foi pago deles (pagamento parcial) e o que vem de antes do período. É só leitura: nada aqui
 * muda a forma de alocar pagamentos.
 */
export interface Pendencia {
  vinculoId: string;
  nome: string;
  sentido: "pagar" | "receber";
  valorCentavos: number;
  composicao: LancamentoFinanceiro[];
  // Parte dos atendimentos da composição que já foi paga (pagamento parcial).
  jaPagoCentavos: number;
  // O que não vem dos atendimentos carregados: períodos anteriores.
  outrosCentavos: number;
}

const devidoNoAtendimento = (item: LancamentoFinanceiro) => Math.abs(item.efeitoParaMimCentavos);

export function pendenciasDoExtrato(contas: readonly ContaDoVinculo[], lancamentos: readonly LancamentoFinanceiro[], pagaveis: PendenciasPagaveis["itens"]): Pendencia[] {
  const pendencias: Pendencia[] = [];
  for (const conta of contas) {
    const pagavel = pagaveis.find((item) => item.vinculoId === conta.vinculoId);
    if (!pagavel) continue;
    for (const sentido of ["pagar", "receber"] as const) {
      const valorCentavos = sentido === "pagar" ? pagavel.aPagarCentavos : pagavel.aReceberCentavos;
      if (valorCentavos <= 0) continue;
      // Os lançamentos já vêm do mais recente ao mais antigo.
      const candidatos = lancamentos.filter((item) => item.tipo === "atendimento" && item.vinculoId === conta.vinculoId && (sentido === "pagar" ? item.efeitoParaMimCentavos < 0 : item.efeitoParaMimCentavos > 0));
      const composicao: LancamentoFinanceiro[] = [];
      let soma = 0;
      for (const item of candidatos) {
        if (soma >= valorCentavos) break;
        composicao.push(item);
        soma += devidoNoAtendimento(item);
      }
      pendencias.push({ vinculoId: conta.vinculoId, nome: conta.outraParteNome, sentido, valorCentavos, composicao, jaPagoCentavos: Math.max(0, soma - valorCentavos), outrosCentavos: Math.max(0, valorCentavos - soma) });
    }
  }
  return pendencias.sort((a, b) => b.valorCentavos - a.valorCentavos || a.nome.localeCompare(b.nome, "pt-BR"));
}

export interface LinhaPendencia {
  situacao: "a_pagar" | "a_receber";
  rotuloSituacao: string;
  titulo: string;
  subtitulo: string;
  valor: string;
  quando: string | null;
  // Quem registra o pagamento é sempre a empresa (o profissional só acompanha).
  podePagar: boolean;
  detalhes: LinhaDetalhe[];
}

const nomeNaComposicao = (item: LancamentoFinanceiro) => servicosDo(item.atendimento);
const quandoNaComposicao = (item: LancamentoFinanceiro) => item.atendimento?.concluidoEm ?? item.em;

export function linhaDaPendencia(pendencia: Pendencia, meuLado: LadoFinanceiro, fuso: string): LinhaPendencia {
  const { composicao, sentido } = pendencia;
  const primeiro = composicao[0];
  const unico = composicao.length === 1 && pendencia.outrosCentavos === 0 ? primeiro : undefined;
  const subtitulo = unico ? nomeNaComposicao(unico) : composicao.length > 0 ? `${composicao.length} atendimento${composicao.length === 1 ? "" : "s"}` : "Atendimentos de períodos anteriores";
  const detalhes: LinhaDetalhe[] = unico?.atendimento
    ? divisaoDoAtendimento(unico.atendimento, meuLado)
    : unico
      ? []
      : composicao.map((item) => ({ rotulo: `${nomeNaComposicao(item)} · ${dataHora(quandoNaComposicao(item), fuso)}`, valor: formatarPrecoCentavos(devidoNoAtendimento(item)) }));
  const abatido = sentido === "pagar" ? "Já pago" : "Já recebido";
  if (pendencia.jaPagoCentavos > 0) detalhes.push({ rotulo: abatido, valor: `− ${formatarPrecoCentavos(pendencia.jaPagoCentavos)}` });
  if (pendencia.outrosCentavos > 0) detalhes.push({ rotulo: "De períodos anteriores", valor: formatarPrecoCentavos(pendencia.outrosCentavos) });
  return {
    situacao: sentido === "pagar" ? "a_pagar" : "a_receber",
    rotuloSituacao: ROTULO_SITUACAO[sentido === "pagar" ? "a_pagar" : "a_receber"],
    titulo: pendencia.nome,
    subtitulo,
    valor: formatarPrecoCentavos(pendencia.valorCentavos),
    quando: primeiro ? dataHora(quandoNaComposicao(primeiro), fuso) : null,
    // Só a EMPRESA registra pagamentos: o profissional que deve vê a linha, sem botão.
    podePagar: sentido === "pagar" && meuLado === "empresa",
    detalhes,
  };
}

/* ---------- Indicadores e filtros ---------- */

export interface Indicador {
  id: string;
  rotulo: string;
  valor: string;
  // Explica o que não é do período (o saldo pendente é acumulado).
  ajuda?: string;
  // Rótulo curto na tela com ícone (a comissão: prédio + "Comissão"); o leitor de tela ouve o nome completo.
  icone?: "empresa";
  rotuloAcessivel?: string;
}

const COMISSAO = { id: "comissao-empresa", rotulo: "Comissão", icone: "empresa", rotuloAcessivel: "Comissão da empresa" } as const;

const AJUDA_SALDO = "Saldo acumulado até hoje, de todos os períodos.";

/** A faixa de indicadores (sem cards): o período selecionado e, em A pagar/A receber, o saldo acumulado. */
export function indicadoresDoPainel(totais: TotaisFinanceiros, meuLado: LadoFinanceiro): Indicador[] {
  const real = formatarPrecoCentavos;
  const { saldoTotal } = totais;
  const lista: Indicador[] = [{ id: "concluidos", rotulo: "Concluídos", valor: String(totais.atendimentos) }];
  if (meuLado === "empresa") {
    lista.push({ id: "recebido-clientes", rotulo: "Recebido dos clientes", valor: real(totais.recebidoEmpresaCentavos) });
    lista.push({ ...COMISSAO, valor: real(totais.comissaoCentavos) });
  } else {
    // O profissional não vê o indicador "Comissão" (só apresentação: os totais e os cálculos não mudam).
    lista.push({ id: "ganhos-apurados", rotulo: "Ganhos apurados", valor: real(totais.liquidoProfissionalCentavos) });
  }
  if (totais.descontosCentavos > 0) lista.push({ id: "descontos", rotulo: "Descontos", valor: real(totais.descontosCentavos) });
  // O sentido principal sempre aparece; o contrário (condições antigas) só enquanto houver saldo.
  const principal = meuLado === "empresa" ? "pagar" : "receber";
  for (const sentido of [principal, principal === "pagar" ? "receber" : "pagar"] as const) {
    const saldo = sentido === "pagar" ? saldoTotal.aPagarCentavos : saldoTotal.aReceberCentavos;
    if (sentido !== principal && saldo <= 0) continue;
    lista.push({ id: sentido === "pagar" ? "saldo-pagar" : "saldo-receber", rotulo: sentido === "pagar" ? "A pagar" : "A receber", valor: real(saldo), ajuda: AJUDA_SALDO });
  }
  lista.push({ id: "acertado", rotulo: meuLado === "empresa" ? "Já pago" : "Já recebido", valor: real(totais.acertadoCentavos) });
  // Correção de pagamento já entra em "Já pago"; aqui ficam os outros ajustes, com o mesmo sinal do extrato.
  if (totais.ajustesCentavos !== 0) lista.push({ id: "ajustes", rotulo: "Ajustes", ajuda: "Ajustes do período (fora as correções de pagamento), com o mesmo sinal do extrato.", valor: `${sinalDoAjusteNoExtrato(totais.ajustesCentavos)} ${real(Math.abs(totais.ajustesCentavos))}` });
  return lista;
}

export type FiltroExtrato = "todos" | "a_pagar" | "a_receber" | "pagos" | "recebidos";

export const ROTULO_FILTRO: Record<FiltroExtrato, string> = { todos: "Todos", a_pagar: "A pagar", a_receber: "A receber", pagos: "Pagos", recebidos: "Recebidos" };

/** Só os filtros que fazem sentido para quem olha (o sentido contrário só com saldo de condição antiga). */
export function filtrosDoExtrato(meuLado: LadoFinanceiro, saldo: { aPagarCentavos: number; aReceberCentavos: number }): FiltroExtrato[] {
  if (meuLado === "empresa") return ["todos", "a_pagar", ...(saldo.aReceberCentavos > 0 ? (["a_receber"] as const) : []), "pagos", "recebidos"];
  return ["todos", "a_receber", ...(saldo.aPagarCentavos > 0 ? (["a_pagar", "pagos"] as const) : []), "recebidos"];
}

/** O tipo pedido ao servidor para cada filtro (o resto do recorte é na tela). */
export function tipoDoFiltro(filtro: FiltroExtrato, meuLado: LadoFinanceiro): FiltroLancamento | undefined {
  if (filtro === "a_pagar" || filtro === "a_receber") return "atendimento";
  if (filtro === "pagos") return "acerto";
  // Recebidos: a empresa recebe dos clientes (atendimentos) e, em condições antigas, dos profissionais (acertos).
  if (filtro === "recebidos") return meuLado === "empresa" ? undefined : "acerto";
  return undefined;
}

export const linhaNoFiltro = (linha: Pick<LinhaExtrato, "natureza">, filtro: FiltroExtrato) => filtro === "todos" || (filtro === "pagos" && linha.natureza === "saida") || (filtro === "recebidos" && linha.natureza === "entrada");

export const pendenciaNoFiltro = (pendencia: Pick<Pendencia, "sentido">, filtro: FiltroExtrato) => filtro === "todos" || (filtro === "a_pagar" && pendencia.sentido === "pagar") || (filtro === "a_receber" && pendencia.sentido === "receber");

/** Um pedido de ajuste em uma frase, de quem olha (o pedido é sempre a favor de quem pediu; "estorno" antigo também é ajuste). */
export function textoDoPedido(pedido: Pick<PedidoCorrecao, "valorCentavos" | "podeResponder" | "outraParteNome">): string {
  const valor = formatarPrecoCentavos(pedido.valorCentavos);
  return pedido.podeResponder ? `${pedido.outraParteNome} pediu um ajuste de ${valor} a favor de ${pedido.outraParteNome}. Só vale se você aceitar.` : `Ajuste de ${valor} a seu favor aguardando o aceite de ${pedido.outraParteNome}.`;
}

/* ---------- Ajuste ---------- */

/** O saldo da conta de quem olha: positivo = a receber, negativo = a pagar. */
export const saldoParaMim = (saldo: { aPagarCentavos: number; aReceberCentavos: number }) => saldo.aReceberCentavos - saldo.aPagarCentavos;

/** O valor do ajuste só precisa ser maior que zero na tela; os limites da conta quem confere é o servidor. */
export const erroDoValorDoAjuste = (centavos: number | null): string | null => (!centavos || centavos <= 0 ? "Informe um valor maior que zero." : null);

/** Sem acento e em minúsculas: "Cláudia" acha "claudia" e vice-versa. */
const paraBusca = (texto: string) => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

/*
 * PROFISSIONAL DO AJUSTE: a mesma pesquisa por nome ou @usuario do Jaaa, enquanto se digita, mas SÓ entre os
 * profissionais vinculados à empresa (as contas do financeiro) — ninguém de fora aparece. "@cla" procura no @usuario;
 * sem @, no nome e no @usuario. Os que começam com o termo vêm antes; no máximo 6 sugestões.
 */
export function profissionaisDaBusca<T extends Pick<ContaDoVinculo, "vinculoId" | "outraParteNome" | "outraParteUsuario">>(contas: readonly T[], termo: string): T[] {
  const limpo = paraBusca(termo);
  if (!limpo) return [];
  const peloUsuario = limpo.startsWith("@");
  const alvo = limpo.replace(/^@/, "");
  if (!alvo) return contas.slice(0, 6);
  const pontuar = (conta: T) => {
    const usuario = paraBusca(conta.outraParteUsuario);
    const nome = paraBusca(conta.outraParteNome);
    if (usuario.startsWith(alvo) || (!peloUsuario && nome.startsWith(alvo))) return 0;
    if (usuario.includes(alvo) || (!peloUsuario && nome.includes(alvo))) return 1;
    return null;
  };
  return contas
    .map((conta) => ({ conta, pontos: pontuar(conta) }))
    .filter((item): item is { conta: T; pontos: number } => item.pontos !== null)
    .sort((a, b) => a.pontos - b.pontos || a.conta.outraParteNome.localeCompare(b.conta.outraParteNome, "pt-BR"))
    .slice(0, 6)
    .map((item) => item.conta);
}

const MAXIMO_DIGITOS_REAIS = 7;

/*
 * O campo de valor em reais, como se digita no Brasil: só dígitos, vírgula decimal e até duas casas. Ponto vira
 * vírgula quando é claramente decimal ("10.5"); senão é separador de milhar e some. Sinal de menos nunca entra.
 * `centavos` sai por TEXTO, sem número fracionário.
 */
export function valorDoCampo(texto: string): { texto: string; centavos: number | null } {
  let limpo = texto.replace(/[^\d.,]/g, "");
  if (limpo.includes(",")) limpo = limpo.replace(/\./g, "");
  else if (/^\d*\.\d{1,2}$/.test(limpo)) limpo = limpo.replace(".", ",");
  else limpo = limpo.replace(/\./g, "");
  const [inteiroBruto = "", ...resto] = limpo.split(",");
  const inteiro = inteiroBruto.replace(/^0+(?=\d)/, "").slice(0, MAXIMO_DIGITOS_REAIS);
  const temVirgula = resto.length > 0;
  const decimais = resto.join("").slice(0, 2);
  const textoFinal = temVirgula ? `${inteiro || "0"},${decimais}` : inteiro;
  if (!textoFinal) return { texto: "", centavos: null };
  return { texto: textoFinal, centavos: Number(inteiro || "0") * 100 + Number(decimais.padEnd(2, "0")) };
}

/** "1234,5" → "1.234,50" (ao sair do campo). */
export const formatarCampoDeValor = (centavos: number | null) => (centavos === null ? "" : formatarPrecoCentavos(centavos).replace(/^R\$\s?/, ""));

/** O motivo como pode ficar: uma linha só (quebra vira espaço) e no máximo 100 caracteres, espaços contam. */
export const motivoDoCampo = (texto: string) => texto.replace(/[\r\n]+/g, " ").slice(0, MAXIMO_MOTIVO_AJUSTE);

export const textoDosRestantes = (motivo: string) => {
  const restantes = Math.max(0, MAXIMO_MOTIVO_AJUSTE - motivo.length);
  return `${restantes} ${restantes === 1 ? "caractere restante" : "caracteres restantes"}`;
};

/** Motivo curto demais (o servidor pede 3 letras); vazio pode. */
export const erroDoMotivo = (motivo: string) => (motivo.trim().length > 0 && motivo.trim().length < 3 ? "Use pelo menos 3 caracteres ou deixe em branco." : null);

/** Reais digitados para o acerto: inteiros, sem conta com número fracionário. */
export const valorDigitado = (texto: string): number | null => {
  const valor = interpretarPrecoDigitado(texto);
  return valor && valor > 0 ? valor : null;
};
