import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { identidades, perfisProfissionais, users } from "@jaa/banco/schema";
import { agendaPublicaSchema, dataLocalDoInstante, disponibilidadeServicoSchema, respostaPerfilProfissionalSchema, somarDias, type PerfilProfissionalDoDono } from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * DISPONIBILIDADE pela API: o que é agendável de um profissional e os horários livres de um serviço
 * numa data LOCAL dele. Só leitura — nenhuma reserva existe. A data consultada é a próxima terça a pelo
 * menos 2 dias de hoje (sem antecedência, para não depender da hora em que o teste roda).
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const MOTOTAXI = "0199b000-0000-7000-8000-000000000012";
const ctx = criarAmbienteIntegracao({ telefones: ["+5531987116001", "+5531987116002"], prefixoIp: "198.18.116." });
let lia: Pessoa;
let cliente: Pessoa;
let cabeleireiroId = "";
let mototaxiId = "";
let corteId = "";
let barbaId = "";
let corridaId = "";

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return data;
  }
}

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as Record<string, unknown> };
}

async function exigir(pessoa: Pessoa, metodo: "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown): Promise<PerfilProfissionalDoDono> {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.ok(resposta.status < 300, `${caminho}: ${JSON.stringify(resposta.corpo)}`);
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.corpo).perfil;
  assert.ok(perfil);
  return perfil;
}

const disponibilidade = (servicoId: string, data: string) => chamar(cliente, "GET", `/profissionais/${lia.identidadeId}/agenda/servicos/${servicoId}/disponibilidade?data=${data}`);

async function horas(servicoId: string, data = proximaTerca()) {
  const resposta = await disponibilidade(servicoId, data);
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  return disponibilidadeServicoSchema.parse(resposta.corpo).horarios.map((horario) => horario.hora);
}

before(async () => {
  await ctx.iniciar();
  lia = await ctx.criarPessoa(0, "dp_lia", "Lia");
  cliente = await ctx.criarPessoa(1, "dp_cliente", "Cliente");
  await exigir(lia, "POST", "/profissional/perfil");
  await exigir(lia, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigir(lia, "PUT", "/profissional/perfil/base/ponto", { latitude: -19.9191, longitude: -43.9386 });
  let perfil = await exigir(lia, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  cabeleireiroId = perfil.atividades.find((atividade) => atividade.atividadeId === CABELEIREIRO)?.id ?? "";
  perfil = await exigir(lia, "POST", "/profissional/perfil/atividades", { servicoId: MOTOTAXI });
  mototaxiId = perfil.atividades.find((atividade) => atividade.atividadeId === MOTOTAXI)?.id ?? "";
  // Terça: 08:00–12:00 e 14:00–18:00 (almoço no meio).
  await exigir(lia, "PUT", `/profissional/perfil/atividades/${cabeleireiroId}/horarios`, {
    periodos: [
      { diaSemana: 2, inicio: "08:00", fim: "12:00" },
      { diaSemana: 2, inicio: "14:00", fim: "18:00" },
    ],
  });
  perfil = await exigir(lia, "POST", `/profissional/perfil/atividades/${cabeleireiroId}/servicos`, { nome: "Corte", precoCentavos: 4000, duracaoMinutos: 60 });
  perfil = await exigir(lia, "POST", `/profissional/perfil/atividades/${cabeleireiroId}/servicos`, { nome: "Barba", precoCentavos: 2000, duracaoMinutos: 30 });
  perfil = await exigir(lia, "POST", `/profissional/perfil/atividades/${mototaxiId}/servicos`, { nome: "Corrida", precoCentavos: 1000, duracaoMinutos: 30 });
  const servicos = perfil.atividades.flatMap((atividade) => atividade.servicosOferecidos);
  corteId = servicos.find((servico) => servico.nome === "Corte")?.id ?? "";
  barbaId = servicos.find((servico) => servico.nome === "Barba")?.id ?? "";
  corridaId = servicos.find((servico) => servico.nome === "Corrida")?.id ?? "";
  await exigir(lia, "PATCH", `/profissional/perfil/atividades/${cabeleireiroId}/configuracao`, { permiteAgendamento: true });
  await exigir(lia, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 0, janelaMaximaDias: 30, intervaloMinutos: 15 });
  await exigir(lia, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  await exigir(lia, "POST", "/profissional/perfil/ativar");
});

after(async () => {
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [lia, cliente].filter(Boolean).map((p) => p.identidadeId)));
  await ctx.encerrar();
});

describe("agenda pública do profissional", () => {
  it("lista só os serviços agendáveis, com o mínimo público, e o intervalo de datas", async () => {
    const resposta = await chamar(cliente, "GET", `/profissionais/${lia.identidadeId}/agenda`);
    assert.equal(resposta.status, 200);
    const agenda = agendaPublicaSchema.parse(resposta.corpo);
    assert.deepEqual(
      agenda.servicos.map(({ id: _id, ...servico }) => servico),
      [
        { nome: "Corte", descricao: null, precoCentavos: 4000, duracaoMinutos: 60, atividade: { nome: "Cabeleireiro" } },
        { nome: "Barba", descricao: null, precoCentavos: 2000, duracaoMinutos: 30, atividade: { nome: "Cabeleireiro" } },
      ],
    );
    assert.deepEqual([agenda.fusoHorario, agenda.primeiraData, agenda.ultimaData], ["America/Sao_Paulo", hoje(), somarDias(hoje(), 30)]);
    // Nada de grade, bloqueio, regra, base ou ids internos.
    const texto = JSON.stringify(resposta.corpo);
    for (const privado of ["periodos", "bloqueio", "intervalo", "antecedencia", "perfilId", "servicoPerfilId", "Rua de Teste"]) assert.equal(texto.includes(privado), false, privado);
  });

  it("identidade sem perfil ativo não tem agenda (404)", async () => {
    const resposta = await chamar(lia, "GET", `/profissionais/${cliente.identidadeId}/agenda`);
    assert.deepEqual([resposta.status, resposta.corpo.codigo], [404, "AGENDA_NAO_ENCONTRADA"]);
  });
});

describe("horários livres", () => {
  it("60 min: os dois períodos da terça, sem o almoço, e o último início termina no fim do período", async () => {
    const resposta = await disponibilidade(corteId, proximaTerca());
    const corpo = disponibilidadeServicoSchema.parse(resposta.corpo);
    assert.deepEqual([corpo.data, corpo.fusoHorario, corpo.duracaoMinutos], [proximaTerca(), "America/Sao_Paulo", 60]);
    const lista = corpo.horarios.map((horario) => horario.hora);
    assert.deepEqual([lista[0], lista.at(-1), lista.length], ["08:00", "17:00", 26]);
    assert.equal(lista.some((hora) => hora > "11:00" && hora < "14:00"), false);
    // O instante acompanha o fuso do perfil (São Paulo, UTC−3).
    assert.equal(corpo.horarios[0]?.inicio, `${proximaTerca()}T11:00:00.000Z`);
  });

  it("30 min cabe mais tarde (até 11:30 e 17:30)", async () => {
    const lista = await horas(barbaId);
    assert.deepEqual([lista[0], lista.length, lista.includes("11:30"), lista.at(-1)], ["08:00", 30, true, "17:30"]);
  });

  it("dia sem período (quarta) é fechado", async () => {
    assert.deepEqual(await horas(corteId, somarDias(proximaTerca(), 1)), []);
  });

  it("bloqueio de horário e dia inteiro", async () => {
    const terca = proximaTerca();
    await exigir(lia, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: terca, horaInicio: "10:00", horaFim: "11:00" });
    const comTrecho = await horas(corteId);
    assert.deepEqual(comTrecho.filter((hora) => hora < "12:00"), ["08:00", "08:15", "08:30", "08:45", "09:00", "11:00"]);
    const perfil = await exigir(lia, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: terca });
    assert.deepEqual(await horas(corteId), []);
    // Remove os dois para os próximos testes.
    for (const bloqueio of perfil.agenda.bloqueios) await ctx.api(lia, "DELETE", `/profissional/perfil/agenda/bloqueios/${bloqueio.id}`);
    assert.equal((await horas(corteId)).length, 26);
  });

  it("fora da janela (e no passado) não há horário; data inválida é recusada", async () => {
    assert.deepEqual(await horas(corteId, somarDias(hoje(), 31)), []);
    assert.deepEqual(await horas(corteId, somarDias(hoje(), -6)), []);
    for (const data of ["2027-02-30", "amanha", ""]) assert.equal((await disponibilidade(corteId, data)).status, 400, data);
  });

  it("atividade sem 'Permitir agendamento', serviço desativado ou profissional pausado: 404", async () => {
    assert.equal((await disponibilidade(corridaId, proximaTerca())).status, 404);
    await exigir(lia, "PATCH", `/profissional/perfil/atividades/${cabeleireiroId}/servicos/${barbaId}`, { ativo: false });
    assert.deepEqual([(await disponibilidade(barbaId, proximaTerca())).status, (await disponibilidade(barbaId, proximaTerca())).corpo.codigo], [404, "SERVICO_OFERECIDO_NAO_ENCONTRADO"]);
    await exigir(lia, "PATCH", `/profissional/perfil/atividades/${cabeleireiroId}/servicos/${barbaId}`, { ativo: true });
    await exigir(lia, "PATCH", `/profissional/perfil/atividades/${cabeleireiroId}/configuracao`, { permiteAgendamento: false });
    assert.equal((await disponibilidade(corteId, proximaTerca())).status, 404);
    assert.deepEqual(agendaPublicaSchema.parse((await chamar(cliente, "GET", `/profissionais/${lia.identidadeId}/agenda`)).corpo).servicos, []);
    await exigir(lia, "PATCH", `/profissional/perfil/atividades/${cabeleireiroId}/configuracao`, { permiteAgendamento: true });
    await exigir(lia, "POST", "/profissional/perfil/desativar");
    assert.equal((await disponibilidade(corteId, proximaTerca())).status, 404);
    assert.equal((await chamar(cliente, "GET", `/profissionais/${lia.identidadeId}/agenda`)).status, 404);
    await exigir(lia, "POST", "/profissional/perfil/ativar");
  });

  it("serviço de outro profissional pelo id de outra pessoa: 404", async () => {
    const resposta = await chamar(cliente, "GET", `/profissionais/${cliente.identidadeId}/agenda/servicos/${corteId}/disponibilidade?data=${proximaTerca()}`);
    assert.equal(resposta.status, 404);
  });

  it("fuso do perfil: em Manaus a mesma grade cai uma hora depois em UTC", async () => {
    await exigir(lia, "PATCH", "/profissional/perfil/preferencias", { fusoHorario: "America/Manaus" });
    const corpo = disponibilidadeServicoSchema.parse((await disponibilidade(corteId, proximaTerca())).corpo);
    assert.deepEqual([corpo.fusoHorario, corpo.horarios[0]?.hora, corpo.horarios[0]?.inicio], ["America/Manaus", "08:00", `${proximaTerca()}T12:00:00.000Z`]);
    await exigir(lia, "PATCH", "/profissional/perfil/preferencias", { fusoHorario: "America/Sao_Paulo" });
  });
});

describe("acesso PÚBLICO (visitante sem conta)", () => {
  // Sem cookie nenhum: o visitante antes mesmo de abrir uma conversa.
  const anonimo: Pessoa = { cookie: "", identidadeId: "", nomeExibicao: "", ip: "198.18.116.50" };
  let visitante: Pessoa;
  let usuarioVisitante = "";
  const publico = (pessoa: Pessoa, caminho: string) => chamar(pessoa, "GET", caminho);
  const caminhoDisponibilidade = (identidadeId: string, servicoId: string, data = proximaTerca()) => `/profissionais/${identidadeId}/agenda/servicos/${servicoId}/disponibilidade?data=${data}`;

  before(async () => {
    const criado = await ctx.api({ ...anonimo, ip: "198.18.116.51" }, "POST", "/visitantes", {});
    assert.equal(criado.statusCode, 201, criado.body);
    const cookie = criado.cookies.find((item) => item.name === "better-auth.session_token");
    assert.ok(cookie);
    const identidadeId = (criado.json() as { identidadeId: string }).identidadeId;
    visitante = { cookie: `${cookie.name}=${cookie.value}`, identidadeId, nomeExibicao: "Visitante", ip: "198.18.116.51" };
    const [dona] = await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, identidadeId));
    usuarioVisitante = dona?.usuarioId ?? "";
  });

  after(async () => {
    if (!usuarioVisitante) return;
    await ctx.banco.delete(identidades).where(eq(identidades.usuarioId, usuarioVisitante));
    await ctx.banco.delete(users).where(eq(users.id, usuarioVisitante));
  });

  it("sem sessão e com sessão de visitante: agenda pública e disponibilidade respondem 200", async () => {
    for (const pessoa of [anonimo, visitante]) {
      const agenda = await publico(pessoa, `/profissionais/${lia.identidadeId}/agenda`);
      assert.equal(agenda.status, 200, JSON.stringify(agenda.corpo));
      assert.deepEqual(agendaPublicaSchema.parse(agenda.corpo).servicos.map((servico) => servico.nome), ["Corte", "Barba"]);
      const horarios = await publico(pessoa, caminhoDisponibilidade(lia.identidadeId, corteId));
      assert.equal(horarios.status, 200, JSON.stringify(horarios.corpo));
      assert.equal(disponibilidadeServicoSchema.parse(horarios.corpo).horarios.length, 26);
    }
  });

  it("o bloqueio pesa no cálculo, mas nada privado sai: só os campos públicos, exatamente", async () => {
    const perfil = await exigir(lia, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: proximaTerca(), horaInicio: "10:00", horaFim: "11:00", motivo: "Consulta médica secreta" });
    try {
      const horarios = await publico(anonimo, caminhoDisponibilidade(lia.identidadeId, corteId));
      const corpo = disponibilidadeServicoSchema.parse(horarios.corpo);
      assert.equal(corpo.horarios.some((horario) => horario.hora === "09:30" || horario.hora === "10:00"), false);
      assert.deepEqual(Object.keys(horarios.corpo).sort(), ["data", "duracaoMinutos", "fusoHorario", "horarios"]);
      assert.deepEqual(Object.keys(corpo.horarios[0] ?? {}).sort(), ["hora", "inicio"]);

      const agenda = await publico(anonimo, `/profissionais/${lia.identidadeId}/agenda`);
      assert.deepEqual(Object.keys(agenda.corpo).sort(), ["fusoHorario", "identidadeId", "primeiraData", "servicos", "ultimaData"]);
      assert.deepEqual(Object.keys(agendaPublicaSchema.parse(agenda.corpo).servicos[0] ?? {}).sort(), ["atividade", "descricao", "duracaoMinutos", "id", "nome", "precoCentavos"]);

      const texto = JSON.stringify([horarios.corpo, agenda.corpo]);
      for (const privado of [
        "Consulta médica secreta", "bloqueio", "motivo", "periodos", "diaSemana", "intervalo", "antecedencia", "janela",
        "perfilId", "servicoPerfilId", cabeleireiroId, mototaxiId, "Rua de Teste", "30130", "latitude", "-19.9191",
      ]) {
        assert.equal(texto.includes(privado), false, privado);
      }
    } finally {
      for (const bloqueio of perfil.agenda.bloqueios) await ctx.api(lia, "DELETE", `/profissional/perfil/agenda/bloqueios/${bloqueio.id}`);
    }
  });

  it("sem sessão, o que não é agendável continua 404: serviço inativo, atividade sem agendamento, serviço de outro profissional, perfil pausado", async () => {
    await exigir(lia, "PATCH", `/profissional/perfil/atividades/${cabeleireiroId}/servicos/${barbaId}`, { ativo: false });
    assert.equal((await publico(anonimo, caminhoDisponibilidade(lia.identidadeId, barbaId))).status, 404);
    assert.deepEqual(agendaPublicaSchema.parse((await publico(anonimo, `/profissionais/${lia.identidadeId}/agenda`)).corpo).servicos.map((servico) => servico.nome), ["Corte"]);
    await exigir(lia, "PATCH", `/profissional/perfil/atividades/${cabeleireiroId}/servicos/${barbaId}`, { ativo: true });

    // Mototáxi não permite agendamento: o serviço dele não aparece e não tem horários.
    assert.equal((await publico(anonimo, caminhoDisponibilidade(lia.identidadeId, corridaId))).status, 404);
    // O serviço da Lia pedido em nome de outra identidade.
    assert.equal((await publico(anonimo, caminhoDisponibilidade(cliente.identidadeId, corteId))).status, 404);
    // Ids malformados também são 404 (nada a revelar).
    assert.equal((await publico(anonimo, caminhoDisponibilidade("nao-e-uuid", corteId))).status, 404);
    assert.equal((await publico(anonimo, "/profissionais/nao-e-uuid/agenda")).status, 404);

    await exigir(lia, "POST", "/profissional/perfil/desativar");
    try {
      const agenda = await publico(anonimo, `/profissionais/${lia.identidadeId}/agenda`);
      assert.deepEqual([agenda.status, agenda.corpo.codigo], [404, "AGENDA_NAO_ENCONTRADA"]);
      assert.equal((await publico(anonimo, caminhoDisponibilidade(lia.identidadeId, corteId))).status, 404);
    } finally {
      await exigir(lia, "POST", "/profissional/perfil/ativar");
    }
  });

  it("o resto da busca de profissionais continua exigindo conta", async () => {
    const resposta = await publico(visitante, "/profissionais/intencoes?termo=cabeleireiro");
    assert.deepEqual([resposta.status, resposta.corpo.codigo], [403, "CONTA_NECESSARIA"]);
  });
});
