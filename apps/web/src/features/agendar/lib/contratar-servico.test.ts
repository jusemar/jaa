import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AgendaPublica, EquipePublica } from "@jaa/contratos";
import { QUALQUER, cardsDoCarrossel, confirmacaoDe, diasDaFaixa, escolhaInicial, filaDeHojeVisivel, filtrarCards, filtrarServicos, horarioAindaValido, horariosPorPeriodo, iconeDoServico, iniciosDosMeses, janelaDasOpcoes, abreviacaoDoMes, mesDeReferencia, linhaDoResumo, mesEAno, opcoesDaEscolha, periodosAbertos, servicosParaContratar, temEscolhaDeProfissional, textoDoPreco, unirDias, unirHorarios } from "./contratar-servico";

const EMPRESA = "00000000-0000-7000-8000-0000000000e1";
const CORTE = "00000000-0000-7000-8000-00000000c001";
const COMBO = "00000000-0000-7000-8000-00000000c002";
const prestador = { identidadeId: EMPRESA, nomeExibicao: "Barbearia Top", fotoUrl: null, ehEmpresa: true };
const agenda: AgendaPublica = { identidadeId: EMPRESA, fusoHorario: "America/Sao_Paulo", primeiraData: "2026-12-01", ultimaData: "2026-12-31", servicos: [{ id: CORTE, nome: "Corte masculino", descricao: null, precoCentavos: 4000, duracaoMinutos: 30, atividade: { nome: "Cabelo" } }] };
const pro = (n: number, nome: string) => ({ vinculoId: `00000000-0000-7000-8000-0000000000${n}0`, identidadeId: `00000000-0000-7000-8000-0000000000${n}1`, nomeExibicao: nome, nomeUsuario: nome.toLowerCase(), fotoUrl: null });
const oferta = (n: number, servicoId: string, nome: string, preco: number, p: ReturnType<typeof pro>) => ({ id: `00000000-0000-7000-8000-000000000${n}0f`, vinculoId: p.vinculoId, servicoId, nome, descricao: null, precoCentavos: preco, duracaoMinutos: 30, profissional: p });
const claudia = pro(1, "Cláudia");
const rafael = pro(2, "Rafael");
const equipe: EquipePublica = {
  empresa: { identidadeId: EMPRESA, nomeExibicao: "Barbearia Top" },
  fusoHorario: "America/Sao_Paulo",
  primeiraData: "2026-12-01",
  ultimaData: "2027-01-10",
  profissionais: [],
  servicos: [
    { servicoId: CORTE, nome: "Corte masculino", descricao: null, ofertas: [oferta(1, CORTE, "Corte masculino", 4500, rafael), oferta(2, CORTE, "Corte masculino", 4000, claudia)] },
    { servicoId: COMBO, nome: "Corte + barba", descricao: null, grupo: "Combos", ofertas: [oferta(3, COMBO, "Corte + barba", 6000, claudia)] },
  ],
};

describe("contratar um serviço: um fluxo só, empresa e equipe juntas", () => {
  const servicos = servicosParaContratar(prestador, agenda, equipe);
  const [corte, combo] = servicos as [NonNullable<(typeof servicos)[0]>, NonNullable<(typeof servicos)[0]>];

  it("o mesmo serviço reúne a agenda da empresa e os profissionais; o preço mostra 'A partir de' só quando varia", () => {
    assert.deepEqual(servicos.map((s) => s.nome), ["Corte masculino", "Corte + barba"]);
    assert.deepEqual(corte.opcoes.map((o) => `${o.nome}:${o.precoCentavos}:${o.tipo}`), ["Barbearia Top:4000:propria", "Cláudia:4000:equipe", "Rafael:4500:equipe"]);
    assert.deepEqual([corte.menorPrecoCentavos, corte.precosDiferentes, combo.precosDiferentes], [4000, true, false]);
    assert.equal(textoDoPreco(corte.menorPrecoCentavos, corte.precosDiferentes), "A partir de R$ 40,00");
    assert.equal(textoDoPreco(6000, false), "R$ 60,00");
  });

  it("carrossel: só profissionais vinculados, com 'Qualquer profissional' primeiro; a empresa nunca vira card", () => {
    assert.deepEqual(cardsDoCarrossel(corte).map((c) => c.nome), ["Qualquer profissional", "Cláudia", "Rafael"]);
    assert.deepEqual(cardsDoCarrossel(combo).map((c) => c.nome), ["Qualquer profissional", "Cláudia"]);
    assert.deepEqual([cardsDoCarrossel(corte)[0]?.aPartirDe, cardsDoCarrossel(corte)[0]?.papel], [true, ""], "Qualquer: só o menor preço de TODAS as opções, sem texto extra");
    assert.deepEqual([escolhaInicial(corte), escolhaInicial(combo)], [QUALQUER, QUALQUER]);
    assert.equal(opcoesDaEscolha(corte, QUALQUER).length, 3, "a agenda da empresa continua na disponibilidade do Qualquer");
    assert.deepEqual(filtrarCards(cardsDoCarrossel(corte), "claudia").map((c) => c.nome), ["Qualquer profissional", "Cláudia"]);
    const soEmpresa = servicosParaContratar(prestador, agenda, null)[0] as (typeof servicos)[0];
    assert.deepEqual([cardsDoCarrossel(soEmpresa).length, temEscolhaDeProfissional(soEmpresa), escolhaInicial(soEmpresa)], [0, false, QUALQUER], "sem vinculados: a seção some");
  });

  it("serviços: pesquisa pelo nome durante a digitação, sem acento", () => {
    assert.deepEqual(filtrarServicos(servicos, "BARB").map((s) => s.nome), ["Corte + barba"]);
    assert.equal(filtrarServicos(servicos, "  ").length, 2);
  });

  it("horários por período: só os que têm horário; a seleção abre o período dela", () => {
    const lista = [{ hora: "09:00" }, { hora: "11:45" }, { hora: "14:00" }, { hora: "18:30" }];
    assert.deepEqual(horariosPorPeriodo(lista).map((g) => `${g.rotulo}:${g.horarios.length}`), ["Manhã:2", "Tarde:1", "Noite:1"]);
    assert.deepEqual(horariosPorPeriodo([{ hora: "15:00" }]).map((g) => g.rotulo), ["Tarde"]);
    assert.deepEqual([...periodosAbertos(horariosPorPeriodo(lista), null)], ["manha"]);
    assert.deepEqual([...periodosAbertos(horariosPorPeriodo(lista), "18:30")], ["manha", "noite"]);
  });

  it("meses: destaca o mês da data escolhida e marca o começo de cada mês na faixa", () => {
    assert.equal(mesDeReferencia("2026-12-04", "2026-11-30"), "Dezembro 2026");
    assert.equal(mesDeReferencia(null, "2026-11-30"), "Novembro 2026");
    assert.equal(abreviacaoDoMes("2027-01-01"), "Jan");
    assert.deepEqual(iniciosDosMeses(diasDaFaixa({ primeiraData: "2026-11-30", ultimaData: "2027-01-02" })), ["2026-11-30", "2026-12-01", "2027-01-01"]);
  });

  it("fila de hoje: só sem horário hoje e quando a fila aceita o serviço", () => {
    const janela = { primeiraData: "2026-12-01", ultimaData: "2026-12-31" };
    assert.equal(filaDeHojeVisivel({ servico: corte, janela, diasComHorario: new Set(["2026-12-02"]), empresaComEquipe: true }), true);
    assert.equal(filaDeHojeVisivel({ servico: corte, janela, diasComHorario: new Set(["2026-12-01"]), empresaComEquipe: true }), false, "hoje tem horário");
    assert.equal(filaDeHojeVisivel({ servico: corte, janela, diasComHorario: null, empresaComEquipe: true }), false, "ainda verificando");
    const soEmpresa = servicosParaContratar(prestador, agenda, null)[0] as (typeof servicos)[0];
    assert.equal(filaDeHojeVisivel({ servico: soEmpresa, janela, diasComHorario: new Set(), empresaComEquipe: true }), false, "na empresa com equipe a fila é dos vinculados");
    assert.equal(filaDeHojeVisivel({ servico: soEmpresa, janela, diasComHorario: new Set(), empresaComEquipe: false }), true, "profissional independente");
  });

  it("dias: janela das opções escolhidas, faixa dia a dia e união das disponibilidades", () => {
    assert.deepEqual(janelaDasOpcoes(corte.opcoes, agenda, equipe), { primeiraData: "2026-12-01", ultimaData: "2027-01-10" });
    assert.deepEqual(janelaDasOpcoes(combo.opcoes, agenda, equipe), { primeiraData: "2026-12-01", ultimaData: "2027-01-10" });
    assert.equal(diasDaFaixa({ primeiraData: "2026-12-30", ultimaData: "2027-01-02" }).join(","), "2026-12-30,2026-12-31,2027-01-01,2027-01-02");
    assert.deepEqual([...(unirDias([new Set(["2026-12-01"]), "erro", new Set(["2026-12-03"])]) as Set<string>)], ["2026-12-01", "2026-12-03"]);
    assert.equal(unirDias(["erro", "erro"]), "erro");
    assert.equal(mesEAno("2026-12-01"), "Dezembro 2026");
  });

  it("horários de 'Qualquer profissional': cada início uma vez, com quem atende e por quanto (o de menor preço)", () => {
    const [empresa, cla, raf] = corte.opcoes as [NonNullable<(typeof corte.opcoes)[0]>, NonNullable<(typeof corte.opcoes)[0]>, NonNullable<(typeof corte.opcoes)[0]>];
    const h = (hora: string) => ({ hora, inicio: `2026-12-01T${String(Number(hora.slice(0, 2)) + 3).padStart(2, "0")}:${hora.slice(3)}:00.000Z` });
    const unidos = unirHorarios([
      { opcao: raf, horarios: [h("09:00"), h("09:30")] },
      { opcao: cla, horarios: [h("09:30"), h("10:00")] },
      { opcao: empresa, horarios: [] },
    ]);
    assert.deepEqual(unidos.map((x) => `${x.hora}:${x.opcao.nome}`), ["09:00:Rafael", "09:30:Cláudia", "10:00:Cláudia"]);
    assert.equal(linhaDoResumo(unidos[1] as (typeof unidos)[0], "2026-12-01"), "Cláudia · 01/12 às 09:30 · 30 min");
    assert.equal(horarioAindaValido(unidos, h("10:00").inicio), true);
    assert.equal(horarioAindaValido(unidos, h("11:00").inicio), false);
  });

  it("a confirmação usa a rota que já existe: equipe (com 'pode ser outro' no Qualquer) ou agenda própria", () => {
    const horarioEquipe = { hora: "09:30", inicio: "2026-12-01T12:30:00.000Z", opcao: corte.opcoes[1] as NonNullable<(typeof corte.opcoes)[0]> };
    assert.deepEqual(confirmacaoDe({ horario: horarioEquipe, prestadorIdentidadeId: EMPRESA, idCliente: "id", observacao: "  ", aceitaOutro: true }), { rota: "equipe", entrada: { idCliente: "id", empresaIdentidadeId: EMPRESA, ofertaId: horarioEquipe.opcao.ofertaId, inicio: horarioEquipe.inicio, aceitaOutroProfissional: true } });
    const horarioEmpresa = { ...horarioEquipe, opcao: corte.opcoes[0] as NonNullable<(typeof corte.opcoes)[0]> };
    assert.deepEqual(confirmacaoDe({ horario: horarioEmpresa, prestadorIdentidadeId: EMPRESA, idCliente: "id", observacao: " Sem pressa ", aceitaOutro: false }), { rota: "propria", entrada: { idCliente: "id", profissionalIdentidadeId: EMPRESA, servicoId: CORTE, inicio: horarioEquipe.inicio, observacao: "Sem pressa" } });
  });

  it("profissional independente (sem equipe): cada serviço com ele mesmo, já escolhido; ícone pelo serviço", () => {
    const so = servicosParaContratar({ ...prestador, ehEmpresa: false, nomeExibicao: "Ana" }, agenda, null);
    assert.deepEqual([so.length, so[0]?.opcoes[0]?.papel, cardsDoCarrossel(so[0] as (typeof so)[0]).length], [1, "Profissional", 0]);
    assert.equal(iconeDoServico({ nome: "Corte masculino", atividade: null }), "tesoura");
    assert.equal(iconeDoServico({ nome: "Limpeza residencial", atividade: "Diarista" }), "servico");
  });
});
