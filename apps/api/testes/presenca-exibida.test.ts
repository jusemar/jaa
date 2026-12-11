import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { atendimentoDisponivel } from "../src/features/presenca/lib/disponibilidade-atendimento.js";
import { criarPresencaExibida } from "../src/features/presenca/lib/presenca-exibida.js";
import { criarRegistroPresencaEmMemoria } from "../src/features/presenca/lib/registro-presenca.js";
import type { ConfiguracaoAtendimento } from "../src/features/presenca/repositorios/repositorio-disponibilidade-atendimento.js";

/*
 * Regra pura da disponibilidade para atendimento e o anúncio da presença exibida (sem banco: a
 * configuração é injetada). Relógio controlado; tudo em America/Sao_Paulo (UTC−3).
 */

const FUSO = "America/Sao_Paulo";
// 2026-12-15 é terça (ISO 2).
const as = (hora: string) => new Date(`2026-12-15T${hora}:00-03:00`);
const comercial = (operadorAlcancavel = true): ConfiguracaoAtendimento => ({
  operadorAlcancavel,
  funcionamento: { ativo: true, fusoHorario: FUSO, periodos: [{ diaSemana: 2, inicio: "08:00", fim: "18:00" }] },
});

describe("atendimentoDisponivel", () => {
  it("dentro do horário comercial: disponível; fora: indisponível", () => {
    assert.equal(atendimentoDisponivel(comercial(), as("09:00")), true);
    assert.equal(atendimentoDisponivel(comercial(), as("17:59")), true);
    assert.equal(atendimentoDisponivel(comercial(), as("18:00")), false);
    assert.equal(atendimentoDisponivel(comercial(), as("07:59")), false);
  });

  it("sem horário configurado (controle desligado ou sem períodos): 24 h, todos os dias", () => {
    const desligado: ConfiguracaoAtendimento = { operadorAlcancavel: true, funcionamento: { ativo: false, fusoHorario: FUSO, periodos: [{ diaSemana: 2, inicio: "08:00", fim: "09:00" }] } };
    const semPeriodos: ConfiguracaoAtendimento = { operadorAlcancavel: true, funcionamento: { ativo: true, fusoHorario: FUSO, periodos: [] } };
    for (const hora of ["00:00", "03:30", "12:00", "23:59"]) {
      assert.equal(atendimentoDisponivel(desligado, as(hora)), true);
      assert.equal(atendimentoDisponivel(semPeriodos, as(hora)), true);
    }
  });

  it("ninguém autorizado alcançável por push: nunca disponível, nem no horário", () => {
    assert.equal(atendimentoDisponivel(comercial(false), as("09:00")), false);
  });
});

describe("presença exibida", () => {
  function montar(configuracoes: Map<string, ConfiguracaoAtendimento>, inicio: Date) {
    let instante = inicio;
    const presenca = criarRegistroPresencaEmMemoria({ toleranciaOfflineMs: 0 });
    const observadas = new Set<string>();
    const exibida = criarPresencaExibida({
      presenca,
      buscarConfiguracoes: async (ids) => new Map([...configuracoes].filter(([id]) => ids.includes(id))),
      observadas: () => observadas,
      aoFalhar: (erro) => assert.fail(String(erro)),
      agora: () => instante,
      intervaloMs: 60 * 60_000,
    });
    const avisos: { identidadeId: string; online: boolean }[] = [];
    exibida.inscrever((mudanca) => avisos.push(mudanca));
    return { presenca, exibida, observadas, avisos, mudarRelogio: (novo: Date) => (instante = novo) };
  }

  it("abre e fecha o horário: anuncia no minuto da mudança, só para identidade observada", async () => {
    const t = montar(new Map([["empresa", comercial()]]), as("07:59"));
    t.observadas.add("empresa");
    await t.exibida.carregar(["empresa"]);
    assert.equal(t.exibida.estaOnline("empresa"), false);
    t.mudarRelogio(as("08:00"));
    t.exibida.reavaliar();
    t.mudarRelogio(as("12:00"));
    t.exibida.reavaliar();
    t.mudarRelogio(as("18:00"));
    t.exibida.reavaliar();
    assert.deepEqual(t.avisos, [
      { identidadeId: "empresa", online: true },
      { identidadeId: "empresa", online: false },
    ]);
    t.exibida.encerrar();
  });

  it("no horário, a conexão cair não vira offline; fora dele, sim", async () => {
    const t = montar(new Map([["empresa", comercial()]]), as("10:00"));
    t.observadas.add("empresa");
    await t.exibida.carregar(["empresa"]);
    t.presenca.conectar("empresa", "s1");
    t.presenca.desconectar("empresa", "s1");
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(t.avisos, []);

    t.mudarRelogio(as("19:00"));
    t.exibida.reavaliar();
    t.presenca.conectar("empresa", "s2");
    t.presenca.desconectar("empresa", "s2");
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(t.avisos, [
      { identidadeId: "empresa", online: false },
      { identidadeId: "empresa", online: true },
      { identidadeId: "empresa", online: false },
    ]);
    t.exibida.encerrar();
  });

  it("pessoa (sem configuração de atendimento): igual à conexão", async () => {
    const t = montar(new Map(), as("10:00"));
    t.observadas.add("pessoa");
    await t.exibida.carregar(["pessoa"]);
    assert.equal(t.exibida.estaOnline("pessoa"), false);
    t.presenca.conectar("pessoa", "s1");
    assert.equal(t.exibida.estaOnline("pessoa"), true);
    t.presenca.desconectar("pessoa", "s1");
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(t.avisos, [
      { identidadeId: "pessoa", online: true },
      { identidadeId: "pessoa", online: false },
    ]);
    t.exibida.encerrar();
  });

  it("quem deixou de ser observada sai da memória (e não é anunciada)", async () => {
    const t = montar(new Map([["empresa", comercial()]]), as("10:00"));
    t.observadas.add("empresa");
    await t.exibida.carregar(["empresa"]);
    t.observadas.delete("empresa");
    t.exibida.reavaliar();
    assert.equal(t.exibida.estaOnline("empresa"), false);
    t.mudarRelogio(as("19:00"));
    t.exibida.reavaliar();
    assert.deepEqual(t.avisos, []);
    t.exibida.encerrar();
  });
});
