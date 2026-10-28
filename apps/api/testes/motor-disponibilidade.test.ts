import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calcularHorariosDisponiveis, janelaDeDatas, type EntradaDisponibilidade } from "../src/features/profissionais/lib/motor-disponibilidade.js";

/*
 * MOTOR DE DISPONIBILIDADE — função pura, com relógio fixo. 2027-03-02 é uma TERÇA (dia 2 da semana ISO).
 * "Agora" padrão: segunda 2027-03-01 09:00 em São Paulo (12:00 UTC), sem antecedência.
 */

const TERCA = "2027-03-02";
const QUARTA = "2027-03-03";
const MANHA_E_TARDE = [
  { diaSemana: 2, inicio: "08:00", fim: "12:00" },
  { diaSemana: 2, inicio: "14:00", fim: "18:00" },
];

function horas(entrada: Partial<EntradaDisponibilidade> = {}): string[] {
  return calcularHorariosDisponiveis({
    data: TERCA,
    fusoHorario: "America/Sao_Paulo",
    agora: new Date("2027-03-01T12:00:00Z"),
    duracaoMinutos: 30,
    intervaloMinutos: 0,
    antecedenciaMinimaMinutos: 0,
    janelaMaximaDias: 30,
    periodos: MANHA_E_TARDE,
    bloqueios: [],
    ocupacoes: [],
    ...entrada,
  }).map((horario) => horario.hora);
}

// Inícios de `de` a `ate` (inclusive), de 15 em 15.
function passos(de: string, ate: string): string[] {
  const minuto = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
  const lista: string[] = [];
  for (let m = minuto(de); m <= minuto(ate); m += 15) lista.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  return lista;
}

describe("duração e grade semanal", () => {
  it("30 min: de 15 em 15, nos dois períodos; nada no almoço", () => {
    assert.deepEqual(horas({ duracaoMinutos: 30 }), [...passos("08:00", "11:30"), ...passos("14:00", "17:30")]);
  });

  it("60 min: o último início de cada período termina exatamente no fim dele", () => {
    assert.deepEqual(horas({ duracaoMinutos: 60 }), [...passos("08:00", "11:00"), ...passos("14:00", "17:00")]);
  });

  it("90 min: não oferece início que passaria do fim (17:00 num período até 18:00)", () => {
    const lista = horas({ duracaoMinutos: 90 });
    assert.deepEqual(lista, [...passos("08:00", "10:30"), ...passos("14:00", "16:30")]);
    assert.equal(lista.includes("17:00"), false);
    assert.equal(lista.includes("11:00"), false);
  });

  it("serviço maior que o período não aparece nele (5 h em períodos de 4 h)", () => {
    assert.deepEqual(horas({ duracaoMinutos: 300 }), []);
  });

  it("borda: período que abre 08:10 começa às 08:10 (a grade é do período); período até 24:00 vale", () => {
    assert.deepEqual(horas({ periodos: [{ diaSemana: 2, inicio: "08:10", fim: "09:00" }] }), ["08:10", "08:25"]);
    assert.deepEqual(horas({ periodos: [{ diaSemana: 2, inicio: "23:00", fim: "24:00" }], duracaoMinutos: 30 }), ["23:00", "23:15", "23:30"]);
  });

  it("dia fechado (sem período naquele dia da semana) não tem horário", () => {
    assert.deepEqual(horas({ data: QUARTA }), []);
  });

  it("o passo é um parâmetro central: de 30 em 30 dá metade dos inícios", () => {
    assert.deepEqual(horas({ passoMinutos: 30, periodos: [{ diaSemana: 2, inicio: "08:00", fim: "10:00" }] }), ["08:00", "08:30", "09:00", "09:30"]);
  });
});

describe("bloqueios", () => {
  it("bloqueio de horário: o atendimento não pode tocar o trecho (fim exclusivo dos dois lados)", () => {
    const lista = horas({ duracaoMinutos: 60, bloqueios: [{ dataInicio: TERCA, dataFim: TERCA, horaInicio: "10:00", horaFim: "11:00" }] });
    assert.deepEqual(lista.filter((hora) => hora < "12:00"), ["08:00", "08:15", "08:30", "08:45", "09:00", "11:00"]);
    assert.ok(lista.includes("14:00"));
  });

  it("dia inteiro bloqueado não tem horário", () => {
    assert.deepEqual(horas({ bloqueios: [{ dataInicio: TERCA, dataFim: TERCA, horaInicio: null, horaFim: null }] }), []);
  });

  it("férias (período de dias) bloqueiam os dias de dentro; fora dele nada muda", () => {
    const ferias = [{ dataInicio: "2027-03-01", dataFim: "2027-03-05", horaInicio: null, horaFim: null }];
    assert.deepEqual(horas({ bloqueios: ferias }), []);
    assert.equal(horas({ bloqueios: [{ ...ferias[0]!, dataInicio: "2027-03-03", dataFim: "2027-03-10" }] }).length, 30);
  });

  it("bloqueio de horário de OUTRO dia não interfere", () => {
    assert.equal(horas({ bloqueios: [{ dataInicio: QUARTA, dataFim: QUARTA, horaInicio: "08:00", horaFim: "18:00" }] }).length, 30);
  });
});

describe("antecedência, janela e fuso", () => {
  it("antecedência: agora 10:00 + 90 min → primeiro início 11:30", () => {
    const agora = new Date("2027-03-02T13:00:00Z"); // terça 10:00 em São Paulo
    assert.deepEqual(horas({ agora, antecedenciaMinimaMinutos: 90 }), ["11:30", ...passos("14:00", "17:30")]);
    // Exatamente no limite é permitido (10:30 + 60 = 11:30); um minuto depois, 11:30 some.
    assert.equal(horas({ agora: new Date("2027-03-02T13:30:00Z"), antecedenciaMinimaMinutos: 60 })[0], "11:30");
    assert.equal(horas({ agora: new Date("2027-03-02T13:31:00Z"), antecedenciaMinimaMinutos: 60 })[0], "14:00");
  });

  it("janela: de hoje até hoje + N dias, inclusive; passado nunca", () => {
    const agora = new Date("2027-03-01T12:00:00Z"); // segunda
    assert.equal(horas({ agora, janelaMaximaDias: 1 }).length, 30); // terça = amanhã
    assert.deepEqual(horas({ agora: new Date("2027-02-27T12:00:00Z"), janelaMaximaDias: 2 }), []); // terça = sábado + 3
    assert.deepEqual(horas({ agora: new Date("2027-03-03T12:00:00Z") }), []); // terça já passou
    assert.deepEqual(janelaDeDatas(agora, "America/Sao_Paulo", 30), { primeiraData: "2027-03-01", ultimaData: "2027-03-31" });
  });

  it("fuso: a grade é hora LOCAL; o instante muda com o fuso do perfil", () => {
    const entrada = { data: TERCA, agora: new Date("2027-03-01T12:00:00Z"), duracaoMinutos: 60, intervaloMinutos: 0, antecedenciaMinimaMinutos: 0, janelaMaximaDias: 30, periodos: MANHA_E_TARDE, bloqueios: [], ocupacoes: [] };
    const saoPaulo = calcularHorariosDisponiveis({ ...entrada, fusoHorario: "America/Sao_Paulo" })[0];
    const manaus = calcularHorariosDisponiveis({ ...entrada, fusoHorario: "America/Manaus" })[0];
    assert.deepEqual([saoPaulo?.hora, saoPaulo?.inicio.toISOString()], ["08:00", "2027-03-02T11:00:00.000Z"]);
    assert.deepEqual([manaus?.hora, manaus?.inicio.toISOString()], ["08:00", "2027-03-02T12:00:00.000Z"]);
  });

  it("fuso decide o 'hoje' e a antecedência: o mesmo instante é 09:30 em São Paulo e 08:30 em Manaus", () => {
    const agora = new Date("2027-03-02T12:30:00Z");
    assert.equal(horas({ agora, fusoHorario: "America/Sao_Paulo" })[0], "09:30");
    assert.equal(horas({ agora, fusoHorario: "America/Manaus" })[0], "08:30");
    // 23:30 de segunda em Manaus já é 00:30 de terça em São Paulo: o "hoje" é do fuso do perfil.
    const virada = new Date("2027-03-02T03:30:00Z");
    assert.deepEqual(janelaDeDatas(virada, "America/Manaus", 1), { primeiraData: "2027-03-01", ultimaData: "2027-03-02" });
    assert.deepEqual(janelaDeDatas(virada, "America/Sao_Paulo", 1), { primeiraData: "2027-03-02", ultimaData: "2027-03-03" });
  });
});

describe("intervalo e ocupações (preparado para as reservas)", () => {
  const ocupacao = { inicio: new Date("2027-03-02T13:00:00Z"), fim: new Date("2027-03-02T14:00:00Z") }; // 10:00–11:00 local

  it("sem ocupação, o intervalo não tira nenhum horário", () => {
    assert.deepEqual(horas({ duracaoMinutos: 60, intervaloMinutos: 15 }), horas({ duracaoMinutos: 60 }));
  });

  it("atendimento das 10:00 (60 min) + 15 de intervalo: o próximo começa às 11:15; o anterior precisa terminar até 09:45", () => {
    const lista = horas({ duracaoMinutos: 60, intervaloMinutos: 15, ocupacoes: [ocupacao], periodos: [{ diaSemana: 2, inicio: "08:00", fim: "13:00" }] });
    assert.deepEqual(lista, ["08:00", "08:15", "08:30", "08:45", "11:15", "11:30", "11:45", "12:00"]);
  });

  it("sem intervalo, encostar é permitido (09:00–10:00 e 11:00–12:00)", () => {
    const lista = horas({ duracaoMinutos: 60, ocupacoes: [ocupacao], periodos: [{ diaSemana: 2, inicio: "08:00", fim: "12:00" }] });
    assert.deepEqual(lista, ["08:00", "08:15", "08:30", "08:45", "09:00", "11:00"]);
  });
});

/*
 * DURAÇÕES LONGAS (informadas em HORAS na tela, que chegam aqui como minutos): o motor é o mesmo — o
 * atendimento inteiro cabe num ÚNICO período de um único dia. Estes testes fixam o que isso significa
 * para 6 h e 12 h, inclusive o que ele NÃO faz (atravessar almoço, meia-noite ou outro dia).
 */
describe("durações longas (horas)", () => {
  const COMERCIAL = [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }];

  it("6 h (360 min) num período de 08:00 a 18:00: inícios de 08:00 a 12:00", () => {
    assert.deepEqual(horas({ duracaoMinutos: 360, periodos: COMERCIAL }), passos("08:00", "12:00"));
  });

  it("6 h não atravessa o intervalo de almoço (dois períodos de 4 h): nenhum horário", () => {
    assert.deepEqual(horas({ duracaoMinutos: 360 }), []);
  });

  it("12 h (720 min, o máximo) só num período de 12 h ou mais; dia de 24 h → inícios até 12:00", () => {
    assert.deepEqual(horas({ duracaoMinutos: 720, periodos: COMERCIAL }), []);
    assert.deepEqual(horas({ duracaoMinutos: 720, periodos: [{ diaSemana: 2, inicio: "00:00", fim: "24:00" }] }), passos("00:00", "12:00"));
  });

  it("não atravessa a meia-noite: 18:00–24:00 de terça + 00:00–06:00 de quarta não comportam 8 h", () => {
    const periodos = [
      { diaSemana: 2, inicio: "18:00", fim: "24:00" },
      { diaSemana: 3, inicio: "00:00", fim: "06:00" },
    ];
    assert.deepEqual(horas({ duracaoMinutos: 480, periodos }), []);
    assert.deepEqual(horas({ duracaoMinutos: 360, periodos }), ["18:00"]);
  });

  it("conflito e intervalo valem para 6 h: atendimento das 10:00–11:00 + 15 min tira todo início que o tocaria", () => {
    const ocupacao = { inicio: new Date("2027-03-02T13:00:00Z"), fim: new Date("2027-03-02T14:00:00Z") };
    const longo = [{ diaSemana: 2, inicio: "07:00", fim: "20:00" }];
    // Antes: precisa terminar até 09:45 (início até 03:45 — fora do período). Depois: a partir de 11:15, até 14:00.
    assert.deepEqual(horas({ duracaoMinutos: 360, intervaloMinutos: 15, ocupacoes: [ocupacao], periodos: longo }), passos("11:15", "14:00"));
  });

  it("bloqueio de horário no meio do dia derruba todo início de 6 h que o cruzaria", () => {
    const bloqueio = { dataInicio: TERCA, dataFim: TERCA, horaInicio: "13:00", horaFim: "14:00" };
    assert.deepEqual(horas({ duracaoMinutos: 360, periodos: [{ diaSemana: 2, inicio: "06:00", fim: "22:00" }], bloqueios: [bloqueio] }), [...passos("06:00", "07:00"), ...passos("14:00", "16:00")]);
  });
});

/*
 * O caso das capturas (Diarista, 08:00–18:00, intervalo de 20 min): todo início devolvido comporta o
 * serviço INTEIRO dentro do expediente, longe das ocupações (com o intervalo) e dos bloqueios.
 */
describe("serviços longos num expediente de 08:00 a 18:00", () => {
  const COMERCIAL = [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }];
  const ocupacao = (inicio: string, fim: string) => ({ inicio: new Date(`${TERCA}T${inicio}:00-03:00`), fim: new Date(`${TERCA}T${fim}:00-03:00`) });
  const base = { periodos: COMERCIAL, intervaloMinutos: 20 };

  it("dia livre: 8 h → 08:00 a 10:00; 5 h → 08:00 a 13:00 (o último termina às 18:00, nunca depois)", () => {
    assert.deepEqual(horas({ ...base, duracaoMinutos: 480 }), passos("08:00", "10:00"));
    assert.deepEqual(horas({ ...base, duracaoMinutos: 300 }), passos("08:00", "13:00"));
    assert.equal(horas({ ...base, duracaoMinutos: 480 }).includes("12:45"), false, "12:45 + 8 h = 20:45, fora do expediente");
  });

  it("com 08:00–16:00 ocupado (+20 min): 8 h, 6 h e 5 h → nenhum horário; 1 h → só 16:30 a 17:00", () => {
    const ocupacoes = [ocupacao("08:00", "16:00")];
    for (const duracaoMinutos of [480, 360, 300]) assert.deepEqual(horas({ ...base, ocupacoes, duracaoMinutos }), [], String(duracaoMinutos));
    assert.deepEqual(horas({ ...base, ocupacoes, duracaoMinutos: 60 }), passos("16:30", "17:00"));
  });

  it("parcialmente ocupado (14:00–15:00): 5 h só antes, terminando 20 min antes do atendimento; 8 h → nada", () => {
    const ocupacoes = [ocupacao("14:00", "15:00")];
    // 08:30 + 5 h = 13:30, + 20 min = 13:50 ≤ 14:00; 08:45 já encostaria. Depois: 15:20 + 5 h passa de 18:00.
    assert.deepEqual(horas({ ...base, ocupacoes, duracaoMinutos: 300 }), passos("08:00", "08:30"));
    assert.deepEqual(horas({ ...base, ocupacoes, duracaoMinutos: 480 }), []);
  });

  it("todo início devolvido cabe inteiro: dentro do período, sem tocar ocupação + intervalo, sem repetir", () => {
    const ocupacoes = [ocupacao("12:00", "12:30")];
    for (const duracaoMinutos of [60, 300, 360, 480, 720]) {
      const lista = horas({ ...base, ocupacoes, duracaoMinutos });
      assert.equal(new Set(lista).size, lista.length, "sem duplicata");
      for (const hora of lista) {
        const inicio = Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
        assert.ok(inicio >= 8 * 60 && inicio + duracaoMinutos <= 18 * 60, `${duracaoMinutos} às ${hora} cabe no expediente`);
        assert.ok(inicio + duracaoMinutos + 20 <= 12 * 60 || inicio >= 12 * 60 + 30 + 20, `${duracaoMinutos} às ${hora} respeita a ocupação e o intervalo`);
      }
    }
  });

  it("dois períodos encostados (08–12 e 12–18) não repetem 12:00 e não somam: 8 h → nada", () => {
    const encostados = [
      { diaSemana: 2, inicio: "08:00", fim: "12:00" },
      { diaSemana: 2, inicio: "12:00", fim: "18:00" },
    ];
    const uma = horas({ periodos: encostados, duracaoMinutos: 60 });
    assert.equal(uma.filter((hora) => hora === "12:00").length, 1);
    assert.deepEqual(horas({ periodos: encostados, duracaoMinutos: 480 }), []);
  });

  it("fuso: cada início é o instante da hora LOCAL (08:00 em São Paulo = 11:00 UTC)", () => {
    const [primeiro] = calcularHorariosDisponiveis({
      data: TERCA,
      fusoHorario: "America/Sao_Paulo",
      agora: new Date("2027-03-01T12:00:00Z"),
      duracaoMinutos: 480,
      intervaloMinutos: 20,
      antecedenciaMinimaMinutos: 0,
      janelaMaximaDias: 30,
      periodos: COMERCIAL,
      bloqueios: [],
      ocupacoes: [],
    });
    assert.deepEqual([primeiro?.hora, primeiro?.inicio.toISOString()], ["08:00", "2027-03-02T11:00:00.000Z"]);
  });
});

/*
 * PASSO CONFIGURÁVEL (15, 30 ou 60): muda só DE QUANTO EM QUANTO saem os inícios — contados do
 * início de CADA período. Duração, período contínuo, bloqueios, ocupações, intervalo, fuso e
 * meia-noite continuam valendo do mesmo jeito.
 */
describe("passo dos horários de início (15, 30, 60)", () => {
  const COMERCIAL = [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }];
  const de = (passo: number, inicio: string, fim: string) => {
    const minuto = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
    const lista: string[] = [];
    for (let m = minuto(inicio); m <= minuto(fim); m += passo) lista.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
    return lista;
  };
  const ocupacao = (inicio: string, fim: string) => ({ inicio: new Date(`${TERCA}T${inicio}:00-03:00`), fim: new Date(`${TERCA}T${fim}:00-03:00`) });

  it("sem passo informado = 15 (o comportamento de sempre)", () => {
    assert.deepEqual(horas({ periodos: COMERCIAL, duracaoMinutos: 300 }), horas({ periodos: COMERCIAL, duracaoMinutos: 300, passoMinutos: 15 }));
  });

  it("5 h em 08:00–18:00: 15 → 08:00…13:00 de 15 em 15; 30 → de 30 em 30; 60 → 08:00…13:00 de hora em hora", () => {
    assert.deepEqual(horas({ periodos: COMERCIAL, duracaoMinutos: 300, passoMinutos: 15 }), de(15, "08:00", "13:00"));
    assert.deepEqual(horas({ periodos: COMERCIAL, duracaoMinutos: 300, passoMinutos: 30 }), de(30, "08:00", "13:00"));
    assert.deepEqual(horas({ periodos: COMERCIAL, duracaoMinutos: 300, passoMinutos: 60 }), ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00"]);
  });

  it("8 h em 08:00–18:00: o último início é sempre 10:00 (11:00 terminaria às 19:00)", () => {
    assert.deepEqual(horas({ periodos: COMERCIAL, duracaoMinutos: 480, passoMinutos: 15 }), de(15, "08:00", "10:00"));
    assert.deepEqual(horas({ periodos: COMERCIAL, duracaoMinutos: 480, passoMinutos: 30 }), ["08:00", "08:30", "09:00", "09:30", "10:00"]);
    assert.deepEqual(horas({ periodos: COMERCIAL, duracaoMinutos: 480, passoMinutos: 60 }), ["08:00", "09:00", "10:00"]);
  });

  it("12 h: num período de 00:00–24:00 → até 12:00 em qualquer passo; em 08:00–18:00, nada", () => {
    const diaTodo = [{ diaSemana: 2, inicio: "00:00", fim: "24:00" }];
    for (const passo of [15, 30, 60]) {
      assert.deepEqual(horas({ periodos: diaTodo, duracaoMinutos: 720, passoMinutos: passo }), de(passo, "00:00", "12:00"), String(passo));
      assert.deepEqual(horas({ periodos: COMERCIAL, duracaoMinutos: 720, passoMinutos: passo }), [], String(passo));
    }
  });

  it("ancoragem no início do período: 08:30 + 60, 08:10 + 30, 08:15 + 15, 13:15 + 60", () => {
    const abre = (inicio: string, fim = "18:00") => [{ diaSemana: 2, inicio, fim }];
    assert.deepEqual(horas({ periodos: abre("08:30"), duracaoMinutos: 60, passoMinutos: 60 }), ["08:30", "09:30", "10:30", "11:30", "12:30", "13:30", "14:30", "15:30", "16:30"]);
    assert.deepEqual(horas({ periodos: abre("08:10"), duracaoMinutos: 60, passoMinutos: 30 }).slice(0, 4), ["08:10", "08:40", "09:10", "09:40"]);
    assert.deepEqual(horas({ periodos: abre("08:15", "10:00"), duracaoMinutos: 60, passoMinutos: 15 }), ["08:15", "08:30", "08:45", "09:00"]);
    assert.deepEqual(horas({ periodos: abre("13:15"), duracaoMinutos: 60, passoMinutos: 60 }), ["13:15", "14:15", "15:15", "16:15"]);
  });

  it("períodos quebrados: cada um com a SUA ancoragem (08:30–12:00 e 13:15–18:00, passo 60)", () => {
    const periodos = [
      { diaSemana: 2, inicio: "08:30", fim: "12:00" },
      { diaSemana: 2, inicio: "13:15", fim: "18:00" },
    ];
    const lista = horas({ periodos, duracaoMinutos: 60, passoMinutos: 60 });
    assert.deepEqual(lista, ["08:30", "09:30", "10:30", "13:15", "14:15", "15:15", "16:15"]);
    assert.equal(new Set(lista).size, lista.length);
    // 5 h e 8 h não cabem em nenhum dos dois (3 h 30 e 4 h 45): o almoço não é atravessado.
    assert.deepEqual(horas({ periodos, duracaoMinutos: 300, passoMinutos: 60 }), []);
  });

  it("5 h e 8 h num período 08:30–18:00: param no último início da grade que cabe", () => {
    const periodos = [{ diaSemana: 2, inicio: "08:30", fim: "18:00" }];
    assert.deepEqual(horas({ periodos, duracaoMinutos: 300, passoMinutos: 60 }), ["08:30", "09:30", "10:30", "11:30", "12:30"]);
    assert.deepEqual(horas({ periodos, duracaoMinutos: 480, passoMinutos: 60 }), ["08:30", "09:30"]);
    // Com 60, 10:30 terminaria 18:30; com 30 e 15, 10:00 está na grade e termina às 18:00.
    assert.deepEqual(horas({ periodos, duracaoMinutos: 480, passoMinutos: 30 }), ["08:30", "09:00", "09:30", "10:00"]);
    assert.equal(horas({ periodos, duracaoMinutos: 480, passoMinutos: 15 }).at(-1), "10:00");
  });

  it("bloqueio e ocupação com a grade do período (08:30, passo 60, 1 h, intervalo 20)", () => {
    const periodos = [{ diaSemana: 2, inicio: "08:30", fim: "18:00" }];
    const bloqueios = [{ dataInicio: TERCA, dataFim: TERCA, horaInicio: "12:00", horaFim: "13:00" }];
    const lista = horas({ periodos, duracaoMinutos: 60, passoMinutos: 60, intervaloMinutos: 20, bloqueios, ocupacoes: [ocupacao("09:30", "10:30")] });
    // 08:30 encostaria na ocupação (+20 min); 10:30 está no intervalo dela; 11:30 tocaria o bloqueio.
    assert.deepEqual(lista, ["13:30", "14:30", "15:30", "16:30"]);
  });

  it("fuso: 08:30 em Manaus é 12:30 UTC, com a grade do período", () => {
    const [primeiro] = calcularHorariosDisponiveis({
      data: TERCA,
      fusoHorario: "America/Manaus",
      agora: new Date("2027-03-01T12:00:00Z"),
      duracaoMinutos: 60,
      intervaloMinutos: 0,
      antecedenciaMinimaMinutos: 0,
      janelaMaximaDias: 30,
      periodos: [{ diaSemana: 2, inicio: "08:30", fim: "18:00" }],
      bloqueios: [],
      ocupacoes: [],
      passoMinutos: 60,
    });
    assert.deepEqual([primeiro?.hora, primeiro?.inicio.toISOString()], ["08:30", "2027-03-02T12:30:00.000Z"]);
  });

  it("períodos quebrados (almoço): cada período no seu passo; o serviço não atravessa o almoço; sem duplicata", () => {
    const lista = horas({ duracaoMinutos: 60, passoMinutos: 60 });
    assert.deepEqual(lista, ["08:00", "09:00", "10:00", "11:00", "14:00", "15:00", "16:00", "17:00"]);
    assert.equal(new Set(lista).size, lista.length);
    assert.deepEqual(horas({ duracaoMinutos: 300, passoMinutos: 30 }), [], "5 h não cabe em 4 h + 4 h");
  });

  it("bloqueio parcial, dia inteiro, ocupação e intervalo continuam valendo com passo 30 e 60", () => {
    const bloqueioParcial = [{ dataInicio: TERCA, dataFim: TERCA, horaInicio: "12:00", horaFim: "13:00" }];
    assert.deepEqual(horas({ periodos: COMERCIAL, duracaoMinutos: 300, passoMinutos: 60, bloqueios: bloqueioParcial }), ["13:00"]);
    assert.deepEqual(horas({ periodos: COMERCIAL, duracaoMinutos: 60, passoMinutos: 30, bloqueios: [{ dataInicio: TERCA, dataFim: TERCA, horaInicio: null, horaFim: null }] }), []);
    // 10:00–11:00 ocupado + 20 min: com passo 30, depois só 11:30; antes, 09:00 (09:00 + 1 h + 20 > 10:00? 10:20 > 10:00 → não) → 08:30.
    const comOcupacao = horas({ periodos: COMERCIAL, duracaoMinutos: 60, intervaloMinutos: 20, passoMinutos: 30, ocupacoes: [ocupacao("10:00", "11:00")] });
    assert.equal(comOcupacao.includes("09:00"), false);
    assert.equal(comOcupacao.includes("08:30"), true);
    assert.equal(comOcupacao.includes("11:00"), false);
    assert.equal(comOcupacao.includes("11:30"), true);
  });

  it("fim do expediente e meia-noite: com passo 60, 18:00–24:00 e 6 h → só 18:00; nada atravessa a meia-noite", () => {
    const noite = [
      { diaSemana: 2, inicio: "18:00", fim: "24:00" },
      { diaSemana: 3, inicio: "00:00", fim: "06:00" },
    ];
    assert.deepEqual(horas({ periodos: noite, duracaoMinutos: 360, passoMinutos: 60 }), ["18:00"]);
    assert.deepEqual(horas({ periodos: noite, duracaoMinutos: 420, passoMinutos: 60 }), []);
  });

  it("fuso: com passo 60, 08:00 em Manaus é 12:00 UTC", () => {
    const [primeiro] = calcularHorariosDisponiveis({
      data: TERCA,
      fusoHorario: "America/Manaus",
      agora: new Date("2027-03-01T12:00:00Z"),
      duracaoMinutos: 60,
      intervaloMinutos: 0,
      antecedenciaMinimaMinutos: 0,
      janelaMaximaDias: 30,
      periodos: COMERCIAL,
      bloqueios: [],
      ocupacoes: [],
      passoMinutos: 60,
    });
    assert.deepEqual([primeiro?.hora, primeiro?.inicio.toISOString()], ["08:00", "2027-03-02T12:00:00.000Z"]);
  });
});

describe("janela = DIAS CORRIDOS à frente, com hoje incluído (decisão de produto)", () => {
  // Terça, 20/10/2026, 10:00 em São Paulo. Grade 08:00–18:00 em TODOS os dias (sábado e domingo também).
  const agora = new Date("2026-10-20T13:00:00Z");
  const todoDia = [1, 2, 3, 4, 5, 6, 7].map((diaSemana) => ({ diaSemana, inicio: "08:00", fim: "18:00" }));
  const doDia = (data: string, entrada: Partial<EntradaDisponibilidade> = {}) => horas({ data, agora, janelaMaximaDias: 7, periodos: todoDia, ...entrada });

  it("A. N = 7: de 20/10 até 27/10, os dois extremos inclusive (8 datas de calendário)", () => {
    assert.deepEqual(janelaDeDatas(agora, "America/Sao_Paulo", 7), { primeiraData: "2026-10-20", ultimaData: "2026-10-27" });
  });

  it("B. hoje está na janela (com os horários que ainda restam)", () => {
    assert.equal(doDia("2026-10-20")[0], "10:00");
  });

  it("C. hoje + N está na janela, o dia inteiro; D. hoje + N + 1 fica fora", () => {
    assert.deepEqual([doDia("2026-10-27")[0], doDia("2026-10-27").at(-1)], ["08:00", "17:30"]);
    assert.deepEqual(doDia("2026-10-28"), []);
  });

  it("E. dias corridos: sábado e domingo contam; quem decide se há horário é a grade, não a janela", () => {
    const datas = Array.from({ length: 9 }, (_, i) => `2026-10-${String(20 + i).padStart(2, "0")}`);
    assert.deepEqual(datas.map((data) => doDia(data).length > 0), [true, true, true, true, true, true, true, true, false], "20 a 27 seguidos, 24/10 (sáb) e 25/10 (dom) inclusive");
    // Sem grade no fim de semana, 24 e 25 continuam DENTRO da janela (27 segue sendo o limite), só sem horário.
    const semFimDeSemana = todoDia.filter((periodo) => periodo.diaSemana <= 5);
    assert.deepEqual([doDia("2026-10-24", { periodos: semFimDeSemana }), doDia("2026-10-25", { periodos: semFimDeSemana })], [[], []]);
    assert.equal(doDia("2026-10-27", { periodos: semFimDeSemana })[0], "08:00");
  });
});
