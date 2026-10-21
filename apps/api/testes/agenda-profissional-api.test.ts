import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { bloqueiosAgenda, configuracoesAgenda, perfisProfissionais } from "@jaa/banco/schema";
import { dataLocalDoInstante, respostaPerfilProfissionalSchema, somarDias, type PerfilProfissionalDoDono } from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { agendaDoPerfil } from "./apoio/agendamentos.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * AGENDA PROFISSIONAL pela API: configuração (antecedência, janela, intervalo) e bloqueios por data.
 * Ainda não há reserva. "Hoje" é a data LOCAL do perfil (America/Sao_Paulo por padrão).
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const ctx = criarAmbienteIntegracao({ telefones: ["+5531987114001", "+5531987114002"], prefixoIp: "198.18.114." });
let gil: Pessoa;
let hel: Pessoa;
let perfilGil = "";
const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PATCH" | "DELETE", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as Record<string, unknown> };
}

async function perfilApos(pessoa: Pessoa, metodo: "POST" | "PATCH" | "DELETE", caminho: string, corpo?: unknown, status = 200): Promise<PerfilProfissionalDoDono> {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.equal(resposta.status, status, JSON.stringify(resposta.corpo));
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.corpo).perfil;
  assert.ok(perfil);
  return perfil;
}

const lerPerfil = async (pessoa: Pessoa) => {
  const perfil = respostaPerfilProfissionalSchema.parse((await chamar(pessoa, "GET", "/profissional/perfil")).corpo).perfil;
  assert.ok(perfil);
  return perfil;
};

before(async () => {
  await ctx.iniciar();
  gil = await ctx.criarPessoa(0, "ag_gil", "Gil");
  hel = await ctx.criarPessoa(1, "ag_hel", "Hel");
  perfilGil = (await perfilApos(gil, "POST", "/profissional/perfil")).id;
  await perfilApos(gil, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO }, 201);
  await perfilApos(hel, "POST", "/profissional/perfil");
});

after(async () => {
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [gil, hel].filter(Boolean).map((p) => p.identidadeId)));
  await ctx.encerrar();
});

describe("configuração da agenda", () => {
  it("sem configuração, valem os padrões (1 h de antecedência, 30 dias, sem intervalo, lembretes de 24 h e 1 h) no fuso do perfil", async () => {
    const { agenda } = await lerPerfil(gil);
    assert.deepEqual(agenda, { fusoHorario: "America/Sao_Paulo", antecedenciaMinimaMinutos: 60, janelaMaximaDias: 30, intervaloMinutos: 0, lembretesMinutos: [1440, 60], antecedenciaAlteracaoClienteMinutos: 0, passoHorariosMinutos: 15, bloqueios: [] });
    assert.equal((await ctx.banco.select().from(configuracoesAgenda).where(eq(configuracoesAgenda.perfilId, perfilGil))).length, 0);
  });

  it("salva só o que veio; o resto continua", async () => {
    const um = await perfilApos(gil, "PATCH", "/profissional/perfil/agenda", { intervaloMinutos: 15 });
    assert.deepEqual([um.agenda.antecedenciaMinimaMinutos, um.agenda.janelaMaximaDias, um.agenda.intervaloMinutos], [60, 30, 15]);
    const dois = await perfilApos(gil, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 120, janelaMaximaDias: 60 });
    assert.deepEqual([dois.agenda.antecedenciaMinimaMinutos, dois.agenda.janelaMaximaDias, dois.agenda.intervaloMinutos], [120, 60, 15]);
  });

  it("fora dos limites é recusado e nada muda", async () => {
    for (const corpo of [{}, { antecedenciaMinimaMinutos: 10_081 }, { antecedenciaMinimaMinutos: -1 }, { janelaMaximaDias: 0 }, { janelaMaximaDias: 181 }, { intervaloMinutos: 121 }, { intervaloMinutos: 7.5 }]) {
      const resposta = await chamar(gil, "PATCH", "/profissional/perfil/agenda", corpo);
      assert.deepEqual([resposta.status, resposta.corpo.codigo], [400, "DADOS_INVALIDOS"], JSON.stringify(corpo));
    }
    const { agenda } = await lerPerfil(gil);
    assert.deepEqual([agenda.antecedenciaMinimaMinutos, agenda.janelaMaximaDias, agenda.intervaloMinutos], [120, 60, 15]);
  });

  it("o fuso é o do perfil (o mesmo da grade semanal) e acompanha a preferência", async () => {
    const perfil = await perfilApos(gil, "PATCH", "/profissional/perfil/preferencias", { fusoHorario: "America/Manaus" });
    assert.equal(perfil.agenda.fusoHorario, "America/Manaus");
    await perfilApos(gil, "PATCH", "/profissional/perfil/preferencias", { fusoHorario: "America/Sao_Paulo" });
  });
});

describe("bloqueios por data", () => {
  it("dia inteiro, trecho de um dia e vários dias; lista em ordem de data, dia inteiro antes de trecho", async () => {
    const d1 = somarDias(hoje(), 1);
    const d2 = somarDias(hoje(), 2);
    await perfilApos(gil, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: somarDias(hoje(), 10), dataFim: somarDias(hoje(), 20), motivo: "  Férias  " }, 201);
    await perfilApos(gil, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: d1, horaInicio: "14:00", horaFim: "15:30", motivo: "Consulta médica" }, 201);
    await perfilApos(gil, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: d1 }, 201);
    const perfil = await perfilApos(gil, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: d2, horaInicio: "18:00", horaFim: "24:00" }, 201);
    assert.deepEqual(
      perfil.agenda.bloqueios.map(({ id: _id, ...bloqueio }) => bloqueio),
      [
        { dataInicio: d1, dataFim: d1, horaInicio: null, horaFim: null, motivo: null },
        { dataInicio: d1, dataFim: d1, horaInicio: "14:00", horaFim: "15:30", motivo: "Consulta médica" },
        { dataInicio: d2, dataFim: d2, horaInicio: "18:00", horaFim: "24:00", motivo: null },
        { dataInicio: somarDias(hoje(), 10), dataFim: somarDias(hoje(), 20), horaInicio: null, horaFim: null, motivo: "Férias" },
      ],
    );
  });

  it("não mexe na grade semanal nem liga agendamento", async () => {
    const perfil = await lerPerfil(gil);
    const atividade = perfil.atividades[0];
    assert.equal(atividade?.periodos.length, 5);
    assert.equal(atividade?.permiteAgendamento, false);
  });

  it("recusa passado, data inexistente, horas incompletas/invertidas, trecho em mais de um dia e longo demais", async () => {
    const amanha = somarDias(hoje(), 1);
    for (const corpo of [
      { dataInicio: somarDias(hoje(), -1) },
      { dataInicio: "2027-02-30" },
      { dataInicio: amanha, horaInicio: "10:00" },
      { dataInicio: amanha, horaInicio: "15:00", horaFim: "14:00" },
      { dataInicio: amanha, dataFim: somarDias(hoje(), 2), horaInicio: "10:00", horaFim: "11:00" },
      { dataInicio: amanha, dataFim: somarDias(amanha, 367) },
      { dataInicio: somarDias(hoje(), 400) },
      { dataInicio: somarDias(hoje(), 3), dataFim: amanha },
      { dataInicio: amanha, motivo: "x".repeat(81) },
    ]) {
      const resposta = await chamar(gil, "POST", "/profissional/perfil/agenda/bloqueios", corpo);
      assert.deepEqual([resposta.status, resposta.corpo.codigo], [400, "DADOS_INVALIDOS"], JSON.stringify(corpo));
    }
  });

  it("bloqueio que já terminou não aparece mais; hoje ainda aparece", async () => {
    await ctx.banco.insert(bloqueiosAgenda).values({ perfilId: perfilGil, agendaId: agendaDoPerfil(perfilGil), dataInicio: somarDias(hoje(), -5), dataFim: somarDias(hoje(), -1) });
    await perfilApos(gil, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: hoje() }, 201);
    const { bloqueios } = (await lerPerfil(gil)).agenda;
    assert.equal(bloqueios.some((bloqueio) => bloqueio.dataFim < hoje()), false);
    assert.equal(bloqueios[0]?.dataInicio, hoje());
  });

  it("remover tira só o escolhido; bloqueio de outra pessoa não existe para quem pergunta", async () => {
    const antes = (await lerPerfil(gil)).agenda.bloqueios;
    const alvo = antes.find((bloqueio) => bloqueio.motivo === "Consulta médica");
    assert.ok(alvo);
    const alheio = await chamar(hel, "DELETE", `/profissional/perfil/agenda/bloqueios/${alvo.id}`);
    assert.deepEqual([alheio.status, alheio.corpo.codigo], [404, "BLOQUEIO_AGENDA_NAO_ENCONTRADO"]);
    const depois = await perfilApos(gil, "DELETE", `/profissional/perfil/agenda/bloqueios/${alvo.id}`);
    assert.deepEqual(depois.agenda.bloqueios.map((bloqueio) => bloqueio.id), antes.filter((bloqueio) => bloqueio.id !== alvo.id).map((bloqueio) => bloqueio.id));
    assert.equal((await chamar(gil, "DELETE", `/profissional/perfil/agenda/bloqueios/${alvo.id}`)).status, 404);
  });

  it("no máximo 100 bloqueios de hoje em diante", async () => {
    const atuais = (await lerPerfil(hel)).agenda.bloqueios.length;
    const perfilHel = (await lerPerfil(hel)).id;
    await ctx.banco.insert(bloqueiosAgenda).values(Array.from({ length: 100 - atuais }, (_, indice) => ({ perfilId: perfilHel, agendaId: agendaDoPerfil(perfilHel), dataInicio: somarDias(hoje(), indice + 1), dataFim: somarDias(hoje(), indice + 1) })));
    const resposta = await chamar(hel, "POST", "/profissional/perfil/agenda/bloqueios", { dataInicio: somarDias(hoje(), 200) });
    assert.deepEqual([resposta.status, resposta.corpo.codigo], [409, "LIMITE_DE_BLOQUEIOS_ATINGIDO"]);
  });

  it("agindo como EMPRESA não há agenda profissional (403)", async () => {
    const empresa = await chamar(hel, "POST", "/empresas", { nome: "Empresa AG", nomeUsuario: "ag_empresa", slug: "ag-empresa" });
    assert.equal(empresa.status, 201);
    const resposta = await chamar(como(hel, empresa.corpo.identidadeId as string), "PATCH", "/profissional/perfil/agenda", { intervaloMinutos: 10 });
    assert.equal(resposta.status, 403);
  });
});
