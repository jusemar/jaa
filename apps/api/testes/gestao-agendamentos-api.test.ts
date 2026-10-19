import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { agendamentos, historicoAgendamento, perfisProfissionais } from "@jaa/banco/schema";
import {
  agendamentoSchema,
  dataLocalDoInstante,
  detalheAgendamentoSchema,
  disponibilidadeServicoSchema,
  listaAgendamentosSchema,
  respostaPerfilProfissionalSchema,
  somarDias,
  type DetalheAgendamento,
  type PerfilProfissionalDoDono,
} from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { apagarAgendamentosDosPerfis, gravarAgendamentoDireto } from "./apoio/agendamentos.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * GESTÃO DO AGENDAMENTO pela API: listas e detalhe de cada lado, cancelamento, reagendamento atômico,
 * conclusão/não comparecimento, histórico e as travas do banco. Lia: Cabeleireiro (Corte 60, Barba 30),
 * terça 08–12 e 14–18; Rui: outro profissional. Ana e Beto são clientes; Caio é um terceiro.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 5 }, (_, i) => `+553198711800${i}`), prefixoIp: "198.18.118." });
let lia: Pessoa;
let rui: Pessoa;
let ana: Pessoa;
let beto: Pessoa;
let caio: Pessoa;
const ids = { atividade: "", corte: "", barba: "", corteRui: "", perfilLia: "", perfilRui: "" };

const hoje = () => dataLocalDoInstante(new Date(), "America/Sao_Paulo");
function proximaTerca(): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return data;
  }
}
const instante = (hora: string, data = proximaTerca()) => new Date(`${data}T${hora}:00-03:00`).toISOString();

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown) {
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

async function agendar(cliente: Pessoa, servicoId: string, hora: string, profissional: Pessoa = lia, observacao?: string) {
  const resposta = await chamar(cliente, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: profissional.identidadeId, servicoId, inicio: instante(hora), ...(observacao ? { observacao } : {}) });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
  return agendamentoSchema.parse(resposta.corpo);
}

// Ação de um lado. `lado` decide a família de rotas: cliente (/agendamentos) ou profissional (/profissional/agendamentos).
const rota = (lado: "cliente" | "profissional", id: string, acao = "") => `${lado === "cliente" ? "" : "/profissional"}/agendamentos/${id}${acao ? `/${acao}` : ""}`;

async function agir(pessoa: Pessoa, lado: "cliente" | "profissional", id: string, acao: string, corpo?: unknown) {
  return chamar(pessoa, acao === "" ? "GET" : "POST", rota(lado, id, acao), corpo);
}

async function detalheApos(pessoa: Pessoa, lado: "cliente" | "profissional", id: string, acao: string, corpo?: unknown): Promise<DetalheAgendamento> {
  const resposta = await agir(pessoa, lado, id, acao, corpo);
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  return detalheAgendamentoSchema.parse(resposta.corpo);
}

async function livres(servicoId: string, profissional: Pessoa = lia) {
  const resposta = await chamar(caio, "GET", `/profissionais/${profissional.identidadeId}/agenda/servicos/${servicoId}/disponibilidade?data=${proximaTerca()}`);
  return disponibilidadeServicoSchema.parse(resposta.corpo).horarios.map((horario) => horario.hora);
}

// Agendamento direto no banco a `minutos` de agora, com a política de alteração do cliente dada.
async function agendamentoDaqui(cliente: Pessoa, minutos: number, antecedenciaAlteracaoClienteMinutos: number): Promise<string> {
  const inicio = new Date(Date.now() + minutos * 60_000);
  inicio.setUTCSeconds(0, 0);
  return gravarAgendamentoDireto(
    ctx.banco,
    { perfilId: ids.perfilLia, servicoOferecidoId: ids.barba, clienteIdentidadeId: cliente.identidadeId, inicio, fim: new Date(inicio.getTime() + 30 * 60_000), servicoNome: "Barba", atividadeNome: "Cabeleireiro", precoCentavos: 2000, duracaoMinutos: 30, fusoHorario: "America/Sao_Paulo", antecedenciaAlteracaoClienteMinutos, idCliente: randomUUID() },
    lia.identidadeId,
  );
}

// Agendamento que JÁ começou (só dá para criar direto no banco: a API nunca aceita horário passado).
async function agendamentoPassado(cliente: Pessoa, horasAtras: number): Promise<string> {
  const inicio = new Date(Date.now() - horasAtras * 3_600_000);
  inicio.setUTCSeconds(0, 0);
  return gravarAgendamentoDireto(
    ctx.banco,
    {
      perfilId: ids.perfilLia,
      servicoOferecidoId: ids.corte,
      clienteIdentidadeId: cliente.identidadeId,
      inicio,
      fim: new Date(inicio.getTime() + 3_600_000),
      servicoNome: "Corte",
      atividadeNome: "Cabeleireiro",
      precoCentavos: 4000,
      duracaoMinutos: 60,
      fusoHorario: "America/Sao_Paulo",
      idCliente: randomUUID(),
    },
    lia.identidadeId,
  );
}

async function profissional(pessoa: Pessoa, servicos: Array<{ nome: string; duracaoMinutos: number }>) {
  await exigir(pessoa, "POST", "/profissional/perfil");
  await exigir(pessoa, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await exigir(pessoa, "PUT", "/profissional/perfil/base/ponto", { latitude: -3.1019, longitude: -60.025 });
  let perfil = await exigir(pessoa, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO });
  const atividade = perfil.atividades[0]?.id ?? "";
  await exigir(pessoa, "PUT", `/profissional/perfil/atividades/${atividade}/horarios`, {
    periodos: [
      { diaSemana: 2, inicio: "08:00", fim: "12:00" },
      { diaSemana: 2, inicio: "14:00", fim: "18:00" },
    ],
  });
  for (const servico of servicos) perfil = await exigir(pessoa, "POST", `/profissional/perfil/atividades/${atividade}/servicos`, { ...servico, precoCentavos: servico.duracaoMinutos === 60 ? 4000 : 2000 });
  await exigir(pessoa, "PATCH", `/profissional/perfil/atividades/${atividade}/configuracao`, { permiteAgendamento: true });
  await exigir(pessoa, "PATCH", "/profissional/perfil/agenda", { antecedenciaMinimaMinutos: 0, intervaloMinutos: 0 });
  await exigir(pessoa, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  perfil = await exigir(pessoa, "POST", "/profissional/perfil/ativar");
  return { perfil, atividade };
}

const servicoPorNome = (perfil: PerfilProfissionalDoDono, nome: string) => perfil.atividades.flatMap((atividade) => atividade.servicosOferecidos).find((servico) => servico.nome === nome)?.id ?? "";

before(async () => {
  await ctx.iniciar();
  [lia, rui, ana, beto, caio] = await Promise.all([
    ctx.criarPessoa(0, "ga_lia", "Lia"),
    ctx.criarPessoa(1, "ga_rui", "Rui"),
    ctx.criarPessoa(2, "ga_ana", "Ana"),
    ctx.criarPessoa(3, "ga_beto", "Beto"),
    ctx.criarPessoa(4, "ga_caio", "Caio"),
  ]);
  const daLia = await profissional(lia, [
    { nome: "Corte", duracaoMinutos: 60 },
    { nome: "Barba", duracaoMinutos: 30 },
  ]);
  ids.atividade = daLia.atividade;
  ids.corte = servicoPorNome(daLia.perfil, "Corte");
  ids.barba = servicoPorNome(daLia.perfil, "Barba");
  ids.perfilLia = daLia.perfil.id;
  const doRui = await profissional(rui, [{ nome: "Corte", duracaoMinutos: 60 }]);
  ids.corteRui = servicoPorNome(doRui.perfil, "Corte");
  ids.perfilRui = doRui.perfil.id;
});

after(async () => {
  await apagarAgendamentosDosPerfis(ctx.banco, [ids.perfilLia, ids.perfilRui].filter((id): id is string => Boolean(id)));
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [lia, rui, ana, beto, caio].filter(Boolean).map((p) => p.identidadeId)));
  await ctx.encerrar();
});

describe("ver: cada um só os seus", () => {
  let corte = "";

  it("cliente vê os próximos dele; profissional vê os recebidos; histórico começa na confirmação", async () => {
    corte = (await agendar(ana, ids.corte, "10:00", lia, "Quero corte baixo.")).id;
    await agendar(ana, ids.barba, "15:00");
    const minhas = listaAgendamentosSchema.parse((await chamar(ana, "GET", "/agendamentos")).corpo);
    assert.deepEqual(minhas.itens.map((item) => [item.hora, item.papel, item.acoes]), [
      ["10:00", "cliente", ["cancelar", "reagendar"]],
      ["15:00", "cliente", ["cancelar", "reagendar"]],
    ]);
    const recebidos = listaAgendamentosSchema.parse((await chamar(lia, "GET", "/profissional/agendamentos")).corpo);
    assert.deepEqual(recebidos.itens.map((item) => [item.hora, item.papel, item.cliente.nomeExibicao]), [
      ["10:00", "profissional", "Ana"],
      ["15:00", "profissional", "Ana"],
    ]);
    const detalhe = await detalheApos(ana, "cliente", corte, "");
    assert.deepEqual(detalhe.historico.map((evento) => [evento.evento, evento.por]), [["confirmado", "cliente"]]);
    assert.equal(detalhe.agendamento.observacao, "Quero corte baixo.");
  });

  it("terceiros não veem: outro cliente, outro profissional, o cliente pela rota de profissional e vice-versa → 404", async () => {
    assert.deepEqual(listaAgendamentosSchema.parse((await chamar(beto, "GET", "/agendamentos")).corpo).itens, []);
    assert.deepEqual(listaAgendamentosSchema.parse((await chamar(rui, "GET", "/profissional/agendamentos")).corpo).itens, []);
    for (const [pessoa, lado] of [
      [beto, "cliente"],
      [rui, "profissional"],
      [ana, "profissional"],
      [lia, "cliente"],
    ] as const) {
      const resposta = await agir(pessoa, lado, corte, "");
      assert.deepEqual([resposta.status, resposta.corpo.codigo], [404, "AGENDAMENTO_NAO_ENCONTRADO"], `${pessoa.nomeExibicao} como ${lado}`);
    }
  });

  it("a rota do profissional é da identidade PESSOAL: agindo como empresa → 403", async () => {
    const empresa = await chamar(rui, "POST", "/empresas", { nome: "Empresa GA", nomeUsuario: "ga_empresa", slug: "ga-empresa" });
    assert.equal(empresa.status, 201);
    assert.equal((await chamar(como(rui, empresa.corpo.identidadeId as string), "GET", "/profissional/agendamentos")).status, 403);
    // Marcar horário também é da pessoa ("Seus agendamentos" não existe para a empresa): nada é gravado.
    const comoEmpresa = await chamar(como(rui, empresa.corpo.identidadeId as string), "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.corte, inicio: new Date(`${proximaTerca()}T16:00:00-03:00`).toISOString() });
    assert.equal(comoEmpresa.status, 403);
    assert.equal(comoEmpresa.corpo.codigo, "IDENTIDADE_NAO_AUTORIZADA");
  });
});

describe("cancelamento", () => {
  it("cliente cancela: status, quem e quando; horário volta na hora; repetir não duplica evento", async () => {
    const barba = (await listaAgendamentosSchema.parse((await chamar(ana, "GET", "/agendamentos")).corpo)).itens.find((item) => item.hora === "15:00");
    assert.ok(barba);
    assert.equal((await livres(ids.barba)).includes("15:00"), false);
    const detalhe = await detalheApos(ana, "cliente", barba.id, "cancelar");
    assert.equal(detalhe.agendamento.status, "cancelado");
    assert.equal(detalhe.agendamento.cancelamento?.por, "cliente");
    assert.deepEqual(detalhe.agendamento.acoes, []);
    assert.deepEqual(detalhe.historico.map((evento) => [evento.evento, evento.por]), [
      ["confirmado", "cliente"],
      ["cancelado", "cliente"],
    ]);
    assert.ok((await livres(ids.barba)).includes("15:00"));
    const repetido = await detalheApos(ana, "cliente", barba.id, "cancelar");
    assert.equal(repetido.historico.length, 2);
    // Cancelado sai dos próximos e vai para os anteriores.
    assert.equal(listaAgendamentosSchema.parse((await chamar(ana, "GET", "/agendamentos")).corpo).itens.some((item) => item.id === barba.id), false);
    assert.ok(listaAgendamentosSchema.parse((await chamar(ana, "GET", "/agendamentos?situacao=anteriores")).corpo).itens.some((item) => item.id === barba.id));
  });

  it("profissional cancela", async () => {
    const barba = await agendar(beto, ids.barba, "16:00");
    const detalhe = await detalheApos(lia, "profissional", barba.id, "cancelar");
    assert.deepEqual([detalhe.agendamento.status, detalhe.agendamento.cancelamento?.por, detalhe.historico.at(-1)?.por], ["cancelado", "profissional", "profissional"]);
  });

  it("terceiro não cancela (404) e nada muda", async () => {
    const barba = await agendar(beto, ids.barba, "16:30");
    assert.equal((await agir(caio, "cliente", barba.id, "cancelar")).status, 404);
    assert.equal((await agir(rui, "profissional", barba.id, "cancelar")).status, 404);
    assert.equal((await detalheApos(beto, "cliente", barba.id, "")).agendamento.status, "confirmado");
  });
});

describe("reagendamento", () => {
  let corte = "";

  it("muda o horário do MESMO agendamento; o antigo fica livre, o novo ocupado; snapshot e observação ficam", async () => {
    corte = listaAgendamentosSchema.parse((await chamar(ana, "GET", "/agendamentos")).corpo).itens.find((item) => item.hora === "10:00")?.id ?? "";
    const detalhe = await detalheApos(ana, "cliente", corte, "reagendar", { inicio: instante("14:00") });
    assert.deepEqual([detalhe.agendamento.id, detalhe.agendamento.hora, detalhe.agendamento.fim], [corte, "14:00", instante("15:00")]);
    assert.deepEqual(detalhe.agendamento.servico, { nome: "Corte", precoCentavos: 4000, duracaoMinutos: 60 });
    assert.equal(detalhe.agendamento.observacao, "Quero corte baixo.");
    const evento = detalhe.historico.at(-1);
    assert.deepEqual(evento && { ...evento, em: "x" }, { evento: "reagendado", em: "x", por: "cliente", anterior: { data: proximaTerca(), hora: "10:00" }, novo: { data: proximaTerca(), hora: "14:00" } });
    const corteLivres = await livres(ids.corte);
    assert.ok(corteLivres.includes("10:00"));
    assert.equal(corteLivres.includes("14:00"), false);
  });

  it("para o horário que já tem: nada muda; sobrepondo a si mesmo (14:00 → 14:30) é permitido", async () => {
    const igual = await detalheApos(ana, "cliente", corte, "reagendar", { inicio: instante("14:00") });
    assert.equal(igual.historico.filter((evento) => evento.evento === "reagendado").length, 1);
    const meiaHora = await detalheApos(ana, "cliente", corte, "reagendar", { inicio: instante("14:30") });
    assert.equal(meiaHora.agendamento.hora, "14:30");
  });

  it("novo horário indisponível: 409 e o agendamento continua EXATAMENTE como estava (horário antigo ainda dele)", async () => {
    await agendar(beto, ids.barba, "11:00");
    const antes = await detalheApos(ana, "cliente", corte, "");
    for (const hora of ["11:00", "11:30", "12:30", "08:07"]) {
      const resposta = await agir(ana, "cliente", corte, "reagendar", { inicio: instante(hora) });
      assert.deepEqual([resposta.status, resposta.corpo.codigo], [409, "HORARIO_INDISPONIVEL"], hora);
    }
    const depois = await detalheApos(ana, "cliente", corte, "");
    assert.deepEqual(depois, antes);
    // O horário antigo continua ocupado por ela: ninguém mais consegue 14:30.
    const tentativa = await chamar(caio, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.corte, inicio: instante("14:30") });
    assert.deepEqual([tentativa.status, tentativa.corpo.codigo], [409, "HORARIO_INDISPONIVEL"]);
  });

  it("profissional reagenda; horários para reagendar ignoram o próprio agendamento e usam a duração contratada", async () => {
    const horarios = await chamar(lia, "GET", `${rota("profissional", corte, "horarios")}?data=${proximaTerca()}`);
    const lista = disponibilidadeServicoSchema.parse(horarios.corpo);
    assert.equal(lista.duracaoMinutos, 60);
    assert.ok(lista.horarios.some((horario) => horario.hora === "14:30"), "o próprio horário aparece como opção");
    const detalhe = await detalheApos(lia, "profissional", corte, "reagendar", { inicio: instante("08:00") });
    assert.deepEqual([detalhe.agendamento.hora, detalhe.historico.at(-1)?.por], ["08:00", "profissional"]);
  });

  it("concorrência: dois agendamentos indo para o MESMO horário ao mesmo tempo → um só consegue; o outro fica onde estava", async () => {
    const outro = await agendar(caio, ids.corte, "10:00");
    const [um, dois] = await Promise.all([
      agir(ana, "cliente", corte, "reagendar", { inicio: instante("09:00") }),
      agir(caio, "cliente", outro.id, "reagendar", { inicio: instante("09:00") }),
    ]);
    assert.deepEqual([um.status, dois.status].sort(), [200, 409]);
    const perdedor = um.status === 409 ? { pessoa: ana, id: corte, hora: "08:00" } : { pessoa: caio, id: outro.id, hora: "10:00" };
    assert.equal((await detalheApos(perdedor.pessoa, "cliente", perdedor.id, "")).agendamento.hora, perdedor.hora);
  });

  it("concorrência: reagendamento × nova confirmação no mesmo horário → um só", async () => {
    const [reagendou, confirmou] = await Promise.all([
      agir(ana, "cliente", corte, "reagendar", { inicio: instante("17:00") }),
      chamar(beto, "POST", "/agendamentos", { idCliente: randomUUID(), profissionalIdentidadeId: lia.identidadeId, servicoId: ids.corte, inicio: instante("17:00") }),
    ]);
    assert.deepEqual([reagendou.status === 200, confirmou.status === 201].filter(Boolean).length, 1, JSON.stringify([reagendou.status, confirmou.status]));
  });

  it("cancelado não reagenda", async () => {
    const barba = await agendar(beto, ids.barba, "11:30");
    await detalheApos(beto, "cliente", barba.id, "cancelar");
    const resposta = await agir(beto, "cliente", barba.id, "reagendar", { inicio: instante("09:00") });
    assert.deepEqual([resposta.status, resposta.corpo.codigo], [409, "TRANSICAO_DE_AGENDAMENTO_INVALIDA"]);
  });
});

describe("conclusão e não comparecimento", () => {
  it("profissional conclui e marca não compareceu depois do horário; estados finais não aceitam mais nada", async () => {
    const concluido = await agendamentoPassado(ana, 3);
    const faltou = await agendamentoPassado(beto, 30);
    // Já começou: o profissional só conclui ou marca falta; o cliente não altera mais nada.
    assert.deepEqual((await detalheApos(lia, "profissional", concluido, "")).agendamento.acoes, ["concluir", "nao_compareceu"]);
    assert.deepEqual((await detalheApos(ana, "cliente", concluido, "")).agendamento.acoes, []);

    const um = await detalheApos(lia, "profissional", concluido, "concluir");
    assert.deepEqual([um.agendamento.status, um.agendamento.acoes, um.historico.at(-1)?.evento, um.historico.at(-1)?.por], ["concluido", [], "concluido", "profissional"]);
    const dois = await detalheApos(lia, "profissional", faltou, "nao-compareceu");
    assert.equal(dois.agendamento.status, "nao_compareceu");

    for (const [pessoa, lado, id, acao] of [
      [lia, "profissional", concluido, "cancelar"],
      [ana, "cliente", concluido, "cancelar"],
      [ana, "cliente", concluido, "reagendar"],
      [lia, "profissional", faltou, "concluir"],
      [lia, "profissional", concluido, "nao-compareceu"],
    ] as const) {
      const resposta = await agir(pessoa, lado, id, acao, acao === "reagendar" ? { inicio: instante("09:30") } : undefined);
      assert.deepEqual([resposta.status, resposta.corpo.codigo], [409, "TRANSICAO_DE_AGENDAMENTO_INVALIDA"], `${acao} em final`);
    }
  });

  it("prazo do cliente (snapshot de 2 h): dentro dele cancela; depois dele, a API recusa e nada muda — o profissional ainda altera", async () => {
    const dentro = await agendamentoDaqui(ana, 5 * 60, 120);
    const fora = await agendamentoDaqui(beto, 70, 120);
    const detalheDentro = await detalheApos(ana, "cliente", dentro, "");
    assert.deepEqual(detalheDentro.agendamento.acoes, ["cancelar", "reagendar"]);
    assert.equal(detalheDentro.agendamento.alteracaoClienteAte?.ateOInicio, false);
    assert.equal(Date.parse(detalheDentro.agendamento.alteracaoClienteAte?.instante ?? ""), Date.parse(detalheDentro.agendamento.inicio) - 120 * 60_000);

    const detalheFora = await detalheApos(beto, "cliente", fora, "");
    assert.deepEqual(detalheFora.agendamento.acoes, []);
    assert.equal(detalheFora.agendamento.alteracaoClienteAte, null, "depois do prazo, nenhuma promessa de alteração");
    for (const [acao, corpo] of [["cancelar", undefined], ["reagendar", { inicio: instante("09:00") }]] as const) {
      const resposta = await agir(beto, "cliente", fora, acao, corpo);
      assert.deepEqual([resposta.status, resposta.corpo.codigo], [409, "PRAZO_ALTERACAO_AGENDAMENTO_ENCERRADO"], acao);
    }
    const horarios = await chamar(beto, "GET", `${rota("cliente", fora, "horarios")}?data=${proximaTerca()}`);
    assert.deepEqual([horarios.status, horarios.corpo.codigo], [409, "PRAZO_ALTERACAO_AGENDAMENTO_ENCERRADO"]);
    const intacto = await detalheApos(beto, "cliente", fora, "");
    assert.deepEqual([intacto.agendamento.status, intacto.agendamento.inicio, intacto.historico.length], ["confirmado", detalheFora.agendamento.inicio, 1]);

    // O profissional não segue o prazo do cliente: antes do início, ainda cancela.
    assert.deepEqual((await detalheApos(lia, "profissional", fora, "")).agendamento.acoes, ["cancelar", "reagendar"]);
    assert.equal((await detalheApos(lia, "profissional", fora, "cancelar")).agendamento.status, "cancelado");
    assert.equal((await detalheApos(ana, "cliente", dentro, "cancelar")).agendamento.status, "cancelado");
  });

  it("depois do início, o profissional não cancela nem reagenda (só conclui ou marca falta)", async () => {
    const comecou = await agendamentoPassado(ana, 1);
    for (const [acao, corpo] of [["cancelar", undefined], ["reagendar", { inicio: instante("09:00") }]] as const) {
      const resposta = await agir(lia, "profissional", comecou, acao, corpo);
      assert.deepEqual([resposta.status, resposta.corpo.codigo], [409, "PRAZO_ALTERACAO_AGENDAMENTO_ENCERRADO"], acao);
    }
    const detalhe = await detalheApos(lia, "profissional", comecou, "nao-compareceu");
    assert.deepEqual([detalhe.agendamento.status, detalhe.historico.map((evento) => evento.evento)], ["nao_compareceu", ["confirmado", "nao_compareceu"]]);
  });

  it("snapshot da política: mudar a configuração não mexe em quem já marcou; o novo usa a nova", async () => {
    await exigir(lia, "PATCH", "/profissional/perfil/agenda", { antecedenciaAlteracaoClienteMinutos: 120 });
    const antigo = await agendar(ana, ids.barba, "15:00");
    await exigir(lia, "PATCH", "/profissional/perfil/agenda", { antecedenciaAlteracaoClienteMinutos: 1440 });
    const novo = await agendar(beto, ids.barba, "15:30");
    const minutosAntes = async (id: string, pessoa: Pessoa) => {
      const { agendamento } = await detalheApos(pessoa, "cliente", id, "");
      return (Date.parse(agendamento.inicio) - Date.parse(agendamento.alteracaoClienteAte?.instante ?? "")) / 60_000;
    };
    assert.equal(await minutosAntes(antigo.id, ana), 120);
    assert.equal(await minutosAntes(novo.id, beto), 1440);
    const [linha] = await ctx.banco.select({ minutos: agendamentos.antecedenciaAlteracaoClienteMinutos }).from(agendamentos).where(eq(agendamentos.id, antigo.id));
    assert.equal(linha?.minutos, 120);
    // Nem direto no banco a política de um agendamento muda.
    await assert.rejects(ctx.banco.update(agendamentos).set({ antecedenciaAlteracaoClienteMinutos: 0 }).where(eq(agendamentos.id, antigo.id)));
    assert.equal((await chamar(lia, "PATCH", "/profissional/perfil/agenda", { antecedenciaAlteracaoClienteMinutos: 10_081 })).status, 400);
    await exigir(lia, "PATCH", "/profissional/perfil/agenda", { antecedenciaAlteracaoClienteMinutos: 0 });
  });

  it("antes do horário não dá para concluir; cliente não tem rota para concluir/não compareceu", async () => {
    const futuro = await agendar(ana, ids.barba, "11:30");
    const cedo = await agir(lia, "profissional", futuro.id, "concluir");
    assert.deepEqual([cedo.status, cedo.corpo.codigo], [409, "AGENDAMENTO_AINDA_NAO_COMECOU"]);
    assert.equal((await chamar(ana, "POST", `/agendamentos/${futuro.id}/concluir`)).status, 404);
    assert.equal((await chamar(ana, "POST", `/agendamentos/${futuro.id}/nao-compareceu`)).status, 404);
    assert.equal((await detalheApos(ana, "cliente", futuro.id, "")).agendamento.status, "confirmado");
  });
});

describe("travas no banco", () => {
  it("estado final não volta, snapshot não muda e o histórico não é reescrito — nem direto no banco", async () => {
    const [final] = await ctx.banco.select().from(agendamentos).where(eq(agendamentos.status, "concluido")).limit(1);
    assert.ok(final);
    await assert.rejects(ctx.banco.update(agendamentos).set({ status: "confirmado" }).where(eq(agendamentos.id, final.id)));
    const [ativo] = await ctx.banco.select().from(agendamentos).where(eq(agendamentos.status, "confirmado")).limit(1);
    assert.ok(ativo);
    await assert.rejects(ctx.banco.update(agendamentos).set({ precoCentavos: 1 }).where(eq(agendamentos.id, ativo.id)));
    await assert.rejects(ctx.banco.update(agendamentos).set({ status: "cancelado" }).where(eq(agendamentos.id, ativo.id)), "cancelar sem quem/quando é recusado");
    await assert.rejects(ctx.banco.update(historicoAgendamento).set({ autorPapel: "profissional" }).where(eq(historicoAgendamento.agendamentoId, ativo.id)));
  });

  it("snapshots intactos depois de editar o serviço e reagendar", async () => {
    await exigir(lia, "PATCH", `/profissional/perfil/atividades/${ids.atividade}/servicos/${ids.corte}`, { nome: "Corte premium", precoCentavos: 9900 });
    try {
      const minhas = listaAgendamentosSchema.parse((await chamar(ana, "GET", "/agendamentos")).corpo);
      const corte = minhas.itens.find((item) => item.servico.duracaoMinutos === 60);
      assert.deepEqual(corte?.servico, { nome: "Corte", precoCentavos: 4000, duracaoMinutos: 60 });
    } finally {
      await exigir(lia, "PATCH", `/profissional/perfil/atividades/${ids.atividade}/servicos/${ids.corte}`, { nome: "Corte", precoCentavos: 4000 });
    }
  });
});
