import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ProfissionalNaAgendaEquipe, PropostaVinculo, ServicoParaProposta, VinculoProfissional } from "@jaa/contratos";
import {
  adicionarPeriodo,
  alteracoesDaProposta,
  alternarDia,
  avisoDaMinhaProposta,
  linhasDaGrade,
  propostaSoDeHorarios,
  alternarOferta,
  mudarOferta,
  condicoesDoRascunho,
  erroDaGrade,
  gradeDoDia,
  itensDoDia,
  rascunhoInicial,
  rotuloDiaCurto,
  servicosDoModelo,
  situacaoDoVinculo,
  textoDaGrade,
  trocarModelo,
} from "./equipe.ts";

const servico = (id: string, origem: "empresa" | "profissional"): ServicoParaProposta => ({ id, nome: `S ${id}`, descricao: null, atividade: "A", origem, precoCentavos: 4000, duracaoMinutos: 30 });
const corte = servico("00000000-0000-7000-8000-000000000001", "empresa");
const barba = servico("00000000-0000-7000-8000-000000000002", "profissional");

const proposta = (mudanca: Partial<PropostaVinculo> = {}): PropostaVinculo => ({
  id: "00000000-0000-7000-8000-0000000000aa",
  versao: 1,
  autor: "empresa",
  modelo: "negociado",
  status: "pendente",
  mensagem: null,
  criadoEm: "2026-11-01T12:00:00.000Z",
  respondidaEm: null,
  vigenteDesde: null,
  servicos: [{ id: "00000000-0000-7000-8000-0000000000bb", servicoId: corte.id, nome: "Corte", descricao: null, origem: "empresa", precoCentavos: 4500, duracaoMinutos: 40, comissao: null }],
  periodos: [{ diaSemana: 2, inicio: "09:00", fim: "17:00" }],
  financeiro: null,
  ...mudanca,
});

describe("rascunho da proposta", () => {
  it("parte da proposta na mesa (preço como texto do campo) ou de um convite em branco", () => {
    const daMesa = rascunhoInicial(proposta(), ["profissional", "negociado"]);
    assert.deepEqual(daMesa.ofertas, [{ servicoId: corte.id, preco: "45,00", duracaoMinutos: 40, excecao: null }]);
    assert.equal(daMesa.modelo, "negociado");
    const embranco = rascunhoInicial(null, ["empresa", "negociado"]);
    assert.deepEqual([embranco.modelo, embranco.ofertas, embranco.periodos.length], ["empresa", [], 5]);
  });

  it("modelo de um lado: só os serviços dele; trocar o modelo tira o que não cabe", () => {
    assert.deepEqual(servicosDoModelo([corte, barba], "empresa"), [corte]);
    assert.deepEqual(servicosDoModelo([corte, barba], "negociado"), [corte, barba]);
    const com = alternarOferta(alternarOferta(rascunhoInicial(null, ["negociado"]), corte), barba);
    assert.equal(com.ofertas.length, 2);
    assert.deepEqual(trocarModelo(com, "profissional", [corte, barba]).ofertas.map((oferta) => oferta.servicoId), [barba.id]);
    assert.equal(alternarOferta(com, corte).ofertas.length, 1, "desmarcar tira o serviço");
  });

  it("condições: centavos inteiros, duração nos limites, grade válida", () => {
    let rascunho = alternarOferta(rascunhoInicial(null, ["empresa"]), corte);
    const ok = condicoesDoRascunho(rascunho);
    assert.ok(ok.ok);
    assert.deepEqual(ok.condicoes.servicos, [{ servicoId: corte.id, precoCentavos: 4000, duracaoMinutos: 30 }]);
    assert.deepEqual(condicoesDoRascunho({ ...rascunho, ofertas: [] }), { ok: false, erro: "Inclua pelo menos um serviço." });
    rascunho = { ...rascunho, ofertas: [{ servicoId: corte.id, preco: "abc", duracaoMinutos: 30, excecao: null }] };
    assert.equal(condicoesDoRascunho(rascunho).ok, false);
  });
});

describe("grade do vínculo", () => {
  it("liga/desliga dia, acrescenta período depois do último e recusa sobreposição", () => {
    let periodos = alternarDia([], 3);
    assert.deepEqual(periodos, [{ diaSemana: 3, inicio: "09:00", fim: "18:00" }]);
    periodos = adicionarPeriodo(periodos, 3);
    assert.deepEqual(periodos[1], { diaSemana: 3, inicio: "19:00", fim: "21:00" });
    assert.equal(erroDaGrade(periodos), null);
    assert.equal(erroDaGrade([...periodos, { diaSemana: 3, inicio: "17:00", fim: "20:00" }]), "Há horários sobrepostos no mesmo dia.");
    assert.deepEqual(alternarDia(periodos, 3), []);
  });

  it("texto da grade e grade do dia", () => {
    const periodos = [
      { diaSemana: 2, inicio: "09:00", fim: "12:00" },
      { diaSemana: 2, inicio: "14:00", fim: "18:00" },
      { diaSemana: 4, inicio: "09:00", fim: "18:00" },
    ];
    assert.equal(textoDaGrade(periodos), "Ter 09:00–12:00, 14:00–18:00 · Qui 09:00–18:00");
    assert.equal(textoDaGrade([]), "Sem horários combinados");
    assert.equal(gradeDoDia(periodos, "2026-11-03"), "09:00–12:00, 14:00–18:00");
    assert.equal(gradeDoDia(periodos, "2026-11-02"), null);
    assert.equal(rotuloDiaCurto("2026-11-03"), "Ter 03/11");
  });
});

describe("situação do vínculo (de quem é a vez)", () => {
  const vinculo = (mudanca: Partial<VinculoProfissional>): VinculoProfissional =>
    ({ status: "em_negociacao", lado: "profissional", pendente: proposta(), vigente: null, ...mudanca }) as VinculoProfissional;
  it("negociação, ativo com proposta e finalizados", () => {
    assert.deepEqual(situacaoDoVinculo(vinculo({})), { texto: "Aguardando sua resposta", suaVez: true });
    assert.deepEqual(situacaoDoVinculo(vinculo({ lado: "empresa" })), { texto: "Aguardando resposta do profissional", suaVez: false });
    assert.deepEqual(situacaoDoVinculo(vinculo({ status: "ativo", pendente: null })), { texto: "Ativo", suaVez: false });
    assert.equal(situacaoDoVinculo(vinculo({ status: "ativo" })).suaVez, true);
    assert.deepEqual(situacaoDoVinculo(vinculo({ status: "encerrado", pendente: null })), { texto: "Encerrado", suaVez: false });
  });
});

describe("agenda da equipe", () => {
  it("itens do dia pelo fuso da empresa (indisponível sem detalhe)", () => {
    const pessoa = {
      itens: [
        { tipo: "indisponivel", inicio: "2026-11-03T13:00:00.000Z", fim: "2026-11-03T13:30:00.000Z" },
        { tipo: "indisponivel", inicio: "2026-11-04T02:30:00.000Z", fim: "2026-11-04T03:00:00.000Z" },
      ],
    } as ProfissionalNaAgendaEquipe;
    // 02:30 UTC do dia 4 ainda é dia 3 em São Paulo.
    assert.equal(itensDoDia(pessoa, "2026-11-03", "America/Sao_Paulo").length, 2);
    assert.equal(itensDoDia(pessoa, "2026-11-04", "America/Sao_Paulo").length, 0);
  });
});

describe("o dinheiro na proposta", () => {
  it("sem combinar, a proposta nem fala de dinheiro (herda o que já vale, se houver)", () => {
    const rascunho = alternarOferta(rascunhoInicial(null, ["empresa"]), corte);
    const resultado = condicoesDoRascunho(rascunho);
    assert.ok(resultado.ok);
    assert.equal(resultado.condicoes.financeiro, undefined);
    assert.equal(resultado.condicoes.servicos[0]?.comissao, undefined);
  });
  it("combinando: regra padrão e exceção por serviço; quem recebe do cliente é SEMPRE a empresa (regra nova)", () => {
    const base = alternarOferta(rascunhoInicial(null, ["empresa"]), corte);
    const rascunho = {
      ...mudarOferta(base, corte.id, { excecao: { tipo: "fixo" as const, percentual: "", fixo: "30,00" } }),
      financeiro: { ...base.financeiro, combinar: true, regra: { tipo: "percentual" as const, percentual: "20", fixo: "" }, recebedor: "profissional" as const, descontoLimite: "10" },
    };
    const resultado = condicoesDoRascunho(rascunho);
    assert.ok(resultado.ok);
    assert.deepEqual(resultado.condicoes.financeiro?.comissao, { tipo: "percentual", percentualBp: 2000 });
    // Mesmo vindo "profissional" de uma condição antiga, a proposta NOVA sai com a empresa recebendo.
    assert.equal(resultado.condicoes.financeiro?.recebedor, "empresa");
    assert.equal(resultado.condicoes.financeiro?.desconto.limitePercentualBp, 1000);
    assert.deepEqual(resultado.condicoes.servicos[0]?.comissao, { tipo: "fixo", valorCentavos: 3000 });
  });
  it("a partir de uma versão que já trata de dinheiro, não dá para deixar de combinar", () => {
    const rascunho = rascunhoInicial(proposta({ financeiro: { comissao: { tipo: "percentual", percentualBp: 2000 }, recebedor: "empresa", desconto: { quem: "ambos", limitePercentualBp: 0 }, periodicidade: "mensal" } }), ["empresa"]);
    assert.equal(rascunho.financeiroObrigatorio, true);
    const resultado = condicoesDoRascunho(rascunho);
    assert.ok(resultado.ok);
    assert.deepEqual(resultado.condicoes.financeiro?.comissao, { tipo: "percentual", percentualBp: 2000 });
  });
  it("erro de comissão aparece em linguagem de quem usa", () => {
    const base = alternarOferta(rascunhoInicial(null, ["empresa"]), corte);
    const resultado = condicoesDoRascunho({ ...base, financeiro: { ...base.financeiro, combinar: true, regra: { tipo: "percentual", percentual: "abc", fixo: "" } } });
    assert.equal(resultado.ok, false);
  });
});

describe("horários compactos, alterações e só horários (2026-11-29)", () => {
  const reais = (centavos: number) => `R$ ${(centavos / 100).toFixed(2).replace(".", ",")}`;
  const semana = [1, 2, 3, 4, 5].map((diaSemana) => ({ diaSemana, inicio: "09:00", fim: "18:00" }));
  const fimDeSemana = [6, 7].map((diaSemana) => ({ diaSemana, inicio: "04:00", fim: "23:59" }));

  it("dias SEGUIDOS com os mesmos períodos ficam juntos; diferentes ou separados, nunca", () => {
    assert.deepEqual(linhasDaGrade([...semana, ...fimDeSemana]), [
      { dias: "Seg–Sex", horarios: "09:00–18:00" },
      { dias: "Sáb–Dom", horarios: "04:00–23:59" },
    ]);
    assert.equal(textoDaGrade([...semana, ...fimDeSemana]), "Seg–Sex 09:00–18:00 · Sáb–Dom 04:00–23:59");
    // Quarta com pausa: quebra a sequência (não junta Seg–Sex por engano).
    const comPausa = [...semana.filter((periodo) => periodo.diaSemana !== 3), { diaSemana: 3, inicio: "09:00", fim: "12:00" }, { diaSemana: 3, inicio: "14:00", fim: "18:00" }];
    assert.deepEqual(linhasDaGrade(comPausa).map((linha) => linha.dias), ["Seg–Ter", "Qua", "Qui–Sex"]);
    assert.equal(linhasDaGrade(comPausa)[1]?.horarios, "09:00–12:00, 14:00–18:00");
    // Mesmo horário, mas com folga no meio: não vira "Seg–Qua".
    assert.deepEqual(linhasDaGrade(semana.filter((periodo) => periodo.diaSemana !== 2)).map((linha) => linha.dias), ["Seg", "Qua–Sex"]);
  });

  it("alterações: dia a dia (antes/depois) e o resto igual numa frase só", () => {
    const vigente = proposta({ status: "aceita", periodos: semana, financeiro: { comissao: { tipo: "percentual", percentualBp: 4000 }, recebedor: "empresa", desconto: { quem: "ambos", limitePercentualBp: 0 }, periodicidade: "mensal" } });
    const so = propostaSoDeHorarios(vigente, [...semana, ...fimDeSemana]);
    // Só horários: mesmo modelo, serviços e preços; sem financeiro (o servidor herda o vigente).
    assert.equal(so.modelo, vigente.modelo);
    assert.deepEqual(so.servicos, [{ servicoId: corte.id, precoCentavos: 4500, duracaoMinutos: 40 }]);
    assert.equal("financeiro" in so, false);
    const nova = proposta({ ...vigente, id: "00000000-0000-7000-8000-0000000000cc", status: "pendente", periodos: so.periodos, financeiro: null });
    const alteracoes = alteracoesDaProposta(vigente, nova, reais);
    assert.deepEqual(alteracoes.dias, [
      { dia: "Sábado", antes: "Não atende", depois: "04:00–23:59" },
      { dia: "Domingo", antes: "Não atende", depois: "04:00–23:59" },
    ]);
    assert.deepEqual([alteracoes.servicos, alteracoes.financeiroMudou, alteracoes.modeloMudou], [[], false, false]);
    const outroPreco = alteracoesDaProposta(vigente, { ...nova, servicos: [{ ...vigente.servicos[0]!, precoCentavos: 5000 }] }, reais);
    assert.deepEqual(outroPreco.servicos, ["Corte: R$ 45,00 → R$ 50,00"]);
  });

  it("o aviso da minha proposta segue o estado REAL dela (sem F5)", () => {
    const id = "00000000-0000-7000-8000-0000000000dd";
    const pendente = { id, autor: "empresa" as const };
    assert.deepEqual(avisoDaMinhaProposta({ vinculo: { lado: "empresa", pendente: pendente as VinculoProfissional["pendente"] }, propostas: [{ id, status: "pendente" }] }, id), { texto: "Proposta enviada. Aguardando resposta.", final: false });
    // Aceita do outro lado: a pendente some e a mensagem vira a confirmação (que pode sumir sozinha).
    assert.deepEqual(avisoDaMinhaProposta({ vinculo: { lado: "empresa", pendente: null }, propostas: [{ id, status: "aceita" }] }, id), { texto: "Proposta aceita. As novas condições já estão em vigor.", final: true });
    assert.equal(avisoDaMinhaProposta({ vinculo: { lado: "empresa", pendente: null }, propostas: [{ id, status: "recusada" }] }, id)?.final, true);
    assert.equal(avisoDaMinhaProposta({ vinculo: { lado: "empresa", pendente: null }, propostas: [{ id, status: "retirada" }] }, id), null);
  });
});

