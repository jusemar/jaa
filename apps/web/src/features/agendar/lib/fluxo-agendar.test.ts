import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  PLACEHOLDER_OBSERVACAO_CLIENTE,
  avisoDoMes,
  navegacaoDoMes,
  diaTocavel,
  situacaoDoDia,
  mesesDoCalendario,
  avisoDiasDepoisDaJanela,
  textoLimiteDaJanela,
  candidatosACliente,
  chaveDoMes,
  VALIDADE_PENDENTE_MS,
  dentroDaJanela,
  etapaAposRecusa,
  horarioContinuaLivre,
  lerPendente,
  limparPendente,
  mesesDaJanela,
  LEGENDA_CALENDARIO,
  rotuloAcessivelDoDia,
  rotuloMes,
  salvarPendente,
  semanasDoMes,
  type AgendamentoPendente,
} from "./fluxo-agendar";

function memoria() {
  const dados = new Map<string, string>();
  return {
    getItem: (chave: string) => dados.get(chave) ?? null,
    setItem: (chave: string, valor: string) => void dados.set(chave, valor),
    removeItem: (chave: string) => void dados.delete(chave),
  };
}

const pendente: AgendamentoPendente = {
  profissional: { identidadeId: "0199b000-0000-7000-8000-000000000001", nomeExibicao: "Lia", nomeUsuario: "lia" },
  servicoId: "0199b000-0000-7000-8000-000000000002",
  data: "2026-10-20",
  inicio: "2026-10-20T13:00:00.000Z",
  hora: "10:00",
  observacao: "Primeira vez",
  idCliente: "0199b000-0000-7000-8000-000000000003",
  salvoEm: 1_000_000,
};

describe("calendário dentro da janela", () => {
  it("meses que a janela alcança, inclusive virando o ano", () => {
    assert.deepEqual(mesesDaJanela("2026-12-20", "2027-01-19"), [
      { ano: 2026, mes: 12 },
      { ano: 2027, mes: 1 },
    ]);
    assert.equal(rotuloMes({ ano: 2026, mes: 10 }), "Outubro de 2026");
  });

  it("semanas de domingo a sábado, com casas vazias antes do dia 1", () => {
    const outubro = semanasDoMes({ ano: 2026, mes: 10 });
    assert.deepEqual(outubro[0], [null, null, null, null, "2026-10-01", "2026-10-02", "2026-10-03"]); // 01/10/2026 é quinta
    assert.equal(outubro.flat().filter(Boolean).length, 31);
    assert.ok(outubro.every((semana) => semana.length === 7));
  });

  it("só datas entre a primeira e a última são selecionáveis", () => {
    assert.equal(dentroDaJanela("2026-10-15", "2026-10-15", "2026-11-14"), true);
    assert.equal(dentroDaJanela("2026-10-14", "2026-10-15", "2026-11-14"), false);
    assert.equal(dentroDaJanela("2026-11-15", "2026-10-15", "2026-11-14"), false);
  });
});

describe("horário e recusas", () => {
  it("o horário escolhido só vale se o servidor ainda o devolve", () => {
    assert.equal(horarioContinuaLivre([{ inicio: "a" }, { inicio: "b" }], "b"), true);
    assert.equal(horarioContinuaLivre([{ inicio: "a" }], "b"), false);
  });

  it("horário ocupado volta para o dia; serviço indisponível volta para os serviços", () => {
    assert.equal(etapaAposRecusa("HORARIO_INDISPONIVEL"), "dia");
    assert.equal(etapaAposRecusa("SERVICO_OFERECIDO_NAO_ENCONTRADO"), "servico");
    assert.equal(etapaAposRecusa("DADOS_INVALIDOS"), "revisao");
  });
});

describe("agendamento pendente na sessão", () => {
  it("guarda, lê e limpa", () => {
    const armazenamento = memoria();
    salvarPendente(pendente, armazenamento);
    assert.deepEqual(lerPendente(pendente.salvoEm + 1000, armazenamento), pendente);
    limparPendente(armazenamento);
    assert.equal(lerPendente(pendente.salvoEm, armazenamento), null);
  });

  it("expira e ignora conteúdo inválido", () => {
    const armazenamento = memoria();
    salvarPendente(pendente, armazenamento);
    assert.equal(lerPendente(pendente.salvoEm + VALIDADE_PENDENTE_MS + 1, armazenamento), null);
    armazenamento.setItem("jaa:agendamento-pendente", "{quebrado");
    assert.equal(lerPendente(pendente.salvoEm, armazenamento), null);
    assert.equal(lerPendente(pendente.salvoEm, null), null);
  });
});

describe("cliente escolhido pelo profissional", () => {
  it("só pessoas, nunca o próprio profissional, sem repetir", () => {
    const pessoa = (identidadeId: string, tipo: "pessoal" | "empresarial" = "pessoal") => ({ identidadeId, tipo, nomeExibicao: identidadeId.toUpperCase(), nomeUsuario: identidadeId });
    assert.deepEqual(
      candidatosACliente([pessoa("ana"), pessoa("eu"), pessoa("pizzaria", "empresarial"), pessoa("ana"), pessoa("beto")], "eu").map((cliente) => cliente.identidadeId),
      ["ana", "beto"],
    );
  });
});

describe("calendário: dias com horário vêm do servidor", () => {
  const janela = ["2026-10-17", "2026-11-16"] as const;
  const situacao = (data: string, dias: Parameters<typeof situacaoDoDia>[3]) => situacaoDoDia(data, janela[0], janela[1], dias);
  const doServidor = new Set(["2026-10-20", "2026-10-21"]);

  it("dia sem nenhum horário (ex.: 19/10 com 08:00–16:00 ocupado) aparece sem horário e não é tocável", () => {
    assert.equal(situacao("2026-10-19", doServidor), "sem-horario");
    assert.equal(diaTocavel("sem-horario"), false);
  });

  it("dia com pelo menos um horário continua tocável", () => {
    assert.equal(situacao("2026-10-20", doServidor), "com-horario");
    assert.equal(diaTocavel("com-horario"), true);
  });

  it("fora da janela é sempre 'fora', tenha ou não lista", () => {
    assert.equal(situacao("2026-10-16", doServidor), "fora");
    assert.equal(situacao("2026-11-17", null), "fora");
  });

  it("enquanto pergunta, nenhum dia parece disponível; sem resposta (erro), o dia volta a ser tocável", () => {
    assert.equal(situacao("2026-10-20", null), "verificando");
    assert.equal(diaTocavel("verificando"), false);
    assert.equal(situacao("2026-10-19", "erro"), "com-horario");
  });

  it("o leitor de tela ouve o motivo, não só a cor", () => {
    assert.equal(rotuloAcessivelDoDia("seg, 19/10", "sem-horario"), "seg, 19/10, sem horário");
    assert.equal(rotuloAcessivelDoDia("ter, 20/10", "com-horario"), "ter, 20/10");
    assert.match(rotuloAcessivelDoDia("sex, 20/11", "fora"), /fora do período/);
  });

  it("mês pedido à API como AAAA-MM; mês inteiro sem horário avisa (e manda ver o próximo, se houver)", () => {
    assert.equal(chaveDoMes({ ano: 2026, mes: 3 }), "2026-03");
    assert.equal(avisoDoMes({ ano: 2026, mes: 10 }, new Set(), true, "2026-11-16"), "Nenhum dia com horário para este serviço em outubro. Veja o próximo mês.");
    // Último mês da janela: diz até quando se marca (ex.: "Aceitar marcação até 7 dias" → 25/10).
    assert.equal(avisoDoMes({ ano: 2026, mes: 10 }, new Set(), false, "2026-10-25"), "Nenhum dia com horário para este serviço até 25/10, o último dia aberto para marcação.");
    assert.equal(avisoDoMes({ ano: 2026, mes: 10 }, doServidor, true, "2026-11-16"), null);
    assert.equal(avisoDoMes({ ano: 2026, mes: 10 }, null, true, "2026-11-16"), null);
  });

  it("o calendário usa a situação do servidor e desabilita o dia sem horário (sem recalcular nada)", () => {
    const fonte = readFileSync(new URL("../components/calendario.tsx", import.meta.url), "utf8");
    assert.match(fonte, /situacaoDoDia\(/);
    assert.match(fonte, /disabled=\{!tocavel\}/);
    assert.doesNotMatch(fonte, /periodos|duracaoMinutos \+|PASSO_HORARIOS/);
  });
});

describe("tela de sucesso, visual dos dias e observação", () => {
  const fluxo = readFileSync(new URL("../components/fluxo-agendar.tsx", import.meta.url), "utf8");
  const calendario = readFileSync(new URL("../components/calendario.tsx", import.meta.url), "utf8");

  it("depois de confirmado não há um segundo 'Concluir': só Fechar, que sai do fluxo (como o X)", () => {
    assert.doesNotMatch(fluxo, /Concluir/);
    assert.match(fluxo, /data-fechar-confirmado onClick=\{aoFechar\}/);
    // A única chamada que cria o agendamento é a do botão da REVISÃO.
    assert.equal(fluxo.match(/void confirmar\(\)/g)?.length, 1);
  });

  it("cada dia é um QUADRADO de cor cheia: verde forte, cinza forte, dourado (hoje) e cinza claro (fora)", () => {
    assert.doesNotMatch(calendario, /line-through|rounded-full/, "sem risco e sem círculo");
    assert.doesNotMatch(calendario, /bottom-1 h-1 w-1/, "sem ponto embaixo do número");
    assert.match(calendario, /rounded-jaa-compacto/);
    assert.match(calendario, /"com-horario": "bg-marca-forte"/);
    assert.match(calendario, /"sem-horario": "bg-conteudo-suave"/);
    assert.match(calendario, /hoje: "bg-ouro"/);
    assert.match(calendario, /fora: "bg-superficie-suave"/);
    assert.match(calendario, /verificando: "bg-realce"/);
    // Selecionado: contorno escuro AFASTADO (forma), além da cor.
    assert.match(calendario, /escolhido \? "ring-\[3px\] ring-conteudo ring-offset-2/);
    // Acessibilidade: o dia sem horário continua desabilitado e dito; hoje é anunciado.
    assert.match(calendario, /aria-disabled=\{!tocavel\}/);
    assert.match(calendario, /aria-current=\{hoje \? "date" : undefined\}/);
    assert.match(calendario, /LEGENDA_CALENDARIO\.map/);
  });

  it("placeholder da observação serve para qualquer atividade", () => {
    assert.equal(PLACEHOLDER_OBSERVACAO_CLIENTE, "Ex.: Alguma informação importante sobre o serviço.");
    assert.doesNotMatch(fluxo, /corte|cabelo|barba/i);
    assert.match(fluxo, /PLACEHOLDER_OBSERVACAO_CLIENTE/);
  });

  it("a tela não conhece o passo dos horários: só mostra o que a API devolve", () => {
    assert.doesNotMatch(fluxo + calendario, /passoHorariosMinutos|PASSO_HORARIOS/);
  });
});

describe("calendário: hoje e legenda", () => {
  it("hoje é anunciado junto do estado", () => {
    assert.equal(rotuloAcessivelDoDia("sáb, 17/10", "sem-horario", true), "hoje, sáb, 17/10, sem horário");
    assert.equal(rotuloAcessivelDoDia("sáb, 17/10", "com-horario", true), "hoje, sáb, 17/10");
    assert.equal(rotuloAcessivelDoDia("dom, 18/10", "com-horario"), "dom, 18/10");
  });

  it("a legenda tem exatamente os estados do calendário, sem bolinha", () => {
    assert.deepEqual(LEGENDA_CALENDARIO.map((item) => item.rotulo), ["Com horário", "Sem horário", "Hoje", "Fora do período"]);
  });
});

describe("calendário: trocar de mês", () => {
  const calendario = readFileSync(new URL("../components/calendario.tsx", import.meta.url), "utf8");
  const fluxo = readFileSync(new URL("../components/fluxo-agendar.tsx", import.meta.url), "utf8");

  it("janela de um mês só (ex.: 7 dias, 18–25/10): as setas CONTINUAM à vista; dá para ver o mês seguinte, todo fora do período", () => {
    assert.deepEqual(mesesDaJanela("2026-10-18", "2026-10-25"), [{ ano: 2026, mes: 10 }]);
    assert.deepEqual(mesesDoCalendario("2026-10-18", "2026-10-25"), [
      { ano: 2026, mes: 10 },
      { ano: 2026, mes: 11 },
    ]);
    assert.deepEqual(navegacaoDoMes(0, 2), { mostrar: true, anterior: false, proximo: true });
    assert.deepEqual(navegacaoDoMes(1, 2), { mostrar: true, anterior: true, proximo: false });
    // Mesmo com um mês só, a seta aparece (desabilitada), nunca some.
    assert.equal(navegacaoDoMes(0, 1).mostrar, true);
    assert.deepEqual(mesesDoCalendario("2026-12-20", "2026-12-31").at(-1), { ano: 2027, mes: 1 }, "virada de ano");
  });

  it("no mês seguinte à janela os dias ficam fora do período (desabilitados) e o aviso diz que é o LIMITE de marcação", () => {
    assert.equal(situacaoDoDia("2026-11-05", "2026-10-19", "2026-10-26", new Set(["2026-11-05"])), "fora");
    assert.equal(diaTocavel(situacaoDoDia("2026-11-05", "2026-10-19", "2026-10-26", new Set())), false);
    assert.equal(avisoDoMes({ ano: 2026, mes: 11 }, new Set(), false, "2026-10-26"), "Fora do período de agendamento: as marcações vão até 26/10.");
    // Mesmo antes da resposta do servidor: o mês está inteiro fora, não "sem horário".
    assert.equal(avisoDoMes({ ano: 2026, mes: 11 }, null, false, "2026-10-26"), "Fora do período de agendamento: as marcações vão até 26/10.");
  });

  it("janela até 26/10: 27–31 são 'fora do período' pela JANELA (não por ocupação) e a tela explica", () => {
    for (const dia of ["27", "28", "29", "30", "31"]) assert.equal(situacaoDoDia(`2026-10-${dia}`, "2026-10-19", "2026-10-26", new Set([`2026-10-${dia}`])), "fora", dia);
    assert.equal(avisoDiasDepoisDaJanela({ ano: 2026, mes: 10 }, "2026-10-26"), "Depois de 26/10 os dias ficam fora do período: ainda não abrem para marcação.");
    assert.equal(avisoDiasDepoisDaJanela({ ano: 2026, mes: 10 }, "2026-10-31"), null, "a janela vai até o fim do mês: nada a explicar");
    assert.equal(avisoDiasDepoisDaJanela({ ano: 2026, mes: 11 }, "2026-10-26"), null, "mês sem o limite");
  });

  it("janela de dois meses: no 1º só a próxima; no último só a anterior (limites reais)", () => {
    assert.equal(mesesDaJanela("2026-10-18", "2026-11-17").length, 2);
    assert.deepEqual(navegacaoDoMes(0, 2), { mostrar: true, anterior: false, proximo: true });
    assert.deepEqual(navegacaoDoMes(1, 2), { mostrar: true, anterior: true, proximo: false });
    assert.deepEqual(navegacaoDoMes(1, 3), { mostrar: true, anterior: true, proximo: true });
  });

  it("na tela: as duas setas são sempre desenhadas (nada de espaço vazio no lugar delas) e o mês extra entra no calendário", () => {
    assert.ok(calendario.includes('{seta("anterior")}') && calendario.includes('{seta("proximo")}'));
    assert.ok(!calendario.includes("navegacao.mostrar ?"));
    assert.ok(calendario.includes("disabled={!navegacao[lado]}"), "nas pontas a seta fica desabilitada, não some");
    assert.ok(calendario.includes("avisoDiasDepoisDaJanela(mes, ultimaData)"));
    assert.ok(fluxo.includes("mesesDoCalendario(agenda.primeiraData, agenda.ultimaData)"));
  });

  it("o limite da janela fica escrito sob o mês", () => {
    assert.equal(textoLimiteDaJanela("2026-10-25"), "Marcações até 25/10");
    assert.match(calendario, /textoLimiteDaJanela\(ultimaData\)/);
  });

  it("a seta muda o mês e o mês entra na chave da consulta: trocar de mês pergunta de novo ao servidor", () => {
    assert.match(calendario, /aoMudarIndice\((lado === "anterior" \? )?indice - 1/);
    assert.match(calendario, /navegacaoDoMes\(indice, meses\.length\)/);
    assert.match(fluxo, /aoMudarIndice=\{setIndiceMes\}/);
    assert.match(fluxo, /const chaveDias = etapa === "dia" && servico && mesVisivel \? `\$\{servico\.id\}\|\$\{chaveDoMes\(mesVisivel\)\}\|\$\{releitura\}`/);
    assert.match(fluxo, /\}, \[chaveDias, modoProfissional, profissional\.identidadeId\]\);/);
  });
});
