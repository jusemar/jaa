import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MOTIVO_PADRAO_AJUSTE, type LancamentoFinanceiro } from "@jaa/contratos";
import {
  condicoesDoRascunhoFinanceiro,
  dataCurta,
  dataDigitada,
  dataHora,
  detalhesDaLinha,
  filtrosDoExtrato,
  frasesDasCondicoes,
  indicadoresDoPainel,
  linhaDaPendencia,
  linhaDoExtrato,
  linhaNoFiltro,
  motivoInformado,
  opcoesDePeriodo,
  pendenciaNoFiltro,
  profissionaisDaBusca,
  pendenciasDoExtrato,
  percentualParaPontosBase,
  pontosBaseParaCampo,
  rascunhoFinanceiroDe,
  regraDoRascunho,
  erroDoMotivo,
  erroDoValorDoAjuste,
  formatarCampoDeValor,
  motivoDoCampo,
  saldoParaMim,
  textoDosRestantes,
  valorDoCampo,
  textoDaRegra,
  textoDoEfeito,
  textoDoPedido,
  textoDoPeriodo,
  tipoDoFiltro,
  tituloDoLancamento,
  valorDigitado,
} from "./financeiro";

describe("percentual sem número fracionário", () => {
  it("texto vira pontos-base exatos", () => {
    assert.equal(percentualParaPontosBase("20"), 2000);
    assert.equal(percentualParaPontosBase("12,5"), 1250);
    assert.equal(percentualParaPontosBase("0,07"), 7);
    assert.equal(percentualParaPontosBase("33.33"), 3333);
    assert.equal(percentualParaPontosBase("100"), 10000);
  });
  it("recusa o que não é percentual", () => {
    for (const texto of ["", "abc", "101", "1,234", "-5"]) assert.equal(percentualParaPontosBase(texto), null);
  });
  it("e volta para o campo", () => {
    assert.equal(pontosBaseParaCampo(2000), "20");
    assert.equal(pontosBaseParaCampo(1250), "12,5");
    assert.equal(pontosBaseParaCampo(7), "0,07");
  });
});

describe("rascunho", () => {
  it("sem condições começa sem combinar; com elas, carrega o que vale", () => {
    assert.equal(rascunhoFinanceiroDe(null).combinar, false);
    const condicoes = { comissao: { tipo: "percentual", percentualBp: 1500 }, recebedor: "profissional", desconto: { quem: "empresa", limitePercentualBp: 1000 }, periodicidade: "semanal" } as const;
    const rascunho = rascunhoFinanceiroDe(condicoes);
    assert.equal(rascunho.combinar, true);
    // Recarrega o que vale (inclusive o recebedor antigo, para a tela avisar), mas a proposta NOVA sai com a empresa.
    assert.equal(rascunho.recebedor, "profissional");
    assert.deepEqual(condicoesDoRascunhoFinanceiro(rascunho), { ok: true, condicoes: { ...condicoes, recebedor: "empresa" } });
  });
  it("erros em linguagem de quem usa", () => {
    assert.equal(regraDoRascunho({ tipo: "percentual", percentual: "", fixo: "" }).ok, false);
    assert.equal(regraDoRascunho({ tipo: "fixo", percentual: "", fixo: "0" }).ok, false);
    assert.deepEqual(regraDoRascunho({ tipo: "fixo", percentual: "", fixo: "30,00" }), { ok: true, regra: { tipo: "fixo", valorCentavos: 3000 } });
    assert.equal(condicoesDoRascunhoFinanceiro({ ...rascunhoFinanceiroDe(null), descontoLimite: "abc" }).ok, false);
  });
  it("frases com exceções", () => {
    const frases = frasesDasCondicoes({ comissao: { tipo: "percentual", percentualBp: 2000 }, recebedor: "empresa", desconto: { quem: "ambos", limitePercentualBp: 1000 }, periodicidade: "mensal" }, [
      { nome: "Barba", comissao: { tipo: "percentual", percentualBp: 1500 } },
      { nome: "Corte", comissao: null },
    ]);
    assert.ok(frases.includes("Comissão da empresa: 20%"));
    assert.ok(frases.includes("Barba: 15%"));
    assert.ok(!frases.some((frase) => frase.startsWith("Corte")));
    assert.ok(frases.includes("A empresa recebe do cliente"));
    assert.equal(textoDaRegra({ tipo: "sem_comissao" }), "Sem comissão");
  });
});

describe("período e lançamentos", () => {
  it("atalhos de período e o intervalo como texto único", () => {
    const opcoes = opcoesDePeriodo("2026-10-20");
    assert.deepEqual(opcoes.map((opcao) => opcao.rotulo), ["Hoje", "Ontem", "Esta semana", "Este mês", "Mês anterior", "Últimos 30 dias"]);
    const por = Object.fromEntries(opcoes.map((opcao) => [opcao.id, [opcao.de, opcao.ate]]));
    assert.deepEqual(por.ontem, ["2026-10-19", "2026-10-19"]);
    assert.deepEqual(por.semana, ["2026-10-19", "2026-10-25"]);
    assert.deepEqual(por.anterior, ["2026-09-01", "2026-09-30"]);
    assert.deepEqual(por.ultimos30, ["2026-09-21", "2026-10-20"]);
    assert.equal(textoDoPeriodo({ de: "2026-11-01", ate: "2026-11-30" }), "01/11/2026 a 30/11/2026");
    assert.equal(textoDoPeriodo({ de: "2026-11-29", ate: "2026-11-29" }), "29/11/2026");
    assert.equal(dataCurta("2026-10-20"), "20/10/2026");
    assert.equal(dataDigitada("01/11/2026"), "2026-11-01");
    assert.equal(dataDigitada("31/02/2026"), null);
    assert.equal(dataDigitada("2026-11-01"), null);
  });
  it("a receber, a pagar e acerto sem linguagem contábil", () => {
    assert.deepEqual(textoDoEfeito({ tipo: "atendimento", efeitoParaMimCentavos: 8000 }), { texto: "A receber R$ 80,00", tom: "receber" });
    assert.deepEqual(textoDoEfeito({ tipo: "atendimento", efeitoParaMimCentavos: -2000 }), { texto: "A pagar R$ 20,00", tom: "pagar" });
    assert.equal(textoDoEfeito({ tipo: "atendimento", efeitoParaMimCentavos: 0 }).tom, "neutro");
    assert.equal(textoDoEfeito({ tipo: "acerto", efeitoParaMimCentavos: 5000 }).texto, "Você pagou R$ 50,00");
    assert.equal(textoDoEfeito({ tipo: "acerto", efeitoParaMimCentavos: -5000 }).texto, "Você recebeu R$ 50,00");
  });
  it("pedido de ajuste, de cada lado", () => {
    const pedido = { tipo: "ajuste", valorCentavos: 500, outraParteNome: "João" } as const;
    assert.equal(textoDoPedido({ ...pedido, podeResponder: true }), "João pediu um ajuste de R$ 5,00 a favor de João. Só vale se você aceitar.");
    assert.equal(textoDoPedido({ ...pedido, podeResponder: false }), "Ajuste de R$ 5,00 a seu favor aguardando o aceite de João.");
  });
  it("títulos", () => {
    const base = { tipo: "acerto", pagador: "empresa", autor: "empresa", atendimento: null } as unknown as LancamentoFinanceiro;
    assert.equal(tituloDoLancamento(base), "Acerto pago pela empresa");
    assert.equal(tituloDoLancamento({ ...base, tipo: "estorno", autor: "profissional" }), "Estorno registrado pelo profissional");
  });
  it("valor digitado", () => {
    assert.equal(valorDigitado("800,00"), 80000);
    assert.equal(valorDigitado("0"), null);
    assert.equal(valorDigitado("x"), null);
  });
});

describe("extrato: entrada, saída, pendente e ajuste, com data e hora na mesma linha", () => {
  const FUSO = "America/Sao_Paulo";
  const base = {
    vinculoId: "00000000-0000-7000-8000-000000000010",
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
  };
  const snapshot = {
    id: "00000000-0000-7000-8000-000000000020",
    agendamentoId: "00000000-0000-7000-8000-000000000021",
    vinculoId: base.vinculoId,
    versaoCondicoes: 1,
    clienteNome: "Cliente barbearia",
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
  const atendimento = (efeito: number, outra: string): LancamentoFinanceiro => ({ ...base, id: "00000000-0000-7000-8000-000000000030", tipo: "atendimento", valorCentavos: 2400, aFavorDe: "profissional", efeitoParaMimCentavos: efeito, autor: "empresa", outraParteNome: outra, forma: null, pagador: null, atendimento: snapshot });
  const pagamento = (efeito: number, outra: string): LancamentoFinanceiro => ({ ...base, id: "00000000-0000-7000-8000-000000000031", tipo: "acerto", valorCentavos: 2400, aFavorDe: "empresa", efeitoParaMimCentavos: efeito, autor: "empresa", outraParteNome: outra, forma: "pix", pagador: "empresa" });

  it("data e hora no fuso, NA MESMA LINHA", () => {
    assert.equal(dataHora("2026-11-29T00:35:00.000Z", FUSO), "28/11/2026 às 21:35");
  });

  it("empresa: o cliente pagou a ela (entrada +) e o repasse à profissional é saída (−)", () => {
    const cliente = linhaDoExtrato(atendimento(-2400, "Cláudia"), "empresa", FUSO);
    assert.deepEqual([cliente.natureza, cliente.titulo, cliente.subtitulo, cliente.valor, cliente.quando], ["entrada", "Corte masculino", "Cliente barbearia · Cartão de débito", "+ R$ 40,00", "28/11/2026 às 21:29"]);
    const repasse = linhaDoExtrato(pagamento(2400, "Cláudia"), "empresa", FUSO);
    assert.deepEqual([repasse.natureza, repasse.titulo, repasse.subtitulo, repasse.valor, repasse.quando], ["saida", "Pagamento a Cláudia", "Pix", "− R$ 24,00", "28/11/2026 às 21:35"]);
  });

  it("profissional: ganho apurado NÃO é entrada; o pagamento registrado pela empresa é a entrada (uma vez só)", () => {
    const ganho = linhaDoExtrato(atendimento(2400, "Barbearia Top"), "profissional", FUSO);
    assert.deepEqual([ganho.natureza, ganho.valor, ganho.rotuloSituacao, ganho.titulo, ganho.subtitulo], ["pendente", "R$ 24,00", "Ganho apurado", "Corte masculino", "Barbearia Top · Cliente barbearia"]);
    const recebido = linhaDoExtrato(pagamento(-2400, "Barbearia Top"), "profissional", FUSO);
    assert.deepEqual([recebido.natureza, recebido.titulo, recebido.subtitulo, recebido.valor, recebido.rotuloSituacao], ["entrada", "Pagamento de Barbearia Top", "Pix", "+ R$ 24,00", "Recebido"]);
  });

  it("condição antiga (profissional recebia do cliente): entrada para ele, comissão a receber para a empresa", () => {
    const antigo = { ...atendimento(1600, "Cláudia"), atendimento: { ...snapshot, recebedor: "profissional" as const } };
    assert.equal(linhaDoExtrato(antigo, "empresa", FUSO).natureza, "pendente");
    assert.equal(linhaDoExtrato({ ...antigo, efeitoParaMimCentavos: -1600 }, "profissional", FUSO).natureza, "entrada");
  });

  it("cenário aprovado: a empresa pagou mais R$ 10 por fora — uma linha, como pagamento, com a divisão anterior e a nova", () => {
    // A API entrega o ajuste de remuneração com efeito zero no saldo e o atendimento com a divisão ANTES dele.
    const pagouMais = (outra: string): LancamentoFinanceiro => ({ ...pagamento(0, outra), id: "00000000-0000-7000-8000-000000000040", tipo: "ajuste", valorCentavos: 1000, aFavorDe: "profissional", efeitoParaMimCentavos: 0, forma: null, pagador: "empresa", originalTipo: "atendimento", originalId: "00000000-0000-7000-8000-000000000030", motivo: MOTIVO_PADRAO_AJUSTE, atendimento: snapshot });
    const daEmpresa = linhaDoExtrato(pagouMais("Cláudia"), "empresa", FUSO);
    assert.deepEqual([daEmpresa.natureza, daEmpresa.situacao, daEmpresa.rotuloSituacao, daEmpresa.titulo, daEmpresa.subtitulo, daEmpresa.valor, daEmpresa.quando], ["saida", "pago", "Ajuste", "Ajuste de pagamento a Cláudia", "", "− R$ 10,00", "28/11/2026 às 21:35"]);
    assert.deepEqual(detalhesDaLinha(pagouMais("Cláudia"), "empresa", FUSO), [
      { rotulo: "Comissão anterior", valor: "R$ 16,00" },
      { rotulo: "Comissão após ajuste", valor: "R$ 6,00" },
    ]);
    const daProfissional = linhaDoExtrato(pagouMais("Barbearia Top"), "profissional", FUSO);
    assert.deepEqual([daProfissional.natureza, daProfissional.situacao, daProfissional.titulo, daProfissional.valor], ["entrada", "recebido", "Ajuste de pagamento de Barbearia Top", "+ R$ 10,00"]);
    assert.deepEqual(detalhesDaLinha({ ...pagouMais("Barbearia Top"), motivo: "Bônus" }, "profissional", FUSO), [
      { rotulo: "Remuneração anterior", valor: "R$ 24,00" },
      { rotulo: "Remuneração após ajuste", valor: "R$ 34,00" },
      { rotulo: "Motivo", valor: "Bônus" },
    ]);
    // Entra nos filtros pela natureza: pago para a empresa, recebido para a profissional.
    assert.deepEqual([linhaNoFiltro(daEmpresa, "pagos"), linhaNoFiltro(daProfissional, "recebidos"), linhaNoFiltro(daEmpresa, "recebidos")], [true, true, false]);
  });

  it("devolução (reduzir) entra para a empresa e sai da profissional; correção antiga tem outro nome", () => {
    const devolveu: LancamentoFinanceiro = { ...pagamento(0, "Cláudia"), tipo: "ajuste", valorCentavos: 400, aFavorDe: "empresa", efeitoParaMimCentavos: 0, forma: null, pagador: "profissional", originalTipo: "atendimento", motivo: MOTIVO_PADRAO_AJUSTE, atendimento: snapshot };
    const daEmpresa = linhaDoExtrato(devolveu, "empresa", FUSO);
    assert.deepEqual([daEmpresa.titulo, daEmpresa.valor, daEmpresa.natureza], ["Ajuste de pagamento de Cláudia", "+ R$ 4,00", "entrada"]);
    assert.deepEqual(detalhesDaLinha(devolveu, "empresa", FUSO).map((item) => item.valor), ["R$ 16,00", "R$ 20,00"]);
    // O estorno antigo de R$ 10 no pagamento (teste da Cláudia) continua sendo correção do saldo.
    const estornoAntigo: LancamentoFinanceiro = { ...pagamento(-1000, "Cláudia"), tipo: "estorno", valorCentavos: 1000, forma: null, pagador: "empresa", originalTipo: "acerto", motivo: "Pix devolvido" };
    const correcao = linhaDoExtrato(estornoAntigo, "empresa", FUSO);
    assert.deepEqual([correcao.titulo, correcao.valor, correcao.natureza], ["Correção do pagamento a Cláudia", "+ R$ 10,00", "ajuste"]);
    assert.deepEqual(detalhesDaLinha(estornoAntigo, "empresa", FUSO)[1], { rotulo: "Motivo", valor: "Pix devolvido" });
  });

  it("pagamento informado em OUTRO dia: só a data informada na linha, o registro real nos detalhes", () => {
    const outroDia = { ...pagamento(2400, "Cláudia"), data: "2026-11-27", observacao: "Pix do dia 27" };
    const linha = linhaDoExtrato(outroDia, "empresa", FUSO);
    assert.equal(linha.quando, "27/11/2026");
    assert.deepEqual(detalhesDaLinha(outroDia, "empresa", FUSO), [
      { rotulo: "Registrado no Jaaa", valor: "28/11/2026 às 21:35" },
      { rotulo: "Registrado por", valor: "Você" },
      { rotulo: "Observação", valor: "Pix do dia 27" },
    ]);
    // Mesmo dia: data e hora do registro, sem repetir nos detalhes.
    assert.deepEqual(detalhesDaLinha(pagamento(2400, "Cláudia"), "empresa", FUSO), [{ rotulo: "Registrado por", valor: "Você" }]);
  });

  it("detalhe do atendimento: valor, comissão e remuneração com percentuais, sem ids", () => {
    assert.deepEqual(detalhesDaLinha(atendimento(-2400, "Cláudia"), "empresa", FUSO), [
      { rotulo: "Valor do serviço", valor: "R$ 40,00" },
      { rotulo: "Comissão da empresa (40%)", valor: "R$ 16,00" },
      { rotulo: "Remuneração de Cláudia (60%)", valor: "R$ 24,00" },
    ]);
    assert.equal(detalhesDaLinha(atendimento(2400, "Barbearia Top"), "profissional", FUSO)[2]?.rotulo, "Meus ganhos (60%)");
  });

  const totais = (aPagar: number, aReceber: number) => ({
    atendimentos: 1,
    brutoCentavos: 4000,
    descontosCentavos: 0,
    cobradoCentavos: 4000,
    comissaoCentavos: 1600,
    liquidoProfissionalCentavos: 2400,
    recebidoEmpresaCentavos: 4000,
    recebidoProfissionalCentavos: 0,
    acertadoCentavos: 2400 - aPagar - aReceber,
    ajustesCentavos: 0,
    aReceberCentavos: aReceber,
    aPagarCentavos: aPagar,
    saldoTotal: { aPagarCentavos: aPagar, aReceberCentavos: aReceber },
  });
  // O que dá para pagar (servidor): nos testes, igual ao saldo, salvo quando o cenário diz outra coisa.
  const pag = (aPagar: number, aReceber = 0) => [{ vinculoId: base.vinculoId, aPagarCentavos: aPagar, aReceberCentavos: aReceber }];
  const conta = (aPagar: number, aReceber = 0) => ({ vinculoId: base.vinculoId, outraParteNome: "Cláudia", outraParteUsuario: "claudia", status: "ativo", periodicidade: null, comissaoPadrao: null, condicoesCombinadas: true, totais: totais(aPagar, aReceber) });

  it("indicadores em faixa: nomes aprovados, sem 'parte' nem 'lucro'", () => {
    assert.deepEqual(indicadoresDoPainel(totais(2400, 0), "empresa").map((item) => `${item.rotulo}=${item.valor}`), ["Concluídos=1", "Recebido dos clientes=R$ 40,00", "Comissão=R$ 16,00", "A pagar=R$ 24,00", "Já pago=R$ 0,00"]);
    assert.deepEqual(indicadoresDoPainel({ ...totais(0, 2400), saldoTotal: { aPagarCentavos: 0, aReceberCentavos: 1400 }, acertadoCentavos: 1000 }, "profissional").map((item) => `${item.rotulo}=${item.valor}`), ["Concluídos=1", "Ganhos apurados=R$ 24,00", "A receber=R$ 14,00", "Já recebido=R$ 10,00"]);
    assert.ok(indicadoresDoPainel(totais(2400, 0), "empresa").find((item) => item.id === "saldo-pagar")?.ajuda?.includes("acumulado"));
  });

  it("A PAGAR: uma linha por profissional com o saldo; parcial 10 → 14 aparece como 'já pago'", () => {
    const lancamentos = [atendimento(-2400, "Cláudia")];
    const [inteira] = pendenciasDoExtrato([conta(2400)], lancamentos, pag(2400));
    assert.ok(inteira);
    const linha = linhaDaPendencia(inteira, "empresa", FUSO);
    assert.deepEqual([linha.titulo, linha.subtitulo, linha.valor, linha.rotuloSituacao, linha.quando, linha.podePagar], ["Cláudia", "Corte masculino", "R$ 24,00", "A pagar", "28/11/2026 às 21:29", true]);
    assert.deepEqual(linha.detalhes.map((item) => item.rotulo), ["Valor do serviço", "Comissão da empresa (40%)", "Remuneração de Cláudia (60%)"]);
    const [parcial] = pendenciasDoExtrato([conta(1400)], lancamentos, pag(1400));
    assert.ok(parcial);
    const depois = linhaDaPendencia(parcial, "empresa", FUSO);
    assert.equal(depois.valor, "R$ 14,00");
    assert.deepEqual(depois.detalhes.at(-1), { rotulo: "Já pago", valor: "− R$ 10,00" });
    // Quitado: nenhuma linha pendente.
    assert.equal(pendenciasDoExtrato([conta(0)], lancamentos, pag(0)).length, 0);
  });

  it("A PAGAR acumulado: vários atendimentos numa linha só, com o que vem de antes do período", () => {
    const outro = { ...atendimento(-2400, "Cláudia"), id: "00000000-0000-7000-8000-000000000032" };
    const [pendencia] = pendenciasDoExtrato([conta(6000)], [atendimento(-2400, "Cláudia"), outro], pag(6000));
    assert.ok(pendencia);
    const linha = linhaDaPendencia(pendencia, "empresa", FUSO);
    assert.equal(linha.subtitulo, "2 atendimentos");
    assert.deepEqual(linha.detalhes.at(-1), { rotulo: "De períodos anteriores", valor: "R$ 12,00" });
  });

  it("cenário do ajuste: devia 24, pagou 24, corrigiu o pagamento em 10 → saldo de 10 nos indicadores, sem linha 'Pagar' nem duplicidade", () => {
    const correcao: LancamentoFinanceiro = { ...pagamento(-1000, "Cláudia"), id: "00000000-0000-7000-8000-000000000033", tipo: "ajuste", valorCentavos: 1000, forma: null, pagador: "empresa", originalTipo: "acerto", motivo: MOTIVO_PADRAO_AJUSTE };
    const lancamentos = [correcao, pagamento(2400, "Cláudia"), atendimento(-2400, "Cláudia")];
    // O servidor diz que nada vem de atendimento por pagar: nenhuma linha pendente, só os três lançamentos.
    assert.equal(pendenciasDoExtrato([conta(1000)], lancamentos, pag(0)).length, 0);
    assert.deepEqual(lancamentos.map((item) => linhaDoExtrato(item, "empresa", FUSO).valor), ["+ R$ 10,00", "− R$ 24,00", "+ R$ 40,00"]);
    assert.ok(indicadoresDoPainel({ ...totais(1000, 0), acertadoCentavos: 1400 }, "empresa").some((item) => item.rotulo === "A pagar" && item.valor === "R$ 10,00"));
    // Atendimento novo por pagar: a linha volta, só com o valor dele.
    const novo = { ...atendimento(-3000, "Cláudia"), id: "00000000-0000-7000-8000-000000000036" };
    const [pendencia] = pendenciasDoExtrato([conta(4000)], [novo, ...lancamentos], pag(3000));
    assert.deepEqual([pendencia?.valorCentavos, pendencia?.composicao.length], [3000, 1]);
  });

  it("comissão: rótulo curto com ícone de empresa; o leitor de tela ouve \"Comissão da empresa\"", () => {
    const comissao = indicadoresDoPainel(totais(2400, 0), "empresa").find((item) => item.id === "comissao-empresa");
    assert.deepEqual([comissao?.rotulo, comissao?.icone, comissao?.rotuloAcessivel, comissao?.valor], ["Comissão", "empresa", "Comissão da empresa", "R$ 16,00"]);
    // Profissional: quatro indicadores, sem "Comissão".
    assert.deepEqual(indicadoresDoPainel(totais(0, 2400), "profissional").map((item) => item.id), ["concluidos", "ganhos-apurados", "saldo-receber", "acertado"]);
    assert.equal(saldoParaMim({ aPagarCentavos: 1400, aReceberCentavos: 0 }), -1400);
    assert.equal(motivoInformado(MOTIVO_PADRAO_AJUSTE), null);
  });

  it("valor do ajuste: só precisa ser maior que zero na tela (os limites o servidor confere)", () => {
    assert.equal(erroDoValorDoAjuste(null), "Informe um valor maior que zero.");
    assert.equal(erroDoValorDoAjuste(0), "Informe um valor maior que zero.");
    assert.equal(erroDoValorDoAjuste(1400), null);
  });

  it("profissional do ajuste: nome ou @usuario, sem acento, só entre os vinculados", () => {
    const contas = [
      { vinculoId: "1", outraParteNome: "Cláudia", outraParteUsuario: "claudia" },
      { vinculoId: "2", outraParteNome: "Marcos Lima", outraParteUsuario: "marquinhos" },
      { vinculoId: "3", outraParteNome: "Ana Cláudia", outraParteUsuario: "aninha" },
    ];
    const nomes = (termo: string) => profissionaisDaBusca(contas, termo).map((item) => item.outraParteNome);
    assert.deepEqual(nomes("clau"), ["Cláudia", "Ana Cláudia"], "quem começa com o termo vem antes");
    assert.deepEqual(nomes("@mar"), ["Marcos Lima"]);
    assert.deepEqual(nomes("@cláudia"), ["Cláudia"], "com @, só no @usuario");
    assert.deepEqual(nomes("lima"), ["Marcos Lima"]);
    assert.deepEqual(nomes("joão"), [], "ninguém de fora do vínculo");
    assert.deepEqual(nomes("  "), []);
  });

  it("campo de valor: só reais com vírgula e até duas casas; menos, letras e terceira casa não entram", () => {
    assert.deepEqual(valorDoCampo("10"), { texto: "10", centavos: 1000 });
    assert.deepEqual(valorDoCampo("10,5"), { texto: "10,5", centavos: 1050 });
    assert.deepEqual(valorDoCampo("10,567"), { texto: "10,56", centavos: 1056 });
    assert.deepEqual(valorDoCampo("-4"), { texto: "4", centavos: 400 });
    assert.deepEqual(valorDoCampo("R$ 1.234,56"), { texto: "1234,56", centavos: 123456 });
    assert.deepEqual(valorDoCampo("10.5"), { texto: "10,5", centavos: 1050 });
    assert.deepEqual(valorDoCampo(",5"), { texto: "0,5", centavos: 50 });
    assert.deepEqual(valorDoCampo("abc"), { texto: "", centavos: null });
    assert.deepEqual(valorDoCampo("0"), { texto: "0", centavos: 0 });
    assert.equal(formatarCampoDeValor(123450), "1.234,50");
  });

  it("motivo: uma linha, até 100 caracteres (espaços contam), contador regressivo", () => {
    assert.equal(textoDosRestantes(""), "100 caracteres restantes");
    assert.equal(textoDosRestantes("Erro no valor"), "87 caracteres restantes");
    assert.equal(textoDosRestantes("x".repeat(99)), "1 caractere restante");
    assert.equal(textoDosRestantes("x".repeat(100)), "0 caracteres restantes");
    // Colar texto maior ou com quebra de linha: fica uma linha com 100.
    assert.equal(motivoDoCampo("x".repeat(130)), "x".repeat(100));
    assert.equal(motivoDoCampo("Erro\nno valor"), "Erro no valor");
    assert.equal(erroDoMotivo("ok"), "Use pelo menos 3 caracteres ou deixe em branco.");
    assert.equal(erroDoMotivo(""), null);
  });

  it("profissional: A RECEBER sem botão de pagar; filtros só do contexto", () => {
    const [pendencia] = pendenciasDoExtrato([conta(0, 2400)], [atendimento(2400, "Barbearia Top")], pag(0, 2400));
    assert.ok(pendencia);
    const linha = linhaDaPendencia({ ...pendencia, nome: "Barbearia Top" }, "profissional", FUSO);
    assert.deepEqual([linha.titulo, linha.subtitulo, linha.rotuloSituacao, linha.podePagar], ["Barbearia Top", "Corte masculino", "A receber", false]);
    // Nem quando ELE deve (condição antiga, ele recebeu do cliente): quem registra o pagamento é a empresa.
    assert.equal(linhaDaPendencia({ ...pendencia, nome: "Barbearia Top", sentido: "pagar" }, "profissional", FUSO).podePagar, false);
    assert.deepEqual(filtrosDoExtrato("profissional", { aPagarCentavos: 0, aReceberCentavos: 2400 }), ["todos", "a_receber", "recebidos"]);
    assert.deepEqual(filtrosDoExtrato("empresa", { aPagarCentavos: 2400, aReceberCentavos: 0 }), ["todos", "a_pagar", "pagos", "recebidos"]);
    assert.ok(filtrosDoExtrato("empresa", { aPagarCentavos: 0, aReceberCentavos: 500 }).includes("a_receber"));
  });

  it("recorte por filtro: pagos = saídas, recebidos = entradas, pendências só em Todos e A pagar/A receber", () => {
    const saida = linhaDoExtrato(pagamento(2400, "Cláudia"), "empresa", FUSO);
    const entrada = linhaDoExtrato(atendimento(-2400, "Cláudia"), "empresa", FUSO);
    assert.deepEqual([linhaNoFiltro(saida, "pagos"), linhaNoFiltro(entrada, "pagos"), linhaNoFiltro(entrada, "recebidos"), linhaNoFiltro(entrada, "a_pagar")], [true, false, true, false]);
    assert.deepEqual([pendenciaNoFiltro({ sentido: "pagar" }, "a_pagar"), pendenciaNoFiltro({ sentido: "pagar" }, "pagos"), pendenciaNoFiltro({ sentido: "pagar" }, "todos")], [true, false, true]);
    assert.deepEqual([tipoDoFiltro("pagos", "empresa"), tipoDoFiltro("a_pagar", "empresa"), tipoDoFiltro("recebidos", "empresa"), tipoDoFiltro("recebidos", "profissional")], ["acerto", "atendimento", undefined, "acerto"]);
  });
});

