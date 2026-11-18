import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { agendamentos, perfisProfissionais } from "@jaa/banco/schema";
import {
  agendamentoSchema,
  dataLocalDoInstante,
  detalheAgendamentoSchema,
  diasDisponiveisServicoSchema,
  disponibilidadeServicoSchema,
  respostaPerfilProfissionalSchema,
  somarDias,
  type PerfilProfissionalDoDono,
} from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { apagarAgendamentosDosPerfis } from "./apoio/agendamentos.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * PASSO DOS HORÁRIOS DE INÍCIO configurável (15, 30 ou 60). É a MESMA configuração em todos os caminhos:
 * consulta do dia, calendário do mês, confirmação do cliente, agendamento manual e reagendamento. Um
 * início fora da grade é recusado mesmo que caiba. Diarista seg–sex 08:00–18:00, sem intervalo.
 */

const DIARISTA = "0199b000-0002-7000-8000-00000000003a";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 3 }, (_, i) => `+553198713500${i}`), prefixoIp: "198.18.135." });
let lia: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
const ids = { atividade: "", perfil: "", oito: "", cinco: "" };
// Agendamentos feitos com o passo de 15, para conferir que mudar o passo não os altera.
const historico: string[] = [];

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function segunda(): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 1) return data;
  }
}
const diaDaSemana = (deslocamento: number) => somarDias(segunda(), deslocamento);
const instante = (data: string, hora: string) => new Date(`${data}T${hora}:00-03:00`).toISOString();

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as Record<string, unknown> };
}

async function exigir(metodo: "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown): Promise<PerfilProfissionalDoDono> {
  const resposta = await chamar(lia, metodo, caminho, corpo);
  assert.ok(resposta.status < 300, `${caminho}: ${JSON.stringify(resposta.corpo)}`);
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.corpo).perfil;
  assert.ok(perfil);
  return perfil;
}

const passo = async (passoHorariosMinutos: number) => (await exigir("PATCH", "/profissional/perfil/agenda", { passoHorariosMinutos })).agenda.passoHorariosMinutos;
const publico = (servicoId: string) => `/profissionais/${lia.identidadeId}/agenda/servicos/${servicoId}`;

async function horas(servicoId: string, data: string) {
  const resposta = await chamar(ana, "GET", `${publico(servicoId)}/disponibilidade?data=${data}`);
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  return disponibilidadeServicoSchema.parse(resposta.corpo).horarios.map((horario) => horario.hora);
}

const agendar = (pessoa: Pessoa, servicoId: string, data: string, hora: string) =>
  chamar(pessoa, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId, inicio: instante(data, hora) });

const inicioNoBanco = async (id: string) => (await ctx.banco.select({ inicio: agendamentos.inicio, fim: agendamentos.fim }).from(agendamentos).where(eq(agendamentos.id, id)))[0];

before(async () => {
  await ctx.iniciar();
  lia = await ctx.criarPessoa(0, "ph_lia", "Lia");
  ana = await ctx.criarPessoa(1, "ph_ana", "Ana");
  beto = await ctx.criarPessoa(2, "ph_beto", "Beto");
  await exigir("POST", "/profissional/perfil");
  await exigir("PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigir("PUT", "/profissional/perfil/base/ponto", { latitude: -19.9191, longitude: -43.9386 });
  const perfil = await exigir("POST", "/profissional/perfil/atividades", { servicoId: DIARISTA });
  ids.atividade = perfil.atividades.find((atividade) => atividade.atividadeId === DIARISTA)?.id ?? "";
  await exigir("PUT", `/profissional/perfil/atividades/${ids.atividade}/horarios`, { periodos: [1, 2, 3, 4, 5].map((diaSemana) => ({ diaSemana, inicio: "08:00", fim: "18:00" })) });
  await exigir("PATCH", `/profissional/perfil/atividades/${ids.atividade}/configuracao`, { permiteAgendamento: true });
  await exigir("PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 0, intervaloMinutos: 0, janelaMaximaDias: 60 });
  await exigir("POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  for (const [chave, nome, duracaoMinutos] of [
    ["oito", "Limpeza residencial", 480],
    ["cinco", "Limpeza externa no prédio", 300],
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

describe("configuração do passo", () => {
  it("perfil sem configuração = 15, e a consulta continua de 15 em 15", async () => {
    const perfil = respostaPerfilProfissionalSchema.parse((await chamar(lia, "GET", "/profissional/perfil")).corpo).perfil;
    assert.equal(perfil?.agenda.passoHorariosMinutos, 15);
    assert.deepEqual((await horas(ids.cinco, segunda())).slice(0, 3), ["08:00", "08:15", "08:30"]);
  });

  it("valor inválido é recusado e nada muda (20, 45, 0, \"30\")", async () => {
    for (const passoHorariosMinutos of [20, 45, 0, "30"]) {
      const resposta = await chamar(lia, "PATCH", "/profissional/perfil/agenda", { passoHorariosMinutos });
      assert.equal(resposta.status, 400, String(passoHorariosMinutos));
    }
    assert.equal(respostaPerfilProfissionalSchema.parse((await chamar(lia, "GET", "/profissional/perfil")).corpo).perfil?.agenda.passoHorariosMinutos, 15);
  });

  it("um agendamento feito com 15 (às 08:15) para conferir o histórico depois", async () => {
    const criado = await agendar(ana, ids.cinco, diaDaSemana(4), "08:15");
    assert.equal(criado.status, 201, JSON.stringify(criado.corpo));
    historico.push(agendamentoSchema.parse(criado.corpo).id);
  });

  it("15, 30 e 60 persistem e não mexem no intervalo entre atendimentos", async () => {
    for (const valor of [30, 60, 15]) assert.equal(await passo(valor), valor);
    const perfil = respostaPerfilProfissionalSchema.parse((await chamar(lia, "GET", "/profissional/perfil")).corpo).perfil;
    assert.deepEqual([perfil?.agenda.passoHorariosMinutos, perfil?.agenda.intervaloMinutos], [15, 0]);
  });
});

describe("todos os caminhos usam o passo configurado", () => {
  it("5 h e 8 h em 08:00–18:00 com cada passo (o último início sempre cabe)", async () => {
    const esperado: Record<number, { cinco: string[]; oito: string[] }> = {
      30: { cinco: ["08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00"], oito: ["08:00", "08:30", "09:00", "09:30", "10:00"] },
      60: { cinco: ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00"], oito: ["08:00", "09:00", "10:00"] },
    };
    for (const valor of [30, 60] as const) {
      await passo(valor);
      assert.deepEqual(await horas(ids.cinco, diaDaSemana(1)), esperado[valor].cinco, `5 h, passo ${valor}`);
      assert.deepEqual(await horas(ids.oito, diaDaSemana(1)), esperado[valor].oito, `8 h, passo ${valor}`);
    }
    await passo(15);
    assert.equal((await horas(ids.oito, diaDaSemana(1))).length, 9, "8 h com 15: 08:00…10:00");
  });

  it("o calendário do mês é igual à consulta do dia com cada passo", async () => {
    const mes = segunda().slice(0, 7);
    for (const valor of [15, 30, 60]) {
      await passo(valor);
      const { datas } = diasDisponiveisServicoSchema.parse((await chamar(ana, "GET", `${publico(ids.oito)}/dias?mes=${mes}`)).corpo);
      for (let data = `${mes}-01`; data.startsWith(mes); data = somarDias(data, 1)) {
        assert.equal(datas.includes(data), (await horas(ids.oito, data)).length > 0, `passo ${valor}, ${data}`);
      }
    }
  });

  it("confirmação do cliente: com 30, 08:15 é recusado mesmo cabendo; 08:30 é aceito", async () => {
    await passo(30);
    const fora = await agendar(ana, ids.cinco, segunda(), "08:15");
    assert.equal(fora.status, 409, JSON.stringify(fora.corpo));
    assert.equal(fora.corpo.codigo, "HORARIO_INDISPONIVEL");
    const dentro = await agendar(ana, ids.cinco, segunda(), "08:30");
    assert.equal(dentro.status, 201, JSON.stringify(dentro.corpo));
  });

  it("agendamento manual do profissional: com 60, 09:30 é recusado e 13:00 é aceito", async () => {
    await passo(60);
    const terca = diaDaSemana(1);
    const fora = await chamar(lia, "POST", "/profissional/agendamentos", { idCliente: randomUUID(), clienteIdentidadeId: beto.identidadeId, servicoId: ids.cinco, inicio: instante(terca, "09:30") });
    assert.equal(fora.status, 409, JSON.stringify(fora.corpo));
    const dentro = await chamar(lia, "POST", "/profissional/agendamentos", { idCliente: randomUUID(), clienteIdentidadeId: beto.identidadeId, servicoId: ids.cinco, inicio: instante(terca, "13:00") });
    assert.equal(dentro.status, 201, JSON.stringify(dentro.corpo));
  });

  it("reagendamento: com 60, os horários saem de hora em hora; 10:30 é recusado e 10:00 é aceito", async () => {
    await passo(60);
    const quarta = diaDaSemana(2);
    const criado = await agendar(ana, ids.cinco, quarta, "08:00");
    assert.equal(criado.status, 201, JSON.stringify(criado.corpo));
    const { id } = agendamentoSchema.parse(criado.corpo);
    const opcoes = disponibilidadeServicoSchema.parse((await chamar(ana, "GET", `/agendamentos/${id}/horarios?data=${quarta}`)).corpo).horarios.map((horario) => horario.hora);
    assert.deepEqual(opcoes, ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00"]);
    assert.equal((await chamar(ana, "POST", `/agendamentos/${id}/reagendar`, { inicio: instante(quarta, "10:30") })).status, 409);
    const movido = await chamar(ana, "POST", `/agendamentos/${id}/reagendar`, { inicio: instante(quarta, "10:00") });
    assert.equal(movido.status, 200, JSON.stringify(movido.corpo));
    assert.equal(detalheAgendamentoSchema.parse(movido.corpo).agendamento.inicio, instante(quarta, "10:00"));
  });

  it("concorrência com passo 60: dois clientes no mesmo horário, só um confirma", async () => {
    await passo(60);
    const quinta = diaDaSemana(3);
    const [daAna, doBeto] = await Promise.all([agendar(ana, ids.oito, quinta, "09:00"), agendar(beto, ids.oito, quinta, "09:00")]);
    assert.deepEqual([daAna.status, doBeto.status].sort(), [201, 409]);
  });
});

describe("mudar o passo não mexe no que já foi marcado", () => {
  it("15 → 30 → 60: o agendamento das 08:15 continua 08:15 (e o fim também)", async () => {
    const [id] = historico;
    assert.ok(id);
    const antes = await inicioNoBanco(id);
    for (const valor of [30, 60]) await passo(valor);
    assert.deepEqual(await inicioNoBanco(id), antes);
    assert.equal(antes?.inicio.toISOString(), instante(diaDaSemana(4), "08:15"));
    const lista = (await chamar(ana, "GET", "/agendamentos?situacao=proximos")).corpo as { itens: Array<{ id: string; hora: string }> };
    assert.equal(lista.itens.find((item) => item.id === id)?.hora, "08:15");
    await passo(15);
  });
});

describe("a grade começa no início de CADA período (08:30–12:00 e 13:15–18:00, passo 60)", () => {
  const [seg, ter, qua] = [7, 8, 9].map(diaDaSemana);

  before(async () => {
    await exigir("PUT", `/profissional/perfil/atividades/${ids.atividade}/horarios`, {
      periodos: [1, 2, 3, 4, 5].flatMap((diaSemana) => [
        { diaSemana, inicio: "08:30", fim: "12:00" },
        { diaSemana, inicio: "13:15", fim: "18:00" },
      ]),
    });
    await passo(60);
  });

  it("dia, mês, cliente, agendamento manual e reagendamento usam a mesma grade", async () => {
    // 1 h não existe aqui; 5 h (300) não cabe em nenhum dos dois períodos.
    const uma = await exigir("POST", `/profissional/perfil/atividades/${ids.atividade}/servicos`, { nome: "Passar roupa", precoCentavos: 5_000, duracaoMinutos: 60 });
    const servicoId = uma.atividades.flatMap((atividade) => atividade.servicosOferecidos).find((servico) => servico.nome === "Passar roupa")?.id ?? "";
    assert.deepEqual(await horas(servicoId, seg), ["08:30", "09:30", "10:30", "13:15", "14:15", "15:15", "16:15"]);
    assert.deepEqual(await horas(ids.cinco, seg), []);
    const mes = seg.slice(0, 7);
    const { datas } = diasDisponiveisServicoSchema.parse((await chamar(ana, "GET", `${publico(servicoId)}/dias?mes=${mes}`)).corpo);
    for (let data = `${mes}-01`; data.startsWith(mes); data = somarDias(data, 1)) assert.equal(datas.includes(data), (await horas(servicoId, data)).length > 0, data);

    // Cliente: 09:00 cabe no período mas não é da grade → recusado; 09:30 → aceito.
    const fora = await agendar(ana, servicoId, seg, "09:00");
    assert.equal(fora.status, 409, JSON.stringify(fora.corpo));
    const dentro = await agendar(ana, servicoId, seg, "09:30");
    assert.equal(dentro.status, 201, JSON.stringify(dentro.corpo));

    // Manual do profissional: 13:00 (antes do período) e 14:00 (fora da grade) recusados; 14:15 aceito.
    for (const hora of ["13:00", "14:00"]) {
      const resposta = await chamar(lia, "POST", "/profissional/agendamentos", { idCliente: randomUUID(), clienteIdentidadeId: beto.identidadeId, servicoId, inicio: instante(ter, hora) });
      assert.equal(resposta.status, 409, hora);
    }
    const manual = await chamar(lia, "POST", "/profissional/agendamentos", { idCliente: randomUUID(), clienteIdentidadeId: beto.identidadeId, servicoId, inicio: instante(ter, "14:15") });
    assert.equal(manual.status, 201, JSON.stringify(manual.corpo));

    // Reagendar o da Ana para quarta: 10:00 recusado, 10:30 aceito.
    const { id } = agendamentoSchema.parse(dentro.corpo);
    const opcoes = disponibilidadeServicoSchema.parse((await chamar(ana, "GET", `/agendamentos/${id}/horarios?data=${qua}`)).corpo).horarios.map((horario) => horario.hora);
    assert.deepEqual(opcoes, ["08:30", "09:30", "10:30", "13:15", "14:15", "15:15", "16:15"]);
    assert.equal((await chamar(ana, "POST", `/agendamentos/${id}/reagendar`, { inicio: instante(qua, "10:00") })).status, 409);
    assert.equal((await chamar(ana, "POST", `/agendamentos/${id}/reagendar`, { inicio: instante(qua, "10:30") })).status, 200);
  });

  it("os agendamentos de antes continuam onde estavam (08:15 segue 08:15)", async () => {
    const [id] = historico;
    assert.equal((await inicioNoBanco(id ?? ""))?.inicio.toISOString(), instante(diaDaSemana(4), "08:15"));
  });
});

describe("seg–sex 08:30–18:00 (o caso do teste manual): o mês TEM dias com horário", () => {
  const [seg, ter, qua] = [14, 15, 16].map(diaDaSemana);
  const sab = diaDaSemana(19);
  const datasDoMes = async (servicoId: string, mes: string) => diasDisponiveisServicoSchema.parse((await chamar(ana, "GET", `${publico(servicoId)}/dias?mes=${mes}`)).corpo).datas;

  before(async () => {
    await exigir("PUT", `/profissional/perfil/atividades/${ids.atividade}/horarios`, { periodos: [1, 2, 3, 4, 5].map((diaSemana) => ({ diaSemana, inicio: "08:30", fim: "18:00" })) });
    await exigir("PATCH", "/profissional/perfil/agenda", { intervaloMinutos: 20, janelaMaximaDias: 60 });
  });

  it("5 h e 8 h com passo 15, 30 e 60, a partir das 08:30 e até o último início que cabe", async () => {
    const esperado = {
      15: { cinco: ["08:30", "13:00"], oito: ["08:30", "10:00"] },
      30: { cinco: ["08:30", "13:00"], oito: ["08:30", "10:00"] },
      60: { cinco: ["08:30", "12:30"], oito: ["08:30", "09:30"] },
    } as const;
    for (const valor of [15, 30, 60] as const) {
      await passo(valor);
      const cinco = await horas(ids.cinco, seg);
      const oito = await horas(ids.oito, seg);
      assert.deepEqual([cinco[0], cinco.at(-1)], esperado[valor].cinco, `5 h, passo ${valor}`);
      assert.deepEqual([oito[0], oito.at(-1)], esperado[valor].oito, `8 h, passo ${valor}`);
      assert.equal(new Set(cinco).size, cinco.length);
      // O mês tem dias com horário, e é exatamente o que a consulta do dia diz.
      const mes = seg.slice(0, 7);
      const datas = await datasDoMes(ids.cinco, mes);
      assert.ok(datas.includes(seg), `passo ${valor}: ${seg} no calendário`);
      for (const data of [seg, ter, sab].filter((dia) => dia.startsWith(mes))) assert.equal(datas.includes(data), (await horas(ids.cinco, data)).length > 0, data);
    }
  });

  it("fim de semana fechado, bloqueio e ocupação tiram só o dia afetado", async () => {
    await passo(60);
    assert.deepEqual(await horas(ids.cinco, sab), [], "sábado fechado");
    const bloqueado = await exigir("POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: ter });
    assert.deepEqual(await horas(ids.cinco, ter), []);
    // 08:30–16:30 ocupado (+20 min): 5 h não cabe mais na quarta.
    const ocupado = await agendar(beto, ids.oito, qua, "08:30");
    assert.equal(ocupado.status, 201, JSON.stringify(ocupado.corpo));
    assert.deepEqual(await horas(ids.cinco, qua), []);
    assert.equal((await horas(ids.cinco, seg)).length, 5, "a segunda continua com horário");
    for (const bloqueio of bloqueado.agenda.bloqueios) await ctx.api(lia, "DELETE", `/profissional/perfil/agenda/bloqueios/${bloqueio.id}`);
  });

  it("janela curta: o mês além do limite não tem dia — e isso é a configuração, não falta de horário", async () => {
    await exigir("PATCH", "/profissional/perfil/agenda", { janelaMaximaDias: 7 });
    assert.deepEqual(await horas(ids.cinco, seg), [], "a 14+ dias, fora da janela de 7");
    const agenda = (await chamar(ana, "GET", `/profissionais/${lia.identidadeId}/agenda`)).corpo as { ultimaData: string };
    assert.equal(agenda.ultimaData, somarDias(hoje(), 7));
    await exigir("PATCH", "/profissional/perfil/agenda", { janelaMaximaDias: 60 });
    assert.equal((await horas(ids.cinco, seg)).length > 0, true, "com a janela de volta, o dia volta");
  });
});
