import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { perfisProfissionais } from "@jaa/banco/schema";
import {
  agendamentoSchema,
  dataLocalDoInstante,
  diasDisponiveisServicoSchema,
  disponibilidadeServicoSchema,
  respostaPerfilProfissionalSchema,
  somarDias,
  type PerfilProfissionalDoDono,
} from "@jaa/contratos";
import { inArray } from "drizzle-orm";
import { apagarAgendamentosDosPerfis } from "./apoio/agendamentos.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * CALENDÁRIO DO AGENDAR: os dias do mês com pelo menos um horário (`/dias?mes=`) são EXATAMENTE os dias
 * em que a consulta do dia (`/disponibilidade?data=`) devolve algum horário — o mesmo motor, nunca uma
 * regra a mais. O caso das capturas: Diarista seg–sex 08:00–18:00, intervalo de 20 min, serviços de
 * 8 h e 5 h; um atendimento de 8 h (08:00–16:00) numa segunda tira a segunda do calendário dos dois.
 */

const DIARISTA = "0199b000-0002-7000-8000-00000000003a";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 3 }, (_, i) => `+553198713400${i}`), prefixoIp: "198.18.134." });
let lia: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
const ids = { atividade: "", perfil: "", oito: "", cinco: "", uma: "", doze: "" };
// Quem ganhou a disputa pelo horário (e o agendamento), para cancelar depois.
let concorrido: { quem: Pessoa; id: string } | null = null;

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
// A primeira segunda a partir de depois de amanhã (fora da antecedência) e os dias seguintes dela.
function segunda(): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 1) return data;
  }
}
const diaDaSemana = (deslocamento: number) => somarDias(segunda(), deslocamento);
const instante = (data: string, hora: string) => new Date(`${data}T${hora}:00-03:00`).toISOString();
const mesDe = (data: string) => data.slice(0, 7);

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as Record<string, unknown>, cabecalhos: resposta.headers };
}

async function exigir(metodo: "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown): Promise<PerfilProfissionalDoDono> {
  const resposta = await chamar(lia, metodo, caminho, corpo);
  assert.ok(resposta.status < 300, `${caminho}: ${JSON.stringify(resposta.corpo)}`);
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.corpo).perfil;
  assert.ok(perfil);
  return perfil;
}

const publico = (servicoId: string) => `/profissionais/${lia.identidadeId}/agenda/servicos/${servicoId}`;

async function diasDoMes(servicoId: string, mes: string, quem: Pessoa = ana) {
  const resposta = await chamar(quem, "GET", `${publico(servicoId)}/dias?mes=${mes}`);
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  return diasDisponiveisServicoSchema.parse(resposta.corpo);
}

async function horas(servicoId: string, data: string) {
  const resposta = await chamar(ana, "GET", `${publico(servicoId)}/disponibilidade?data=${data}`);
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  return disponibilidadeServicoSchema.parse(resposta.corpo).horarios.map((horario) => horario.hora);
}

const temDia = async (servicoId: string, data: string) => (await diasDoMes(servicoId, mesDe(data))).datas.includes(data);

async function agendar(pessoa: Pessoa, servicoId: string, data: string, hora: string) {
  return chamar(pessoa, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId, inicio: instante(data, hora) });
}

before(async () => {
  await ctx.iniciar();
  lia = await ctx.criarPessoa(0, "dd_lia", "Lia");
  ana = await ctx.criarPessoa(1, "dd_ana", "Ana");
  beto = await ctx.criarPessoa(2, "dd_beto", "Beto");
  await exigir("POST", "/profissional/perfil");
  await exigir("PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigir("PUT", "/profissional/perfil/base/ponto", { latitude: -19.9191, longitude: -43.9386 });
  const perfil = await exigir("POST", "/profissional/perfil/atividades", { servicoId: DIARISTA });
  ids.atividade = perfil.atividades.find((atividade) => atividade.atividadeId === DIARISTA)?.id ?? "";
  await exigir("PUT", `/profissional/perfil/atividades/${ids.atividade}/horarios`, { periodos: [1, 2, 3, 4, 5].map((diaSemana) => ({ diaSemana, inicio: "08:00", fim: "18:00" })) });
  await exigir("PATCH", `/profissional/perfil/atividades/${ids.atividade}/configuracao`, { permiteAgendamento: true });
  await exigir("PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 60, intervaloMinutos: 20, janelaMaximaDias: 60 });
  await exigir("POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  for (const [chave, nome, duracaoMinutos] of [
    ["oito", "Limpeza residencial", 480],
    ["cinco", "Limpeza externa no prédio", 300],
    ["uma", "Passar roupa", 60],
    ["doze", "Faxina pesada", 720],
  ] as const) {
    const atualizado = await exigir("POST", `/profissional/perfil/atividades/${ids.atividade}/servicos`, { nome, precoCentavos: 15_000, duracaoMinutos });
    ids[chave] = atualizado.atividades.flatMap((atividade) => atividade.servicosOferecidos).find((servico) => servico.nome === nome)?.id ?? "";
  }
  ids.perfil = (await exigir("POST", "/profissional/perfil/ativar")).id;
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, [ids.perfil].filter(Boolean));
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [lia, ana, beto].filter(Boolean).map((pessoa) => pessoa.identidadeId)));
  await ctx.encerrar();
});

describe("dias com horário no calendário", () => {
  it("o mês é EXATAMENTE os dias em que a consulta do dia tem horário (8 h e 5 h), sem repetir, em ordem", async () => {
    const mes = mesDe(segunda());
    for (const servicoId of [ids.oito, ids.cinco]) {
      const { datas } = await diasDoMes(servicoId, mes);
      assert.deepEqual(datas, [...new Set(datas)].sort(), "sem duplicata e em ordem");
      assert.ok(datas.every((data) => data.startsWith(mes)));
      for (let data = `${mes}-01`; data.startsWith(mes); data = somarDias(data, 1)) {
        assert.equal(datas.includes(data), (await horas(servicoId, data)).length > 0, `${servicoId} em ${data}`);
      }
    }
  });

  it("dia livre: só seg–sex, e a duração e o fuso certos voltam com o serviço consultado", async () => {
    const oito = await diasDoMes(ids.oito, mesDe(segunda()));
    assert.equal(oito.duracaoMinutos, 480);
    assert.equal(oito.fusoHorario, "America/Sao_Paulo");
    assert.equal((await diasDoMes(ids.cinco, mesDe(segunda()))).duracaoMinutos, 300);
    assert.ok(oito.datas.includes(segunda()));
    assert.ok(oito.datas.every((data) => ![0, 6].includes(new Date(`${data}T12:00:00Z`).getUTCDay())), "sábado e domingo fechados");
    // 8 h em 08:00–18:00: o último início é 10:00 (termina às 18:00); nada que passe do expediente.
    assert.deepEqual(await horas(ids.oito, segunda()), ["08:00", "08:15", "08:30", "08:45", "09:00", "09:15", "09:30", "09:45", "10:00"]);
    assert.equal((await horas(ids.cinco, segunda())).at(-1), "13:00");
  });

  it("serviço que não cabe no expediente (12 h em 10 h): nenhum dia do mês", async () => {
    assert.deepEqual((await diasDoMes(ids.doze, mesDe(segunda()))).datas, []);
  });

  it("dois clientes no mesmo horário ao mesmo tempo: só um confirma (o calendário não substitui o servidor)", async () => {
    const [daAna, doBeto] = await Promise.all([agendar(ana, ids.oito, segunda(), "08:00"), agendar(beto, ids.oito, segunda(), "08:00")]);
    assert.deepEqual([daAna.status, doBeto.status].sort(), [201, 409]);
    const vencedor = daAna.status === 201 ? daAna : doBeto;
    concorrido = { quem: daAna.status === 201 ? ana : beto, id: agendamentoSchema.parse(vencedor.corpo).id };
  });

  it("segunda com 08:00–16:00 (+20 min): some do calendário de 8 h e de 5 h; 1 h continua, só com o que cabe depois", async () => {
    assert.equal(await temDia(ids.oito, segunda()), false);
    assert.equal(await temDia(ids.cinco, segunda()), false);
    assert.deepEqual(await horas(ids.oito, segunda()), []);
    // Livre a partir de 16:20 → 16:30 é o primeiro passo; 17:00 + 1 h = 18:00 é o último.
    assert.equal(await temDia(ids.uma, segunda()), true);
    assert.deepEqual(await horas(ids.uma, segunda()), ["16:30", "16:45", "17:00"]);
    // A terça continua no calendário.
    assert.equal(await temDia(ids.oito, diaDaSemana(1)), true);
  });

  it("cancelar devolve o dia ao calendário", async () => {
    assert.ok(concorrido);
    assert.equal((await chamar(concorrido.quem, "POST", `/agendamentos/${concorrido.id}/cancelar`)).status, 200);
    assert.equal(await temDia(ids.oito, segunda()), true);
    assert.equal((await horas(ids.oito, segunda()))[0], "08:00");
  });

  it("reagendar libera o dia antigo e ocupa o novo", async () => {
    const criado = await agendar(ana, ids.oito, segunda(), "08:00");
    assert.equal(criado.status, 201, JSON.stringify(criado.corpo));
    const { id } = agendamentoSchema.parse(criado.corpo);
    assert.equal(await temDia(ids.oito, segunda()), false);

    const terca = diaDaSemana(1);
    assert.equal((await chamar(ana, "POST", `/agendamentos/${id}/reagendar`, { inicio: instante(terca, "09:00") })).status, 200);
    assert.equal(await temDia(ids.oito, segunda()), true, "a segunda volta");
    // 09:00–17:00 na terça: antes não cabe 8 h (08:00 + 8 h + 20 min passa de 09:00) e depois também não.
    assert.equal(await temDia(ids.oito, terca), false, "a terça sai");
    assert.equal(await temDia(ids.cinco, terca), false);
    // Nem 1 h: antes, 08:00 + 1 h + 20 min passa de 09:00; depois, livre só a partir de 17:20 (17:30 + 1 h > 18:00).
    assert.equal(await temDia(ids.uma, terca), false);
  });

  it("bloqueio parcial e de dia inteiro", async () => {
    const quarta = diaDaSemana(2);
    const quinta = diaDaSemana(3);
    await exigir("POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: quarta, horaInicio: "12:00", horaFim: "13:00" });
    const perfil = await exigir("POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: quinta });
    try {
      // Quarta 12:00–13:00 bloqueado: 8 h não cabe nem antes (4 h) nem depois (5 h); 5 h só às 13:00.
      assert.equal(await temDia(ids.oito, quarta), false);
      assert.equal(await temDia(ids.cinco, quarta), true);
      assert.deepEqual(await horas(ids.cinco, quarta), ["13:00"]);
      // Quinta inteira bloqueada: nenhum serviço.
      for (const servicoId of [ids.oito, ids.cinco, ids.uma]) assert.equal(await temDia(servicoId, quinta), false);
    } finally {
      for (const bloqueio of perfil.agenda.bloqueios) await chamar(lia, "DELETE", `/profissional/perfil/agenda/bloqueios/${bloqueio.id}`);
    }
    assert.equal(await temDia(ids.oito, quarta), true);
    assert.equal(await temDia(ids.oito, quinta), true);
  });

  it("o profissional consulta pelas regras dele (rota própria), igual à consulta do dia dele", async () => {
    const mes = mesDe(segunda());
    const resposta = await chamar(lia, "GET", `/profissional/agenda/servicos/${ids.oito}/dias?mes=${mes}`);
    assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
    const { datas } = diasDisponiveisServicoSchema.parse(resposta.corpo);
    for (const data of [segunda(), diaDaSemana(1), diaDaSemana(5)]) {
      const dia = disponibilidadeServicoSchema.parse((await chamar(lia, "GET", `/profissional/agenda/servicos/${ids.oito}/disponibilidade?data=${data}`)).corpo);
      assert.equal(datas.includes(data), dia.horarios.length > 0, data);
    }
  });

  it("nada fica em cache: a resposta do mês e a do dia dizem no-store", async () => {
    const mes = await chamar(ana, "GET", `${publico(ids.oito)}/dias?mes=${mesDe(segunda())}`);
    const dia = await chamar(ana, "GET", `${publico(ids.oito)}/disponibilidade?data=${segunda()}`);
    assert.equal(mes.cabecalhos["cache-control"], "no-store");
    assert.equal(dia.cabecalhos["cache-control"], "no-store");
  });

  it("mês inválido → 400; serviço inexistente → 404; mês fora da janela → nenhum dia", async () => {
    for (const consulta of ["mes=2026-13", "mes=2026-1", "", `mes=${mesDe(segunda())}&data=${segunda()}`]) {
      assert.equal((await chamar(ana, "GET", `${publico(ids.oito)}/dias?${consulta}`)).status, 400, consulta);
    }
    assert.equal((await chamar(ana, "GET", `${publico(randomUUID())}/dias?mes=${mesDe(segunda())}`)).status, 404);
    assert.deepEqual((await diasDoMes(ids.oito, mesDe(somarDias(hoje(), -40)))).datas, []);
    assert.deepEqual((await diasDoMes(ids.oito, mesDe(somarDias(hoje(), 120)))).datas, []);
  });
});
