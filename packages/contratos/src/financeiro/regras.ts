import * as z from "zod";
import { somarDias } from "../pedidos/periodo-pedidos.ts";
import { precoCentavosSchema } from "../produtos/produto.ts";

/*
 * FINANCEIRO ENTRE EMPRESA E PROFISSIONAL (0074) — CONTROLE DE OBRIGAÇÕES, nunca movimento de dinheiro: nada de
 * gateway, Pix, cartão, split ou saldo bancário. O servidor calcula; dinheiro é sempre CENTAVOS INTEIROS e
 * percentual é sempre PONTOS-BASE inteiros (2000 = 20%), para nenhuma conta passar por número fracionário.
 *
 * A comissão é uma CONDIÇÃO NEGOCIADA da proposta do vínculo (o mesmo mecanismo de aceite), vale para frente e
 * só vira dinheiro devido quando o atendimento é CONCLUÍDO: nesse instante nasce um snapshot imutável.
 */

export const TIPOS_COMISSAO = ["sem_comissao", "percentual", "fixo"] as const;
export const tipoComissaoSchema = z.enum(TIPOS_COMISSAO);
export type TipoComissao = z.infer<typeof tipoComissaoSchema>;

export const NOME_TIPO_COMISSAO: Record<TipoComissao, string> = { sem_comissao: "Sem comissão", percentual: "Percentual", fixo: "Valor fixo" };

export const PONTOS_BASE_INTEIRO = 10_000;

export const percentualBpSchema = z.number().int("Percentual inválido.").min(1, "O percentual deve ser maior que zero.").max(PONTOS_BASE_INTEIRO, "O percentual máximo é 100%.");

/** O que a empresa fica de cada serviço. Mantida em sincronia com os CHECKs de comissão da 0074. */
export const regraComissaoSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("sem_comissao") }).strict(),
  z.object({ tipo: z.literal("percentual"), percentualBp: percentualBpSchema }).strict(),
  z.object({ tipo: z.literal("fixo"), valorCentavos: precoCentavosSchema }).strict(),
]);
export type RegraComissao = z.infer<typeof regraComissaoSchema>;

export const QUEM_CONCEDE_DESCONTO = ["empresa", "profissional", "ambos"] as const;
export const quemConcedeDescontoSchema = z.enum(QUEM_CONCEDE_DESCONTO);
export type QuemConcedeDesconto = z.infer<typeof quemConcedeDescontoSchema>;

export const NOME_QUEM_CONCEDE_DESCONTO: Record<QuemConcedeDesconto, string> = { empresa: "A empresa", profissional: "O profissional", ambos: "Os dois" };

export const PERIODICIDADES_ACERTO = ["diario", "semanal", "quinzenal", "mensal"] as const;
export const periodicidadeAcertoSchema = z.enum(PERIODICIDADES_ACERTO);
export type PeriodicidadeAcerto = z.infer<typeof periodicidadeAcertoSchema>;

export const NOME_PERIODICIDADE_ACERTO: Record<PeriodicidadeAcerto, string> = { diario: "Diário", semanal: "Semanal", quinzenal: "Quinzenal", mensal: "Mensal" };

export const ladoFinanceiroSchema = z.enum(["empresa", "profissional"]);
export type LadoFinanceiro = z.infer<typeof ladoFinanceiroSchema>;

export const NOME_RECEBEDOR: Record<LadoFinanceiro, string> = { empresa: "A empresa recebe do cliente", profissional: "O profissional recebe do cliente" };

/** As condições financeiras de uma PROPOSTA: a regra padrão, quem recebe, descontos e a referência de acerto. */
export const condicoesFinanceirasSchema = z
  .object({
    comissao: regraComissaoSchema,
    recebedor: ladoFinanceiroSchema,
    desconto: z
      .object({
        quem: quemConcedeDescontoSchema,
        // Até quanto do valor do atendimento dá para conceder SEM o aceite do outro lado (0 = sempre pede).
        limitePercentualBp: z.number().int("Limite inválido.").min(0, "Limite inválido.").max(PONTOS_BASE_INTEIRO, "O limite máximo é 100%."),
      })
      .strict(),
    periodicidade: periodicidadeAcertoSchema,
  })
  .strict();
export type CondicoesFinanceiras = z.infer<typeof condicoesFinanceirasSchema>;

export const CONDICOES_FINANCEIRAS_PADRAO: CondicoesFinanceiras = { comissao: { tipo: "sem_comissao" }, recebedor: "empresa", desconto: { quem: "ambos", limitePercentualBp: 0 }, periodicidade: "mensal" };

export const FORMAS_PAGAMENTO_CLIENTE = ["dinheiro", "pix", "debito", "credito", "outro"] as const;
export const formaPagamentoClienteSchema = z.enum(FORMAS_PAGAMENTO_CLIENTE);
export type FormaPagamentoCliente = z.infer<typeof formaPagamentoClienteSchema>;

export const NOME_FORMA_PAGAMENTO_CLIENTE: Record<FormaPagamentoCliente, string> = { dinheiro: "Dinheiro", pix: "Pix", debito: "Cartão de débito", credito: "Cartão de crédito", outro: "Outro" };

export const FORMAS_ACERTO = ["pix", "dinheiro", "transferencia", "outro"] as const;
export const formaAcertoSchema = z.enum(FORMAS_ACERTO);
export type FormaAcerto = z.infer<typeof formaAcertoSchema>;

export const NOME_FORMA_ACERTO: Record<FormaAcerto, string> = { pix: "Pix", dinheiro: "Dinheiro", transferencia: "Transferência", outro: "Outro" };

/* ---------- Cálculo (só inteiros) ---------- */

/**
 * Rateia o desconto proporcionalmente pelo MAIOR RESTO: a soma das partes é EXATAMENTE o desconto e nenhuma parte
 * passa do valor do item. `BigInt` porque valor × desconto pode passar do inteiro seguro do JavaScript.
 */
export function ratearDesconto(valores: readonly number[], desconto: number): number[] {
  const total = valores.reduce((soma, valor) => soma + valor, 0);
  if (desconto === 0 || total === 0) return valores.map(() => 0);
  if (desconto > total) throw new RangeError("Desconto maior que o total.");
  const totalGrande = BigInt(total);
  const partes = valores.map((valor, indice) => {
    const produto = BigInt(valor) * BigInt(desconto);
    return { indice, parte: Number(produto / totalGrande), resto: produto % totalGrande };
  });
  let faltam = desconto - partes.reduce((soma, item) => soma + item.parte, 0);
  // Maior resto primeiro; empate pela ordem dos itens, para o resultado ser sempre o mesmo.
  const ordem = [...partes].sort((a, b) => (a.resto === b.resto ? a.indice - b.indice : a.resto > b.resto ? -1 : 1));
  for (const item of ordem) {
    if (faltam === 0) break;
    item.parte += 1;
    faltam -= 1;
  }
  return partes.map((item) => item.parte);
}

/** Percentual sobre o valor EFETIVAMENTE COBRADO, meio centavo para cima; fixo nunca passa do que foi cobrado. */
export function comissaoDoItem(regra: RegraComissao, cobradoCentavos: number): number {
  switch (regra.tipo) {
    case "sem_comissao":
      return 0;
    case "percentual":
      return Math.floor((cobradoCentavos * regra.percentualBp + PONTOS_BASE_INTEIRO / 2) / PONTOS_BASE_INTEIRO);
    case "fixo":
      return Math.min(regra.valorCentavos, cobradoCentavos);
  }
}

export type ItemParaCalculo = { nome: string; precoCentavos: number; regra: RegraComissao };

export type ItemCalculado = ItemParaCalculo & { descontoCentavos: number; cobradoCentavos: number; comissaoCentavos: number };

export type CalculoFinanceiro = {
  itens: ItemCalculado[];
  brutoCentavos: number;
  descontoCentavos: number;
  cobradoCentavos: number;
  comissaoCentavos: number;
  profissionalCentavos: number;
};

/** O cálculo do atendimento inteiro: desconto rateado e comissão item a item. As somas fecham por construção. */
export function calcularAtendimento(itens: readonly ItemParaCalculo[], descontoCentavos: number): CalculoFinanceiro {
  const descontos = ratearDesconto(
    itens.map((item) => item.precoCentavos),
    descontoCentavos,
  );
  const calculados = itens.map((item, indice) => {
    const desconto = descontos[indice] ?? 0;
    const cobrado = item.precoCentavos - desconto;
    return { ...item, descontoCentavos: desconto, cobradoCentavos: cobrado, comissaoCentavos: comissaoDoItem(item.regra, cobrado) };
  });
  const somar = (campo: "precoCentavos" | "descontoCentavos" | "cobradoCentavos" | "comissaoCentavos") => calculados.reduce((soma, item) => soma + item[campo], 0);
  const cobrado = somar("cobradoCentavos");
  const comissao = somar("comissaoCentavos");
  return { itens: calculados, brutoCentavos: somar("precoCentavos"), descontoCentavos: somar("descontoCentavos"), cobradoCentavos: cobrado, comissaoCentavos: comissao, profissionalCentavos: cobrado - comissao };
}

/*
 * SALDO DO VÍNCULO: um único número com sinal, sempre pela mesma convenção.
 *   positivo = a EMPRESA deve ao PROFISSIONAL;   negativo = o PROFISSIONAL deve à EMPRESA.
 * Quem recebeu do cliente ficou com a parte do outro: é essa parte que vira obrigação.
 */
export const efeitoDoAtendimento = (recebedor: LadoFinanceiro, calculo: Pick<CalculoFinanceiro, "comissaoCentavos" | "profissionalCentavos">) =>
  recebedor === "empresa" ? calculo.profissionalCentavos : -calculo.comissaoCentavos;

/** Quem paga um acerto de `valor`: quem deve no saldo. Pagar reduz a dívida. */
export const efeitoDoAcerto = (saldoCentavos: number, valorCentavos: number) => (saldoCentavos > 0 ? -valorCentavos : valorCentavos);

export const pagadorDoSaldo = (saldoCentavos: number): LadoFinanceiro => (saldoCentavos > 0 ? "empresa" : "profissional");

/** Ajuste a favor de um lado: a favor do profissional soma (a empresa deve mais); a favor da empresa subtrai. */
export const efeitoDoAjuste = (aFavorDe: LadoFinanceiro, valorCentavos: number) => (aFavorDe === "profissional" ? valorCentavos : -valorCentavos);

/** O saldo do ponto de vista de quem olha: positivo = tem a receber; negativo = tem a pagar. */
export const saldoDoPontoDeVista = (lado: LadoFinanceiro, saldoCentavos: number) => (lado === "profissional" ? saldoCentavos : -saldoCentavos);

export const outroLadoFinanceiro = (lado: LadoFinanceiro): LadoFinanceiro => (lado === "empresa" ? "profissional" : "empresa");

/** O desconto cabe no que este lado pode conceder sozinho? Comparação exata, em inteiros. */
export const descontoDentroDoLimite = (valorCentavos: number, totalCentavos: number, limitePercentualBp: number) => valorCentavos * PONTOS_BASE_INTEIRO <= limitePercentualBp * totalCentavos;

export const ladoPodeConcederDesconto = (quem: QuemConcedeDesconto, lado: LadoFinanceiro) => quem === "ambos" || quem === lado;

/* ---------- Período de referência (organização; nunca fecha nem congela nada) ---------- */

const doisDigitos = (valor: number) => String(valor).padStart(2, "0");

function diasNoMes(ano: number, mes: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

/** O período de acerto em que `hoje` cai: dia, semana (segunda a domingo), quinzena (1–15 / 16–fim) ou mês. */
export function periodoDeAcerto(periodicidade: PeriodicidadeAcerto, hoje: string): { de: string; ate: string } {
  const ano = Number(hoje.slice(0, 4));
  const mes = Number(hoje.slice(5, 7));
  const dia = Number(hoje.slice(8, 10));
  const prefixo = `${ano}-${doisDigitos(mes)}`;
  switch (periodicidade) {
    case "diario":
      return { de: hoje, ate: hoje };
    case "semanal": {
      // getUTCDay: 0 = domingo; a semana do Jaaa começa na segunda.
      const recuo = (new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay() + 6) % 7;
      return { de: somarDias(hoje, -recuo), ate: somarDias(hoje, 6 - recuo) };
    }
    case "quinzenal":
      return dia <= 15 ? { de: `${prefixo}-01`, ate: `${prefixo}-15` } : { de: `${prefixo}-16`, ate: `${prefixo}-${doisDigitos(diasNoMes(ano, mes))}` };
    case "mensal":
      return { de: `${prefixo}-01`, ate: `${prefixo}-${doisDigitos(diasNoMes(ano, mes))}` };
  }
}

/** "R$ 1.234,56" em qualquer lugar sem Intl à mão (demonstrativo em PDF, avisos). */
export function formatarCentavos(centavos: number): string {
  const absoluto = Math.abs(centavos);
  const reais = String(Math.floor(absoluto / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${centavos < 0 ? "-" : ""}R$ ${reais},${String(absoluto % 100).padStart(2, "0")}`;
}

/**
 * O que um lançamento significa para quem olha, sem linguagem contábil. No acerto, o efeito positivo é a dívida de
 * quem olha diminuindo (ele pagou); nos outros, é dinheiro que passa a ser dele.
 */
export function rotuloDoEfeito(tipo: "atendimento" | "acerto" | "ajuste" | "estorno", efeitoParaMimCentavos: number): string {
  if (efeitoParaMimCentavos === 0) return "Sem valor a repassar";
  if (tipo === "acerto") return efeitoParaMimCentavos > 0 ? "Você pagou" : "Você recebeu";
  return efeitoParaMimCentavos > 0 ? "A receber" : "A pagar";
}
