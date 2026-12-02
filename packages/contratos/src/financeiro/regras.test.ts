import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calcularAtendimento, comissaoDoItem, descontoDentroDoLimite, efeitoDoAcerto, efeitoDoAjuste, efeitoDoAtendimento, formatarCentavos, ladoPodeConcederDesconto, pagadorDoSaldo, percentuaisDaRegra, periodoDeAcerto, previsaoPorServico, rotuloRegraComissao, ratearDesconto, saldoDoPontoDeVista, type RegraComissao } from "./regras.ts";

const vinte: RegraComissao = { tipo: "percentual", percentualBp: 2000 };
const quinze: RegraComissao = { tipo: "percentual", percentualBp: 1500 };
const trintaFixo: RegraComissao = { tipo: "fixo", valorCentavos: 3000 };

describe("comissão", () => {
  it("sem comissão, percentual sobre o cobrado e fixo", () => {
    assert.equal(comissaoDoItem({ tipo: "sem_comissao" }, 10000), 0);
    assert.equal(comissaoDoItem(vinte, 8000), 1600);
    assert.equal(comissaoDoItem(trintaFixo, 10000), 3000);
  });
  it("meio centavo arredonda para cima; só inteiros", () => {
    assert.equal(comissaoDoItem({ tipo: "percentual", percentualBp: 1250 }, 100), 13);
    assert.equal(comissaoDoItem({ tipo: "percentual", percentualBp: 3333 }, 999), 333);
  });
  it("fixo nunca passa do que foi cobrado: o profissional não fica negativo", () => {
    assert.equal(comissaoDoItem(trintaFixo, 2000), 2000);
    assert.equal(comissaoDoItem(trintaFixo, 0), 0);
  });
});

describe("rateio do desconto", () => {
  it("proporcional e exato", () => assert.deepEqual(ratearDesconto([10000, 4000], 1400), [1000, 400]));
  it("a sobra de centavos vai para o maior resto; a soma é EXATA", () => {
    for (const [valores, desconto] of [
      [[3333, 3333, 3334], 100],
      [[1, 1, 1], 2],
      [[9999, 1], 5000],
      [[777, 333, 111, 99999], 12345],
    ] as Array<[number[], number]>) {
      const partes = ratearDesconto(valores, desconto);
      assert.equal(partes.reduce((soma, parte) => soma + parte, 0), desconto);
      partes.forEach((parte, indice) => assert.ok(parte >= 0 && parte <= (valores[indice] ?? 0)));
    }
  });
  it("determinístico no empate", () => assert.deepEqual(ratearDesconto([100, 100, 100], 1), [1, 0, 0]));
  it("valores no limite do inteiro seguro não perdem precisão", () => {
    const partes = ratearDesconto([99_999_999, 99_999_999], 99_999_999);
    assert.equal((partes[0] ?? 0) + (partes[1] ?? 0), 99_999_999);
  });
  it("desconto maior que o total é erro de quem chama", () => assert.throws(() => ratearDesconto([100], 101), RangeError));
});

describe("o atendimento inteiro", () => {
  it("vários serviços: cada um com a sua regra", () => {
    const calculo = calcularAtendimento(
      [
        { nome: "Corte", precoCentavos: 10000, regra: vinte },
        { nome: "Barba", precoCentavos: 4000, regra: quinze },
      ],
      0,
    );
    assert.equal(calculo.comissaoCentavos, 2600);
    assert.equal(calculo.profissionalCentavos, 11400);
  });
  it("desconto geral: rateia, depois comissiona o cobrado; as somas fecham", () => {
    const calculo = calcularAtendimento(
      [
        { nome: "Corte", precoCentavos: 10000, regra: vinte },
        { nome: "Barba", precoCentavos: 4000, regra: quinze },
        { nome: "Química", precoCentavos: 15000, regra: trintaFixo },
      ],
      2900,
    );
    assert.equal(calculo.cobradoCentavos, 26100);
    assert.deepEqual(calculo.itens.map((item) => item.descontoCentavos), [1000, 400, 1500]);
    assert.equal(calculo.itens.reduce((soma, item) => soma + item.cobradoCentavos, 0), calculo.cobradoCentavos);
    assert.equal(calculo.comissaoCentavos, 1800 + 540 + 3000);
    assert.equal(calculo.comissaoCentavos + calculo.profissionalCentavos, calculo.cobradoCentavos);
  });
});

describe("saldo com sinal", () => {
  const calculo = { comissaoCentavos: 2000, profissionalCentavos: 8000 };
  it("a empresa recebeu: deve a parte do profissional", () => assert.equal(efeitoDoAtendimento("empresa", calculo), 8000));
  it("o profissional recebeu: deve a comissão", () => assert.equal(efeitoDoAtendimento("profissional", calculo), -2000));
  it("acerto reduz a dívida de quem deve, nos dois sentidos", () => {
    assert.equal(85000 + efeitoDoAcerto(85000, 80000), 5000);
    assert.equal(-2000 + efeitoDoAcerto(-2000, 500), -1500);
    assert.equal(pagadorDoSaldo(100), "empresa");
    assert.equal(pagadorDoSaldo(-100), "profissional");
  });
  it("ajuste a favor de cada lado", () => {
    assert.equal(efeitoDoAjuste("profissional", 100), 100);
    assert.equal(efeitoDoAjuste("empresa", 100), -100);
  });
  it("o ponto de vista inverte para a empresa", () => {
    assert.equal(saldoDoPontoDeVista("profissional", 100), 100);
    assert.equal(saldoDoPontoDeVista("empresa", 100), -100);
  });
});

describe("desconto e período", () => {
  it("limite conferido em inteiros, na borda", () => {
    assert.equal(descontoDentroDoLimite(1000, 10000, 1000), true);
    assert.equal(descontoDentroDoLimite(1001, 10000, 1000), false);
    assert.equal(descontoDentroDoLimite(1, 10000, 0), false);
  });
  it("quem pode conceder", () => {
    assert.equal(ladoPodeConcederDesconto("ambos", "empresa"), true);
    assert.equal(ladoPodeConcederDesconto("empresa", "profissional"), false);
  });
  it("períodos de referência", () => {
    assert.deepEqual(periodoDeAcerto("diario", "2026-10-31"), { de: "2026-10-31", ate: "2026-10-31" });
    assert.deepEqual(periodoDeAcerto("semanal", "2026-10-31"), { de: "2026-10-26", ate: "2026-11-01" });
    assert.deepEqual(periodoDeAcerto("quinzenal", "2026-10-15"), { de: "2026-10-01", ate: "2026-10-15" });
    assert.deepEqual(periodoDeAcerto("quinzenal", "2026-02-16"), { de: "2026-02-16", ate: "2026-02-28" });
    assert.deepEqual(periodoDeAcerto("mensal", "2028-02-10"), { de: "2028-02-01", ate: "2028-02-29" });
  });
  it("formato em reais", () => {
    assert.equal(formatarCentavos(123456), "R$ 1.234,56");
    assert.equal(formatarCentavos(-5), "-R$ 0,05");
  });
});

describe("previsão por serviço (proposta e condições em vigor)", () => {
  const condicoes = { comissao: { tipo: "percentual", percentualBp: 4000 }, recebedor: "empresa", desconto: { quem: "ambos", limitePercentualBp: 0 }, periodicidade: "mensal" } as const;
  it("exemplo da Barbearia Top: 40% para a empresa, 60% para o profissional, com a regra da conclusão", () => {
    const linhas = previsaoPorServico(
      [
        { nome: "Barba completa", precoCentavos: 3000, comissao: null },
        { nome: "Corte + barba", precoCentavos: 6000, comissao: null },
        { nome: "Corte masculino", precoCentavos: 4000, comissao: null },
      ],
      condicoes,
    );
    assert.deepEqual(
      linhas?.map((linha) => [linha.nome, linha.empresaCentavos, linha.profissionalCentavos]),
      [
        ["Barba completa", 1200, 1800],
        ["Corte + barba", 2400, 3600],
        ["Corte masculino", 1600, 2400],
      ],
    );
    assert.deepEqual(percentuaisDaRegra(condicoes.comissao), { empresa: "40%", profissional: "60%" });
  });
  it("exceção do serviço prevalece; fixo nunca passa do preço; sem condições não há previsão", () => {
    const linhas = previsaoPorServico([{ nome: "Química", precoCentavos: 500, comissao: { tipo: "fixo", valorCentavos: 1000 } }], condicoes);
    assert.deepEqual([linhas?.[0]?.empresaCentavos, linhas?.[0]?.profissionalCentavos, linhas?.[0]?.excecao], [500, 0, true]);
    assert.equal(previsaoPorServico([{ nome: "X", precoCentavos: 100, comissao: null }], null), null);
    assert.equal(rotuloRegraComissao({ tipo: "percentual", percentualBp: 1250 }), "12,50%");
    assert.equal(rotuloRegraComissao({ tipo: "sem_comissao" }), "Sem comissão");
  });
});
