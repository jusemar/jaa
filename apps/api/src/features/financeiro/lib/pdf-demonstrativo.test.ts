import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DemonstrativoFinanceiro, LancamentoFinanceiro, TotaisFinanceiros } from "@jaa/contratos";
import { caber, gerarPdfDemonstrativo, larguraDoTexto, linhaDoPdf, montarPdf, resumoDoPdf, situacaoDoSaldo } from "./pdf-demonstrativo.js";

const texto = (pdf: Buffer) => pdf.toString("latin1");
const FUSO = "America/Sao_Paulo";

/** A tabela de referências do PDF: cada entrada precisa cair exatamente no objeto dela, senão leitores reclamam. */
function conferirReferencias(pdf: Buffer) {
  const conteudo = texto(pdf);
  const inicio = Number(/startxref\n(\d+)\n%%EOF/.exec(conteudo)?.[1]);
  assert.equal(conteudo.slice(inicio, inicio + 4), "xref");
  const linhas = conteudo.slice(inicio).split("\n");
  const total = Number(linhas[1]?.split(" ")[1]);
  for (let id = 1; id < total; id += 1) {
    const posicao = Number(linhas[2 + id]?.slice(0, 10));
    assert.equal(conteudo.slice(posicao, posicao + `${id} 0 obj`.length), `${id} 0 obj`, `objeto ${id}`);
  }
  return total;
}

const totais = (extra: Partial<TotaisFinanceiros> = {}): TotaisFinanceiros => ({
  atendimentos: 1,
  brutoCentavos: 4000,
  descontosCentavos: 0,
  cobradoCentavos: 4000,
  comissaoCentavos: 1600,
  liquidoProfissionalCentavos: 2400,
  recebidoEmpresaCentavos: 4000,
  recebidoProfissionalCentavos: 0,
  acertadoCentavos: 1000,
  ajustesCentavos: 0,
  aReceberCentavos: 0,
  aPagarCentavos: 2400,
  saldoTotal: { aPagarCentavos: 1400, aReceberCentavos: 0 },
  ...extra,
});

const demonstrativo = (lado: "empresa" | "profissional" = "empresa"): DemonstrativoFinanceiro => ({
  lado,
  titular: lado === "empresa" ? "Barbearia Top" : "Cláudia",
  de: "2026-11-01",
  ate: "2026-11-30",
  hoje: "2026-11-29",
  fusoHorario: FUSO,
  totais: totais(),
  vinculos: [],
});

const base = {
  vinculoId: "00000000-0000-7000-8000-000000000001",
  data: "2026-11-28",
  em: "2026-11-29T00:35:00.000Z",
  motivo: null,
  observacao: null,
  originalId: null,
  originalTipo: null,
  estornadoCentavos: 0,
  podeEstornar: false,
  podePedirEstorno: false,
  aceitoPor: null,
  aceitoEm: null,
  atendimento: null,
} as const;

const snapshot = {
  id: "00000000-0000-7000-8000-000000000010",
  agendamentoId: "00000000-0000-7000-8000-000000000011",
  vinculoId: base.vinculoId,
  versaoCondicoes: 1,
  clienteNome: "Cliente (João)",
  profissionalNome: "Cláudia",
  empresaNome: "Barbearia Top",
  recebedor: "empresa" as const,
  formaPagamento: "debito" as const,
  brutoCentavos: 4000,
  descontoCentavos: 0,
  cobradoCentavos: 4000,
  comissaoCentavos: 1600,
  profissionalCentavos: 2400,
  desconto: null,
  concluidoEm: "2026-11-29T00:29:00.000Z",
  concluidoPor: "empresa" as const,
  itens: [{ tipo: "principal" as const, nome: "Corte masculino", precoCentavos: 4000, descontoCentavos: 0, cobradoCentavos: 4000, regra: { tipo: "percentual" as const, percentualBp: 4000 }, regraOrigem: "padrao" as const, comissaoCentavos: 1600 }],
};

const atendimento: LancamentoFinanceiro = { ...base, id: "00000000-0000-7000-8000-000000000020", tipo: "atendimento", valorCentavos: 2400, aFavorDe: "profissional", efeitoParaMimCentavos: -2400, autor: "empresa", outraParteNome: "Cláudia", forma: null, pagador: null, atendimento: snapshot };
const pagamento: LancamentoFinanceiro = { ...base, id: "00000000-0000-7000-8000-000000000021", tipo: "acerto", valorCentavos: 1000, aFavorDe: "empresa", efeitoParaMimCentavos: 1000, autor: "empresa", outraParteNome: "Cláudia", forma: "pix", pagador: "empresa" };
const ajuste: LancamentoFinanceiro = { ...base, id: "00000000-0000-7000-8000-000000000022", tipo: "ajuste", valorCentavos: 1000, aFavorDe: "empresa", efeitoParaMimCentavos: 1000, autor: "profissional", outraParteNome: "Cláudia", forma: null, pagador: null, motivo: "Pix a mais", aceitoPor: null };

describe("PDF do demonstrativo: estrutura", () => {
  it("é um PDF bem formado, com a referência certa de cada objeto (3 fontes + página + conteúdo)", () => {
    const pdf = montarPdf([["BT /F1 10 Tf 40 800 Td (Oi) Tj ET"]]);
    assert.ok(texto(pdf).startsWith("%PDF-1.4"));
    assert.equal(conferirReferencias(pdf), 8);
  });
  it("sem conteúdo ainda gera uma página válida", () => {
    conferirReferencias(montarPdf([]));
  });
  it("acentos e pontuação em WinAnsi; parênteses escapados; o que não cabe vira ?", () => {
    const conteudo = texto(gerarPdfDemonstrativo({ demonstrativo: { ...demonstrativo(), titular: "Comissão (João) \\ 💈" }, lancamentos: [], naoListados: 0, vinculoFiltrado: null, agora: new Date("2026-11-29T15:00:00Z") }));
    assert.ok(conteudo.includes("Comiss\xe3o \\(Jo\xe3o\\) \\\\ ?"));
    assert.ok(conteudo.includes("\x96 R$") || !conteudo.includes("\u2212"), "o sinal de menos vira travessão do WinAnsi");
  });
  it("larguras da Helvetica: alinhar e cortar sem estourar a coluna", () => {
    assert.equal(larguraDoTexto("R$", "normal", 10), 12.78);
    assert.ok(larguraDoTexto("Ação", "negrito", 10) === larguraDoTexto("Acao", "negrito", 10));
    const cortado = caber("Corte masculino + barba + sobrancelha + hidratação", "negrito", 9.5, 120);
    assert.ok(cortado.endsWith("…") && larguraDoTexto(cortado, "negrito", 9.5) <= 120);
  });
});

describe("PDF do demonstrativo: conteúdo", () => {
  const agora = new Date("2026-11-29T15:40:00Z");
  it("cabeçalho, nota, saldo de hoje em destaque, resumo e lançamentos com data e hora na mesma linha", () => {
    const conteudo = texto(gerarPdfDemonstrativo({ demonstrativo: demonstrativo(), lancamentos: [ajuste, pagamento, atendimento], naoListados: 0, vinculoFiltrado: "Cláudia", agora }));
    for (const esperado of [
      "(Demonstrativo financeiro)",
      "Barbearia Top  \xb7  vis\xe3o da empresa  \xb7  com Cl\xe1udia",
      "Controle entre as partes. Nenhum valor foi movimentado pelo Jaaa.",
      "(01/11/2026 a 30/11/2026)",
      "Emitido em 29/11/2026 \xe0s 12:40",
      "SALDO EM ABERTO HOJE",
      "(R$ 14,00 a pagar)",
      "Remunera\xe7\xe3o da equipe",
      "(28/11/2026 21:29)",
      "(Pagamento a Cl\xe1udia)",
      "(Ajuste com Cl\xe1udia)",
      "(a seu favor \xb7 Pix a mais)",
      "P\xe1gina 1 de 1",
    ])
      assert.ok(conteudo.includes(esperado), esperado);
    // A ordem é a recebida (o servidor já manda do mais recente ao mais antigo).
    assert.ok(conteudo.indexOf("(Ajuste com Cl\xe1udia)") < conteudo.indexOf("(Pagamento a Cl\xe1udia)"));
    assert.ok(conteudo.indexOf("(Pagamento a Cl\xe1udia)") < conteudo.indexOf("(Corte masculino)"));
    assert.ok(!/estorno/i.test(conteudo), "para quem usa, é ajuste");
  });
  it("muitos lançamentos viram várias páginas, com cabeçalho da tabela e rodapé em todas", () => {
    const muitos = Array.from({ length: 60 }, (_, indice) => ({ ...pagamento, id: `00000000-0000-7000-8000-0000000001${String(indice).padStart(2, "0")}`, observacao: `Linha ${indice}` }));
    const pdf = gerarPdfDemonstrativo({ demonstrativo: demonstrativo(), lancamentos: muitos, naoListados: 3, vinculoFiltrado: null, agora });
    const paginas = Number(/\/Count (\d+)/.exec(texto(pdf))?.[1]);
    assert.ok(paginas >= 3);
    conferirReferencias(pdf);
    for (let indice = 0; indice < 60; indice += 1) assert.ok(texto(pdf).includes(`Pix \xb7 Linha ${indice})`), `linha ${indice}`);
    assert.equal(texto(pdf).split("(DATA)").length - 1, paginas);
    assert.ok(texto(pdf).includes(`P\xe1gina ${paginas} de ${paginas}`));
    assert.ok(texto(pdf).includes("E mais 3 lan\xe7amentos"));
  });
});

describe("PDF do demonstrativo: a mesma leitura da tela", () => {
  it("empresa: cliente pagou a ela (+), pagamento à profissional (−), ajuste com o lado favorecido", () => {
    assert.deepEqual(linhaDoPdf(atendimento, "empresa", FUSO), { quando: "28/11/2026 21:29", titulo: "Corte masculino", detalhe: "Cliente (João) · Cartão de débito · comissão R$ 16,00 · Cláudia R$ 24,00", tipo: "recebido", rotuloTipo: "Recebido", valor: "+ R$ 40,00" });
    assert.deepEqual([linhaDoPdf(pagamento, "empresa", FUSO).titulo, linhaDoPdf(pagamento, "empresa", FUSO).valor], ["Pagamento a Cláudia", "− R$ 10,00"]);
    // Cenário aprovado: a empresa pagou mais R$ 10 à Cláudia por fora (comissão 16 → 6). Sai para a empresa, entra para ela.
    const pagouMais = { ...ajuste, efeitoParaMimCentavos: 0, valorCentavos: 1000, aFavorDe: "profissional" as const, pagador: "empresa" as const, originalTipo: "atendimento" as const, motivo: "Ajuste entre as partes", atendimento: { ...atendimento.atendimento!, comissaoCentavos: 1600, profissionalCentavos: 2400 } };
    const daEmpresa = linhaDoPdf(pagouMais, "empresa", FUSO);
    assert.deepEqual([daEmpresa.titulo, daEmpresa.valor, daEmpresa.tipo, daEmpresa.rotuloTipo, daEmpresa.detalhe], ["Ajuste de pagamento a Cláudia", "− R$ 10,00", "pago", "Ajuste", "comissão de R$ 16,00 para R$ 6,00"]);
    const doOutroLado = linhaDoPdf({ ...pagouMais, outraParteNome: "Barbearia Top", motivo: "Bônus" }, "profissional", FUSO);
    assert.deepEqual([doOutroLado.titulo, doOutroLado.valor, doOutroLado.tipo, doOutroLado.detalhe], ["Ajuste de pagamento de Barbearia Top", "+ R$ 10,00", "recebido", "remuneração de R$ 24,00 para R$ 34,00 · Bônus"]);
    // O estorno antigo de pagamento é outra coisa: correção do saldo, com outro nome.
    const estornoAntigo = linhaDoPdf({ ...ajuste, tipo: "estorno", originalTipo: "acerto", pagador: "empresa", efeitoParaMimCentavos: -1000 }, "empresa", FUSO);
    assert.deepEqual([estornoAntigo.titulo, estornoAntigo.valor], ["Correção do pagamento a Cláudia", "+ R$ 10,00"]);
  });
  it("profissional: o atendimento é ganho apurado (sem sinal); o pagamento é o que entrou", () => {
    const ganho = linhaDoPdf({ ...atendimento, efeitoParaMimCentavos: 2400, outraParteNome: "Barbearia Top" }, "profissional", FUSO);
    assert.deepEqual([ganho.tipo, ganho.rotuloTipo, ganho.valor], ["ganho", "Ganho apurado", "R$ 24,00"]);
    const recebido = linhaDoPdf({ ...pagamento, efeitoParaMimCentavos: -1000, outraParteNome: "Barbearia Top" }, "profissional", FUSO);
    assert.deepEqual([recebido.titulo, recebido.valor], ["Pagamento de Barbearia Top", "+ R$ 10,00"]);
  });
  it("pagamento informado em outro dia: só a data informada", () => {
    assert.equal(linhaDoPdf({ ...pagamento, data: "2026-11-27" }, "empresa", FUSO).quando, "27/11/2026");
  });
  it("resumo com os nomes da faixa; saldo de hoje em uma frase", () => {
    assert.deepEqual(resumoDoPdf(totais(), "empresa").map((item) => item.rotulo), ["Atendimentos concluídos", "Recebido dos clientes", "Comissão da empresa", "Remuneração da equipe", "Já pago"]);
    assert.deepEqual(resumoDoPdf(totais({ ajustesCentavos: -1000 }), "profissional").at(-1), { rotulo: "Ajustes", valor: "+ R$ 10,00" });
    assert.deepEqual(situacaoDoSaldo({ aPagarCentavos: 0, aReceberCentavos: 0 }), { texto: "Contas em dia", emDia: true });
    assert.equal(situacaoDoSaldo({ aPagarCentavos: 0, aReceberCentavos: 1000 }).texto, "R$ 10,00 a receber");
  });
});
