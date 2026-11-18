import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { perfisProfissionais, servicosOferecidos } from "@jaa/banco/schema";
import {
  agendamentoSchema,
  dataLocalDoInstante,
  detalheAgendamentoSchema,
  disponibilidadeServicoSchema,
  minutosDaDuracao,
  respostaPerfilProfissionalSchema,
  somarDias,
  type PerfilProfissionalDoDono,
} from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { apagarAgendamentosDosPerfis } from "./apoio/agendamentos.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * DURAÇÃO INFORMADA EM HORAS: a tela converte ("6 horas" → 360) e a API continua recebendo, guardando e
 * calculando em MINUTOS. Aqui o caminho inteiro com um serviço de 6 h — criar, editar, disponibilidade,
 * conflito, agendamento pelo cliente, pelo profissional e reagendamento — e o limite de 12 h.
 * Lia: Pintor, terça 07:00–19:00 (um período só), sem antecedência nem intervalo.
 */

const PINTOR = "0199b000-0002-7000-8000-000000000029";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 3 }, (_, i) => `+553198713300${i}`), prefixoIp: "198.18.133." });
let lia: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
const ids = { atividade: "", limpeza: "", perfil: "" };

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return data;
  }
}
const instante = (hora: string) => new Date(`${proximaTerca()}T${hora}:00-03:00`).toISOString();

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

async function livres() {
  const resposta = await chamar(ana, "GET", `/profissionais/${lia.identidadeId}/agenda/servicos/${ids.limpeza}/disponibilidade?data=${proximaTerca()}`);
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  return disponibilidadeServicoSchema.parse(resposta.corpo);
}

const servicosDaLia = async () => respostaPerfilProfissionalSchema.parse((await chamar(lia, "GET", "/profissional/perfil")).corpo).perfil?.atividades.flatMap((atividade) => atividade.servicosOferecidos) ?? [];

before(async () => {
  await ctx.iniciar();
  lia = await ctx.criarPessoa(0, "dh_lia", "Lia");
  ana = await ctx.criarPessoa(1, "dh_ana", "Ana");
  beto = await ctx.criarPessoa(2, "dh_beto", "Beto");
  await exigir("POST", "/profissional/perfil");
  await exigir("PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigir("PUT", "/profissional/perfil/base/ponto", { latitude: -19.9191, longitude: -43.9386 });
  const perfil = await exigir("POST", "/profissional/perfil/atividades", { servicoId: PINTOR });
  ids.atividade = perfil.atividades.find((atividade) => atividade.atividadeId === PINTOR)?.id ?? "";
  await exigir("PUT", `/profissional/perfil/atividades/${ids.atividade}/horarios`, { periodos: [{ diaSemana: 2, inicio: "07:00", fim: "19:00" }] });
  await exigir("PATCH", `/profissional/perfil/atividades/${ids.atividade}/configuracao`, { permiteAgendamento: true });
  await exigir("PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 0, intervaloMinutos: 0 });
  await exigir("POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  ids.perfil = (await exigir("POST", "/profissional/perfil/ativar")).id;
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, [ids.perfil].filter(Boolean));
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [lia, ana, beto].filter(Boolean).map((pessoa) => pessoa.identidadeId)));
  await ctx.encerrar();
});

describe("serviço de 6 horas", () => {
  it("a atividade de teste é mesmo o Pintor do catálogo", async () => {
    const perfil = respostaPerfilProfissionalSchema.parse((await chamar(lia, "GET", "/profissional/perfil")).corpo).perfil;
    assert.equal(perfil?.atividades.find((atividade) => atividade.id === ids.atividade)?.nome, "Pintor");
  });

  it("criado com '6 horas' (360 min): guardado e devolvido em minutos", async () => {
    const perfil = await exigir("POST", `/profissional/perfil/atividades/${ids.atividade}/servicos`, { nome: "Limpeza externa predial", precoCentavos: 90_000, duracaoMinutos: minutosDaDuracao(6, "horas") });
    const servico = perfil.atividades.flatMap((atividade) => atividade.servicosOferecidos).find((item) => item.nome === "Limpeza externa predial");
    assert.ok(servico);
    ids.limpeza = servico.id;
    assert.equal(servico.duracaoMinutos, 360);
    const [linha] = await ctx.banco.select({ duracaoMinutos: servicosOferecidos.duracaoMinutos }).from(servicosOferecidos).where(eq(servicosOferecidos.id, servico.id));
    assert.equal(linha?.duracaoMinutos, 360);
  });

  it("disponibilidade: o atendimento inteiro cabe no período (07:00–19:00 → inícios até 13:00)", async () => {
    const disponibilidade = await livres();
    assert.equal(disponibilidade.duracaoMinutos, 360);
    assert.equal(disponibilidade.horarios[0]?.hora, "07:00");
    assert.equal(disponibilidade.horarios.at(-1)?.hora, "13:00");
  });

  it("o cliente agenda 08:00–14:00 e o conflito vale para as 6 h inteiras", async () => {
    const resposta = await chamar(ana, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.limpeza, inicio: instante("08:00") });
    assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
    const agendamento = agendamentoSchema.parse(resposta.corpo);
    assert.deepEqual([agendamento.inicio, agendamento.fim, agendamento.servico.duracaoMinutos], [instante("08:00"), instante("14:00"), 360]);

    // Nenhum início que tocaria 08:00–14:00; sobra só depois (14:00 e 14:00 + 6 h = 20:00 > 19:00 → nada).
    assert.deepEqual((await livres()).horarios.map((horario) => horario.hora), []);
    const outro = await chamar(beto, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.limpeza, inicio: instante("10:00") });
    assert.equal(outro.status, 409, JSON.stringify(outro.corpo));
  });

  it("reagendar mantém a duração contratada: 08:00 → 13:00 vira 13:00–19:00", async () => {
    const lista = (await chamar(ana, "GET", "/agendamentos?situacao=proximos")).corpo as { itens: Array<{ id: string }> };
    const id = lista.itens[0]?.id ?? "";
    const resposta = await chamar(ana, "POST", `/agendamentos/${id}/reagendar`, { inicio: instante("13:00") });
    assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
    const { agendamento: detalhe } = detalheAgendamentoSchema.parse(resposta.corpo);
    assert.deepEqual([detalhe.inicio, detalhe.fim], [instante("13:00"), instante("19:00")]);
    // Depois de 13:00 nada mais cabe; antes, 07:00 (07:00–13:00 encosta no atendimento).
    assert.deepEqual((await livres()).horarios.map((horario) => horario.hora), ["07:00"]);
  });

  it("o profissional agenda manualmente com as mesmas 6 h", async () => {
    const resposta = await chamar(lia, "POST", "/profissional/agendamentos", { idCliente: randomUUID(), clienteIdentidadeId: beto.identidadeId, servicoId: ids.limpeza, inicio: instante("07:00") });
    assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
    const agendamento = agendamentoSchema.parse(resposta.corpo);
    assert.deepEqual([agendamento.fim, agendamento.servico.duracaoMinutos], [instante("13:00"), 360]);
    assert.deepEqual((await livres()).horarios, []);
  });

  it("editar para 2 horas não altera o que já foi agendado (snapshot) e vale para os próximos", async () => {
    await exigir("PATCH", `/profissional/perfil/atividades/${ids.atividade}/servicos/${ids.limpeza}`, { duracaoMinutos: minutosDaDuracao(2, "horas") });
    assert.equal((await servicosDaLia()).find((servico) => servico.id === ids.limpeza)?.duracaoMinutos, 120);
    const daAna = (await chamar(ana, "GET", "/agendamentos?situacao=proximos")).corpo as { itens: Array<{ servico: { duracaoMinutos: number } }> };
    assert.equal(daAna.itens[0]?.servico.duracaoMinutos, 360, "o agendamento guarda a duração da época");
    assert.equal((await livres()).duracaoMinutos, 120);
  });

  it("limites: 12 h (720) aceita; 13 h (780) e 4 min recusados; nada muda no serviço", async () => {
    const rota = `/profissional/perfil/atividades/${ids.atividade}/servicos/${ids.limpeza}`;
    assert.equal((await chamar(lia, "PATCH", rota, { duracaoMinutos: minutosDaDuracao(12, "horas") })).status, 200);
    for (const duracaoMinutos of [minutosDaDuracao(13, "horas"), 4, 90.5]) assert.equal((await chamar(lia, "PATCH", rota, { duracaoMinutos })).status, 400, String(duracaoMinutos));
    assert.equal((await servicosDaLia()).find((servico) => servico.id === ids.limpeza)?.duracaoMinutos, 720);
  });
});
