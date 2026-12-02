import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { ESPERA_MAXIMA_APOS_FALHA_MS, criarRegistroAtividade, iniciarRotinaSobDemanda, type ProximaVolta } from "../src/lib/rotina-sob-demanda.js";

/*
 * As rotinas periódicas deixam o banco dormir: sem atividade HTTP, só perguntam ao banco no próximo
 * vencimento que a volta anterior informou. Relógio simulado: nenhum teste espera tempo real.
 */

const INTERVALO = 1_000;

function montar(respostas: ProximaVolta[] | (() => ProximaVolta), aoFalhar?: (erro: unknown) => void) {
  mock.timers.enable({ apis: ["setInterval", "Date"], now: 0 });
  const atividade = criarRegistroAtividade();
  let voltas = 0;
  const rotina = iniciarRotinaSobDemanda({
    intervaloMs: INTERVALO,
    atividade,
    executar: async () => {
      voltas += 1;
      if (typeof respostas === "function") return respostas();
      return respostas.length > 1 ? (respostas.shift() ?? null) : (respostas[0] ?? null);
    },
    aoFalhar,
  });
  const avancar = async (ms: number) => {
    mock.timers.tick(ms);
    // Deixa as promessas da volta assentarem.
    await new Promise((resolver) => setImmediate(resolver));
  };
  // O registro nasce "agora" (conta como atividade da subida); a primeira volta vem 1 ms depois.
  mock.timers.tick(1);
  return { atividade, rotina, avancar, voltas: () => voltas };
}

describe("rotina sob demanda", () => {
  it("sem atividade e sem vencimento, não volta a consultar depois da primeira volta", async (t) => {
    t.after(() => mock.timers.reset());
    const { rotina, avancar, voltas } = montar([null]);
    await rotina.executarAgora();
    assert.equal(voltas(), 1);
    for (let i = 0; i < 100; i += 1) await avancar(INTERVALO);
    assert.equal(voltas(), 1);
    rotina.encerrar();
  });

  it("atividade HTTP faz a volta seguinte rodar (uma vez só por atividade)", async (t) => {
    t.after(() => mock.timers.reset());
    const { atividade, rotina, avancar, voltas } = montar([null]);
    await rotina.executarAgora();
    await avancar(INTERVALO * 3);
    assert.equal(voltas(), 1);
    atividade.registrar();
    await avancar(INTERVALO);
    assert.equal(voltas(), 2);
    await avancar(INTERVALO * 5);
    assert.equal(voltas(), 2);
    rotina.encerrar();
  });

  it("com vencimento informado, roda no primeiro intervalo depois dele e não antes", async (t) => {
    t.after(() => mock.timers.reset());
    // Primeira volta: próximo vencimento em 10 s; depois, nada.
    const { rotina, avancar, voltas } = montar([10_000, null]);
    await rotina.executarAgora();
    await avancar(9_000);
    assert.equal(voltas(), 1);
    await avancar(1_000);
    assert.equal(voltas(), 2);
    await avancar(60_000);
    assert.equal(voltas(), 2);
    rotina.encerrar();
  });

  it("trabalho vivo (vencimento já passado) mantém o ritmo normal", async (t) => {
    t.after(() => mock.timers.reset());
    const { rotina, avancar, voltas } = montar([0]);
    await rotina.executarAgora();
    for (let i = 0; i < 5; i += 1) await avancar(INTERVALO);
    assert.equal(voltas(), 6);
    rotina.encerrar();
  });

  it("falha numa volta tenta de novo no intervalo seguinte", async (t) => {
    t.after(() => mock.timers.reset());
    let falhar = true;
    const { rotina, avancar, voltas } = montar(() => {
      if (falhar) {
        falhar = false;
        throw new Error("banco indisponível");
      }
      return null;
    });
    await rotina.executarAgora();
    assert.equal(voltas(), 1);
    await avancar(INTERVALO);
    assert.equal(voltas(), 2);
    await avancar(INTERVALO * 10);
    assert.equal(voltas(), 2);
    rotina.encerrar();
  });

  it("erro persistente sem atividade espera cada vez mais (não consulta o banco a cada intervalo para sempre)", async (t) => {
    t.after(() => mock.timers.reset());
    const { rotina, avancar, voltas } = montar(() => {
      throw new Error("erro persistente");
    });
    await rotina.executarAgora();
    // Tentativas em 1, 2, 4, 8 intervalos depois da anterior.
    const esperado = [1, 2, 4, 8];
    let total = 1;
    for (const intervalos of esperado) {
      await avancar(INTERVALO * (intervalos - 1));
      assert.equal(voltas(), total, `não deveria tentar antes de ${intervalos} intervalos`);
      await avancar(INTERVALO);
      total += 1;
      assert.equal(voltas(), total);
    }
    // Teto: depois de chegar nele, uma tentativa a cada ESPERA_MAXIMA_APOS_FALHA_MS (nunca desiste).
    const passos = (ms: number) => ms / INTERVALO;
    for (let i = 0; i < passos(ESPERA_MAXIMA_APOS_FALHA_MS * 3); i += 1) await avancar(INTERVALO);
    const antes = voltas();
    for (let i = 0; i < passos(ESPERA_MAXIMA_APOS_FALHA_MS * 3); i += 1) await avancar(INTERVALO);
    assert.equal(voltas() - antes, 3, "uma tentativa por teto de espera");
    rotina.encerrar();
  });

  it("com atividade, a tentativa depois de erro volta ao intervalo normal; o sucesso zera a espera", async (t) => {
    t.after(() => mock.timers.reset());
    let falhar = 3;
    const { atividade, rotina, avancar, voltas } = montar(() => {
      if (falhar > 0) {
        falhar -= 1;
        throw new Error("banco indisponível");
      }
      return 0;
    });
    await rotina.executarAgora();
    atividade.registrar();
    await avancar(INTERVALO);
    assert.equal(voltas(), 2, "atividade ignora a espera");
    atividade.registrar();
    await avancar(INTERVALO);
    assert.equal(voltas(), 3);
    // Sem atividade: espera 4 intervalos (terceira falha); depois o sucesso volta ao ritmo normal.
    await avancar(INTERVALO * 4);
    assert.equal(voltas(), 4);
    await avancar(INTERVALO);
    assert.equal(voltas(), 5);
    rotina.encerrar();
  });

  it("banco INALCANÇÁVEL: tenta em todo intervalo (não gasta computação) e loga só a 1ª, 2ª, 4ª, 8ª… falha", async (t) => {
    t.after(() => mock.timers.reset());
    const logadas: number[] = [];
    let falhas = 0;
    // O Drizzle embrulha a falha do driver: a classificação olha a CAUSA, nunca o SQL da mensagem.
    const erroDeConexao = () => new Error("Failed query: select 1\nparams: ", { cause: Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), { code: "ECONNREFUSED" }) });
    const { rotina, avancar, voltas } = montar(
      () => {
        falhas += 1;
        throw erroDeConexao();
      },
      () => logadas.push(falhas),
    );
    await rotina.executarAgora();
    for (let i = 0; i < 9; i += 1) await avancar(INTERVALO);
    assert.equal(voltas(), 10, "uma tentativa por intervalo, sem backoff");
    assert.deepEqual(logadas, [1, 2, 4, 8]);
    rotina.encerrar();
  });

  it("lembrete que venceu durante a queda do banco é processado no primeiro intervalo depois que ele volta", async (t) => {
    t.after(() => mock.timers.reset());
    // O banco cai antes do vencimento (10 s) e só volta aos 600 s, sem nenhuma requisição HTTP no meio.
    let processadoEm: number | null = null;
    const { rotina, avancar, voltas } = montar(() => {
      const agora = Date.now();
      if (agora > 5_000 && agora < 600_000) throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
      if (agora >= 10_000 && processadoEm === null) processadoEm = agora;
      return processadoEm === null ? 10_000 : null;
    });
    await rotina.executarAgora();
    for (let i = 0; i < 700; i += 1) await avancar(INTERVALO);
    assert.ok(processadoEm !== null && processadoEm >= 600_000 && processadoEm <= 600_000 + INTERVALO, `processado em ${processadoEm}`);
    // Depois de processar, sem vencimento: para de consultar.
    const depois = voltas();
    for (let i = 0; i < 100; i += 1) await avancar(INTERVALO);
    assert.equal(voltas(), depois);
    rotina.encerrar();
  });

  it("requisição que chega DURANTE uma volta faz a volta seguinte rodar (o comando pode ter commitado depois da leitura)", async (t) => {
    t.after(() => mock.timers.reset());
    let registrarDuranteAVolta: (() => void) | null = null;
    const { atividade, rotina, avancar, voltas } = montar(() => {
      registrarDuranteAVolta?.();
      registrarDuranteAVolta = null;
      return null;
    });
    await rotina.executarAgora();
    await avancar(INTERVALO * 3);
    assert.equal(voltas(), 1);
    // A volta 2 roda por causa desta atividade; DENTRO dela chega outra requisição.
    atividade.registrar();
    registrarDuranteAVolta = () => atividade.registrar();
    await avancar(INTERVALO);
    assert.equal(voltas(), 2);
    await avancar(INTERVALO);
    assert.equal(voltas(), 3, "a atividade do meio da volta não pode ser esquecida");
    await avancar(INTERVALO * 5);
    assert.equal(voltas(), 3);
    rotina.encerrar();
  });

  it("volta lenta: o tique seguinte não inicia outra em paralelo", async (t) => {
    t.after(() => mock.timers.reset());
    mock.timers.enable({ apis: ["setInterval", "Date"], now: 0 });
    let emAndamento = 0;
    let maximo = 0;
    let liberar: (() => void) | null = null;
    const rotina = iniciarRotinaSobDemanda({
      intervaloMs: INTERVALO,
      executar: async () => {
        emAndamento += 1;
        maximo = Math.max(maximo, emAndamento);
        await new Promise<void>((resolver) => (liberar = resolver));
        emAndamento -= 1;
        return 0;
      },
    });
    for (let i = 0; i < 5; i += 1) {
      mock.timers.tick(INTERVALO);
      await new Promise((resolver) => setImmediate(resolver));
    }
    assert.equal(maximo, 1);
    (liberar as (() => void) | null)?.();
    rotina.encerrar();
  });

  it("reageAAtividade: false — atividade não dispara volta; só a subida e o vencimento (retenção)", async (t) => {
    t.after(() => mock.timers.reset());
    mock.timers.enable({ apis: ["setInterval", "Date"], now: 0 });
    const atividade = criarRegistroAtividade();
    let voltas = 0;
    const rotina = iniciarRotinaSobDemanda({
      intervaloMs: INTERVALO,
      atividade,
      reageAAtividade: false,
      executar: async () => {
        voltas += 1;
        return Date.now() + INTERVALO * 50;
      },
    });
    const avancar = async (ms: number) => {
      mock.timers.tick(ms);
      await new Promise((resolver) => setImmediate(resolver));
    };
    await rotina.executarAgora();
    for (let i = 0; i < 10; i += 1) {
      atividade.registrar();
      await avancar(INTERVALO);
    }
    assert.equal(voltas, 1, "uso contínuo não faz a retenção rodar");
    for (let i = 0; i < 40; i += 1) await avancar(INTERVALO);
    assert.equal(voltas, 2, "o vencimento informado continua valendo");
    rotina.encerrar();
  });

  it("encerrar para o relógio", async (t) => {
    t.after(() => mock.timers.reset());
    const { rotina, avancar, voltas } = montar([0]);
    await rotina.executarAgora();
    rotina.encerrar();
    await avancar(INTERVALO * 10);
    assert.equal(voltas(), 1);
  });
});
