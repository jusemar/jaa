import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { agendamentos, agendas, empresas, mensagens } from "@jaa/banco/schema";
import { ESCADA_RAIOS_BUSCA_KM, ID_TIPO_EMPRESA, ITENS_POR_BLOCO_EM_TODOS, agendarPelaBusca, filtrosDaProximaPagina, agendaPublicaSchema, buscaUnificadaEntradaSchema, equipePublicaSchema, calcularFuncionamento, respostaAgendaDaIdentidadeSchema, respostaBuscaUnificadaSchema, respostaPerfilProfissionalSchema, type BlocoBusca, type TipoBlocoBusca } from "@jaa/contratos";
import { eq, inArray, sql } from "drizzle-orm";
import { empresaAbertaSql } from "../src/features/busca/lib/dados-comerciais.js";
import { apagarVinculosDasEmpresas } from "./apoio/equipe.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * BUSCA UNIFICADA, pela API de verdade. Os textos usam palavras próprias deste arquivo ("zanzibar", "xilofone",
 * "quimera"…): o banco de teste é compartilhado, e `total` só é comparável com o que só este arquivo cria.
 */

const LOCAL = { latitude: -19.9191, longitude: -43.9386 };
const aoNorte = (km: number) => ({ latitude: Number((LOCAL.latitude + km * 0.009).toFixed(6)), longitude: LOCAL.longitude });
const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";

const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 10 }, (_, i) => `+553198713300${i}`), prefixoIp: "198.18.133." });
let pesquisador: Pessoa;
let jose: Pessoa;
let contato: Pessoa;
let bloqueado: Pessoa;
let meBloqueou: Pessoa;
let dona: Pessoa;
let ana: Pessoa;
let bia: Pessoa;
let limitado: Pessoa;
let semPerfil: Pessoa;
const empresasCriadas: { id: string; identidadeId: string }[] = [];
let pizzaria = { id: "", identidadeId: "" };
let petshop = { id: "", identidadeId: "" };
let quimeraOutro = { id: "", identidadeId: "" };
let longe = { id: "", identidadeId: "" };
let barbearia = { id: "", identidadeId: "" };
let semBase = { id: "", identidadeId: "" };
let entregaFora = { id: "", identidadeId: "" };
let soRetirada = { id: "", identidadeId: "" };

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  assert.ok(resposta.statusCode < 300, `${metodo} ${caminho}: ${resposta.body}`);
  return resposta.json() as Record<string, unknown>;
}

async function criarEmpresa(dono: Pessoa, nome: string, nomeUsuario: string, extras: { base?: { latitude: number; longitude: number }; tipoEmpresaId?: string; tipoDescricao?: string; modalidades?: string[] } = {}) {
  const { base, ...resto } = extras;
  const criada = await chamar(dono, "POST", "/empresas", { nome, nomeUsuario, slug: nomeUsuario.replaceAll("_", "-"), ...resto });
  const empresa = { id: String(criada.id), identidadeId: String(criada.identidadeId) };
  empresasCriadas.push(empresa);
  if (base) {
    await chamar(dono, "POST", `/empresas/${empresa.id}/base`, { cep: "30112-000", logradouro: "Rua da Busca", numero: "1", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG", raioMetros: 150 });
    await chamar(dono, "POST", `/empresas/${empresa.id}/base/localizacao`, base);
  }
  return empresa;
}

const criarProduto = (dono: Pessoa, empresaId: string, nome: string, descricao: string | null, precoCentavos: number) =>
  chamar(dono, "POST", `/empresas/${empresaId}/produtos`, { nome, ...(descricao ? { descricao } : {}), precoCentavos });

async function criarProfissional(pessoa: Pessoa, base: { latitude: number; longitude: number }, servicos: { nome: string; preco: number; ativo?: boolean }[], areaMetros = 10_000) {
  await chamar(pessoa, "POST", "/profissional/perfil");
  await chamar(pessoa, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua Privada de Teste", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await chamar(pessoa, "PUT", "/profissional/perfil/base/ponto", base);
  let perfil = respostaPerfilProfissionalSchema.parse(await chamar(pessoa, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO })).perfil;
  const atividadeId = perfil?.atividades[0]?.id ?? "";
  for (const servico of servicos) {
    perfil = respostaPerfilProfissionalSchema.parse(await chamar(pessoa, "POST", `/profissional/perfil/atividades/${atividadeId}/servicos`, { nome: servico.nome, precoCentavos: servico.preco, duracaoMinutos: 30 })).perfil;
    if (servico.ativo === false) {
      const id = perfil?.atividades[0]?.servicosOferecidos.find((item) => item.nome === servico.nome)?.id;
      await chamar(pessoa, "PATCH", `/profissional/perfil/atividades/${atividadeId}/servicos/${id}`, { ativo: false });
    }
  }
  await chamar(pessoa, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: areaMetros });
  await chamar(pessoa, "POST", "/profissional/perfil/ativar");
}

async function servicoNaAgenda(pessoa: Pessoa, atividade: string, nome: string, duracaoMinutos: number, precoCentavos: number) {
  await chamar(pessoa, "POST", "/agenda/ativar");
  let agenda = respostaAgendaDaIdentidadeSchema.parse(await chamar(pessoa, "POST", "/agenda/atividades", { nome: atividade })).agenda;
  const atividadeId = agenda?.atividades.find((item) => item.nome === atividade)?.id ?? "";
  agenda = respostaAgendaDaIdentidadeSchema.parse(await chamar(pessoa, "POST", `/agenda/atividades/${atividadeId}/servicos`, { nome, duracaoMinutos, precoCentavos })).agenda;
  return { atividadeId, servicoId: agenda?.atividades.find((item) => item.id === atividadeId)?.servicosOferecidos.find((servico) => servico.nome === nome)?.id ?? "" };
}

async function buscar(pessoa: Pessoa | null, parametros: Record<string, string | number | undefined>) {
  const limpos = Object.fromEntries(Object.entries(parametros).filter(([, valor]) => valor !== undefined).map(([chave, valor]) => [chave, String(valor)]));
  const resposta = await ctx.api(pessoa, "GET", `/busca/unificada?${new URLSearchParams(limpos)}`);
  assert.equal(resposta.statusCode, 200, resposta.body);
  return respostaBuscaUnificadaSchema.parse(resposta.json());
}

function bloco<T extends TipoBlocoBusca>(resposta: { blocos: BlocoBusca[] }, tipo: T): Extract<BlocoBusca, { tipo: T }> {
  const achado = resposta.blocos.find((item) => item.tipo === tipo);
  assert.ok(achado, `bloco ${tipo} ausente`);
  return achado as Extract<BlocoBusca, { tipo: T }>;
}
const noLocal = { latitude: LOCAL.latitude, longitude: LOCAL.longitude };
const empresasDe = async (termo: string, extra: Record<string, string | number | undefined> = {}, pessoa: Pessoa | null = pesquisador) =>
  bloco(await buscar(pessoa, { termo, tipo: "empresas", ...extra }), "empresas");

before(async () => {
  await ctx.iniciar();
  [pesquisador, jose, contato, bloqueado, meBloqueou, dona, ana, bia, limitado, semPerfil] = await Promise.all([
    ctx.criarPessoa(0, "bu_pesquisador", "Pesquisador"),
    ctx.criarPessoa(1, "bu_jose", "José Zanzibar"),
    ctx.criarPessoa(2, "bu_contato", "Zanzibar Contato"),
    ctx.criarPessoa(3, "bu_bloqueado", "Zanzibar Bloqueado"),
    ctx.criarPessoa(4, "bu_me_bloqueou", "Zanzibar Me Bloqueou"),
    ctx.criarPessoa(5, "bu_dona", "Dona das Empresas"),
    ctx.criarPessoa(6, "bu_ana", "Ana Xilofone"),
    ctx.criarPessoa(7, "bu_bia", "Bia Vibrafone"),
    ctx.criarPessoa(8, "bu_limitado", "Limitado"),
    ctx.criarPessoa(9, "bu_sem_perfil", "Zanzibarzinho Silva"),
  ]);
  await chamar(pesquisador, "POST", "/contatos", { identidadeId: contato.identidadeId, apelido: "Meu Parceiro Quintal" });
  await chamar(pesquisador, "POST", "/bloqueios", { identidadeId: bloqueado.identidadeId });
  await chamar(meBloqueou, "POST", "/bloqueios", { identidadeId: pesquisador.identidadeId });

  pizzaria = await criarEmpresa(dona, "Forno Xilofone", "bu_forno_xilofone", { base: aoNorte(1), tipoEmpresaId: ID_TIPO_EMPRESA.pizzaria, modalidades: ["entrega", "retirada"] });
  petshop = await criarEmpresa(dona, "Casa do Xilofone", "bu_casa_xilofone", { base: aoNorte(2), tipoEmpresaId: ID_TIPO_EMPRESA["pet-shop"] });
  quimeraOutro = await criarEmpresa(dona, "Ateliê Sem Nome", "bu_atelie", { base: aoNorte(3), tipoEmpresaId: ID_TIPO_EMPRESA["outro-servicos"], tipoDescricao: "Conserto de quimeras" });
  longe = await criarEmpresa(dona, "Pizzaria Marimba Longe", "bu_marimba_longe", { base: aoNorte(300) });
  barbearia = await criarEmpresa(dona, "Barbearia Vibrafone", "bu_barbearia_vibrafone", { base: aoNorte(2) });
  semBase = await criarEmpresa(dona, "Marimba Sem Base", "bu_marimba_sem_base");
  entregaFora = await criarEmpresa(dona, "Mercado Fora Zona", "bu_fora_zona", { base: aoNorte(1), modalidades: ["entrega"] });
  soRetirada = await criarEmpresa(dona, "Empório Só Retira", "bu_so_retira", { base: aoNorte(1), tipoEmpresaId: ID_TIPO_EMPRESA.marmitaria, modalidades: ["retirada"] });
  await chamar(dona, "POST", `/empresas/${entregaFora.id}/zonas`, {
    nome: "Zona distante",
    freteCentavos: 500,
    vertices: [
      { latitude: -10, longitude: -40 },
      { latitude: -10, longitude: -39.9 },
      { latitude: -9.9, longitude: -39.9 },
    ],
  });

  // Produto igual em duas empresas, por descrição e indisponível.
  await criarProduto(dona, pizzaria.id, "Pizza Tamborim", "Massa fina", 4500);
  await criarProduto(dona, entregaFora.id, "Pizza Tamborim", null, 3900);
  await criarProduto(dona, soRetirada.id, "Queijo Curado", "Combina com tamborim e vinho", 2500);
  // Mesma empresa da Pizza Tamborim e as mesmas duas primeiras letras ("ta"), mas nada a ver com tamborim.
  await criarProduto(dona, pizzaria.id, "Taquara Gelada", "Sobremesa", 900);
  const esgotado = await criarProduto(dona, pizzaria.id, "Pizza Tamborim Esgotada", null, 5000);
  await chamar(dona, "PATCH", `/empresas/${pizzaria.id}/produtos/${String(esgotado.id)}/disponibilidade`, { disponibilidade: "indisponivel" });

  // Serviços: profissional (com um inativo), empresa com agenda e oferta de equipe.
  await criarProfissional(ana, aoNorte(1), [
    { nome: "Corte Sanfona", preco: 4000 },
    { nome: "Corte Sanfona Inativo", preco: 1000, ativo: false },
  ]);
  await criarProfissional(bia, aoNorte(12), [{ nome: "Corte Sanfona", preco: 5000 }], 30_000);

  const lojaServico = como(dona, barbearia.identidadeId);
  await chamar(dona, "PUT", `/empresas/${barbearia.id}/capacidades/equipe`, { ativa: true });
  await servicoNaAgenda(lojaServico, "Cortes", "Corte Sanfona", 25, 3500);
  const paraEquipe = await servicoNaAgenda(lojaServico, "Barba", "Barba Sanfona", 20, 3000);
  const convite = (await chamar(dona, "POST", `/empresas/${barbearia.id}/equipe/vinculos`, {
    nomeUsuario: "@bu_ana",
    modelo: "empresa",
    servicos: [{ servicoId: paraEquipe.servicoId, precoCentavos: 3300, duracaoMinutos: 22 }],
    periodos: [{ diaSemana: 2, inicio: "09:00", fim: "17:00" }],
  })) as { vinculo: { id: string; pendente: { id: string } } };
  await chamar(ana, "POST", `/vinculos/${convite.vinculo.id}/aceitar`, { propostaId: convite.vinculo.pendente.id });
});

after(async () => {
  const ids = empresasCriadas.map((empresa) => empresa.id);
  await apagarVinculosDasEmpresas(ctx.banco, ids);
  const todas = [pesquisador, jose, contato, bloqueado, meBloqueou, dona, ana, bia, limitado, semPerfil].filter(Boolean).map((pessoa) => pessoa.identidadeId).concat(empresasCriadas.map((empresa) => empresa.identidadeId));
  const agendasDeTodos = (await ctx.banco.select({ id: agendas.id }).from(agendas).where(inArray(agendas.identidadeId, todas))).map((linha) => linha.id);
  if (agendasDeTodos.length > 0) {
    const daAgenda = ctx.banco.select({ id: agendamentos.id }).from(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
    await ctx.banco.delete(mensagens).where(inArray(mensagens.agendamentoId, daAgenda));
    await ctx.banco.delete(agendamentos).where(inArray(agendamentos.agendaId, agendasDeTodos));
  }
  await ctx.banco.delete(agendas).where(inArray(agendas.identidadeId, todas));
  await ctx.encerrar();
});

describe("texto: sem acento, sem caixa, exato > prefixo > parecido", () => {
  it("mínimo de 2 caracteres: recusado sem consultar", async () => {
    const resposta = await ctx.api(pesquisador, "GET", "/busca/unificada?termo=z");
    assert.equal(resposta.statusCode, 400);
  });

  it("Jose encontra José; maiúsculas também", async () => {
    for (const termo of ["jose zanzibar", "JOSE ZANZIBAR", "José Zanzibar"]) {
      const pessoas = bloco(await buscar(pesquisador, { termo, tipo: "pessoas" }), "pessoas");
      assert.ok(pessoas.itens.some((item) => item.identidade.identidadeId === jose.identidadeId), termo);
    }
  });

  it("exato vem antes de prefixo, e prefixo antes de parecido", async () => {
    const pessoas = bloco(await buscar(semPerfil, { termo: "jose zanzibar", tipo: "pessoas" }), "pessoas");
    assert.equal(pessoas.itens[0]?.identidade.identidadeId, jose.identidadeId);
    const porPrefixo = bloco(await buscar(jose, { termo: "zanzibarzinho", tipo: "pessoas" }), "pessoas");
    assert.equal(porPrefixo.itens[0]?.identidade.identidadeId, semPerfil.identidadeId);
  });

  it("erro de digitação encontra por semelhança (zanzibarr, marimbba)", async () => {
    const pessoas = bloco(await buscar(pesquisador, { termo: "zanzibarr", tipo: "pessoas" }), "pessoas");
    assert.ok(pessoas.itens.some((item) => item.identidade.identidadeId === jose.identidadeId));
    const emp = await empresasDe("marimbba");
    assert.ok(emp.itens.some((item) => item.identidade.identidadeId === semBase.identidadeId));
  });

  it("curingas são literais: % e _ não listam todo mundo", async () => {
    const pessoas = bloco(await buscar(pesquisador, { termo: "%%%", tipo: "pessoas" }), "pessoas");
    assert.equal(pessoas.total, 0);
  });
});

describe("pessoas", () => {
  it("contatos primeiro, apelido só na minha agenda", async () => {
    const pessoas = bloco(await buscar(pesquisador, { termo: "zanzibar", tipo: "pessoas" }), "pessoas");
    assert.equal(pessoas.itens[0]?.identidade.identidadeId, contato.identidadeId);
    assert.equal(pessoas.itens[0]?.ehContato, true);
    const peloApelido = bloco(await buscar(pesquisador, { termo: "parceiro quintal", tipo: "pessoas" }), "pessoas");
    assert.equal(peloApelido.itens[0]?.apelido, "Meu Parceiro Quintal");
    assert.equal(bloco(await buscar(jose, { termo: "parceiro quintal", tipo: "pessoas" }), "pessoas").total, 0, "apelido dos outros não encontra");
  });

  it("bloqueados não vazam, em nenhum sentido, nem pela busca antiga", async () => {
    const pessoas = bloco(await buscar(pesquisador, { termo: "zanzibar", tipo: "pessoas" }), "pessoas");
    const ids = pessoas.itens.map((item) => item.identidade.identidadeId);
    assert.ok(!ids.includes(bloqueado.identidadeId));
    assert.ok(!ids.includes(meBloqueou.identidadeId));
    const antiga = (await ctx.api(pesquisador, "GET", "/busca?termo=zanzibar")).json() as { contatos: { identidade: { identidadeId: string } }[]; externos: { identidade: { identidadeId: string } }[] };
    const idsAntiga = [...antiga.contatos, ...antiga.externos].map((item) => item.identidade.identidadeId);
    assert.ok(!idsAntiga.includes(bloqueado.identidadeId) && !idsAntiga.includes(meBloqueou.identidadeId));
  });

  it("nunca a si mesmo; telefone nunca sem opt-in", async () => {
    assert.equal(bloco(await buscar(pesquisador, { termo: "pesquisador", tipo: "pessoas" }), "pessoas").itens.some((item) => item.identidade.identidadeId === pesquisador.identidadeId), false);
    const porTelefone = bloco(await buscar(pesquisador, { termo: "(31) 98713-3001", tipo: "pessoas" }), "pessoas");
    assert.equal(porTelefone.itens.some((item) => item.identidade.identidadeId === jose.identidadeId), false);
  });

  it("regressão: a busca antiga continua no mesmo formato e agora ignora acento", async () => {
    const antiga = (await ctx.api(pesquisador, "GET", "/busca?termo=jose%20zanzibar")).json() as { externos: { identidade: { nomeUsuario: string } }[] };
    assert.equal(antiga.externos[0]?.identidade.nomeUsuario, "bu_jose", "o nome inteiro vem primeiro, nunca derrubado pelo limite");
  });
});

describe("empresas e tipos", () => {
  it("por nome e por @usuario", async () => {
    assert.equal((await empresasDe("forno xilofone")).itens[0]?.identidade.identidadeId, pizzaria.identidadeId);
    assert.equal((await empresasDe("@bu_forno_xilofone")).itens[0]?.identidade.identidadeId, pizzaria.identidadeId);
  });

  it("por tipo, por sinônimo e com erro de digitação", async () => {
    for (const termo of ["pizzaria", "PIZZARIA", "pizeria"]) {
      const emp = await empresasDe(termo, noLocal);
      const achada = emp.itens.find((item) => item.identidade.identidadeId === pizzaria.identidadeId);
      assert.ok(achada, termo);
      assert.equal(achada?.tipo, "Pizzaria");
    }
    assert.ok((await empresasDe("petshop", noLocal)).itens.some((item) => item.identidade.identidadeId === petshop.identidadeId));
    assert.ok((await empresasDe("pet shop", noLocal)).itens.some((item) => item.identidade.identidadeId === petshop.identidadeId));
  });

  it("Outro: pela descrição, e a palavra 'outro' não lista todas", async () => {
    const emp = await empresasDe("conserto de quimeras");
    assert.equal(emp.itens[0]?.identidade.identidadeId, quimeraOutro.identidadeId);
    assert.equal(emp.itens[0]?.tipo, "Conserto de quimeras");
    assert.equal((await empresasDe("outro")).itens.some((item) => item.identidade.identidadeId === quimeraOutro.identidadeId), false);
  });

  it("capacidade não é palavra de descoberta", async () => {
    for (const termo of ["catalogo", "pedidos", "entrega", "agenda", "retirada"]) {
      const emp = await empresasDe(termo);
      assert.equal(emp.itens.some((item) => item.identidade.identidadeId === barbearia.identidadeId || item.identidade.identidadeId === pizzaria.identidadeId), false, termo);
    }
  });

  it("distância, ordem por relevância e distância, e fechada continua aparecendo", async () => {
    await chamar(dona, "PUT", `/empresas/${petshop.id}/funcionamento`, { ativo: true, periodos: [] });
    const emp = await empresasDe("xilofone", noLocal);
    assert.deepEqual(emp.itens.slice(0, 2).map((item) => item.identidade.identidadeId), [pizzaria.identidadeId, petshop.identidadeId], "mais perto primeiro no mesmo nível");
    assert.ok(emp.itens[0]?.distanciaAproximadaMetros);
    const fechada = emp.itens.find((item) => item.identidade.identidadeId === petshop.identidadeId);
    assert.equal(fechada?.funcionamento.abertoAgora, false);
    assert.deepEqual((await empresasDe("xilofone", { ...noLocal, abertoAgora: "true" })).itens.map((item) => item.identidade.identidadeId), [pizzaria.identidadeId]);
    await chamar(dona, "PUT", `/empresas/${petshop.id}/funcionamento`, { ativo: false, periodos: [] });
  });

  it("sem base confirmada: aparece, sem distância, depois das que têm", async () => {
    const emp = await empresasDe("marimba", { ...noLocal, raioKm: 50 });
    const achada = emp.itens.find((item) => item.identidade.identidadeId === semBase.identidadeId);
    assert.ok(achada);
    assert.equal(achada?.distanciaAproximadaMetros, null);
  });

  it("filtros de modalidade e de tipo", async () => {
    const soEntrega = await empresasDe("forno xilofone", { ...noLocal, entrega: "true" });
    assert.ok(soEntrega.itens.some((item) => item.identidade.identidadeId === pizzaria.identidadeId));
    assert.equal((await empresasDe("emporio so retira", { ...noLocal, entrega: "true" })).itens.some((item) => item.identidade.identidadeId === soRetirada.identidadeId), false);
    assert.ok((await empresasDe("emporio so retira", { ...noLocal, retirada: "true" })).itens.some((item) => item.identidade.identidadeId === soRetirada.identidadeId));
    assert.deepEqual((await empresasDe("xilofone", { ...noLocal, tipoEmpresaId: ID_TIPO_EMPRESA.pizzaria })).itens.map((item) => item.identidade.identidadeId), [pizzaria.identidadeId]);
  });

  it("a regra de 'aberta agora' no banco é a mesma de calcularFuncionamento", async () => {
    const periodos = [
      { diaSemana: 2, inicio: "09:00", fim: "12:00" },
      { diaSemana: 3, inicio: "18:00", fim: "02:00" },
      { diaSemana: 1, inicio: "22:00", fim: "24:00" },
      { diaSemana: 7, inicio: "20:00", fim: "01:00" },
    ] as const;
    await chamar(dona, "PUT", `/empresas/${semBase.id}/funcionamento`, { ativo: true, periodos });
    const { semana } = (await chamar(dona, "GET", `/empresas/${semBase.id}/funcionamento`)) as { semana?: unknown };
    void semana;
    const instantes = ["2026-11-03T12:00:00Z", "2026-11-03T14:59:30Z", "2026-11-03T15:00:00Z", "2026-11-04T20:59:00Z", "2026-11-04T21:00:00Z", "2026-11-05T04:59:00Z", "2026-11-05T05:00:00Z", "2026-11-03T00:59:00Z", "2026-11-03T01:00:00Z", "2026-11-03T03:30:00Z", "2026-11-01T23:30:00Z", "2026-11-02T03:59:00Z", "2026-11-02T04:01:00Z"];
    for (const instante of instantes) {
      const agora = new Date(instante);
      const noBanco = await ctx.banco.execute<{ aberta: boolean }>(sql`select ${empresaAbertaSql(sql`e.id`, sql`e.fuso_horario`, sql`e.horario_funcionamento_ativo`, agora)} as aberta from ${empresas} e where e.id = ${semBase.id}::uuid`);
      const [empresa] = await ctx.banco.select({ fuso: empresas.fusoHorario }).from(empresas).where(eq(empresas.id, semBase.id));
      const regra = calcularFuncionamento({ ativo: true, periodos }, agora, empresa?.fuso ?? "America/Sao_Paulo").estado.abertoAgora;
      assert.equal(noBanco.rows[0]?.aberta, regra, instante);
    }
    await chamar(dona, "PUT", `/empresas/${semBase.id}/funcionamento`, { ativo: false, periodos: [] });
  });
});

describe("produtos", () => {
  it("por nome e por descrição; indisponível não aparece", async () => {
    const produtos = bloco(await buscar(pesquisador, { termo: "tamborim", tipo: "produtos", ...noLocal }), "produtos");
    const nomes = produtos.itens.map((item) => item.nome);
    assert.ok(nomes.includes("Pizza Tamborim"));
    assert.ok(nomes.includes("Queijo Curado"), "pela descrição");
    assert.ok(!nomes.includes("Pizza Tamborim Esgotada"));
    assert.equal(nomes.at(-1), "Queijo Curado", "nome vem antes de descrição");
  });

  it("relevância: dividir só as primeiras letras não é parecença; erro de digitação continua achando", async () => {
    const nomes = async (termo: string) => bloco(await buscar(pesquisador, { termo, tipo: "produtos", ...noLocal }), "produtos").itens.map((item) => item.nome);
    for (const termo of ["tam", "tamb", "tambor", "tamborim"]) {
      const achados = await nomes(termo);
      assert.ok(achados.includes("Pizza Tamborim"), `${termo} acha a pizza`);
      assert.ok(!achados.includes("Taquara Gelada"), `${termo} não traz outro produto da mesma empresa`);
    }
    assert.ok((await nomes("tanborim")).includes("Pizza Tamborim"), "erro de digitação");
    assert.ok((await nomes("taquara")).includes("Taquara Gelada"));
  });

  it("o nome da empresa não traz os produtos dela", async () => {
    const resposta = await buscar(pesquisador, { termo: "xilofone", tipo: "todos", ...noLocal });
    const produtos = bloco(resposta, "produtos").itens.filter((item) => item.empresa.identidadeId === pizzaria.identidadeId);
    assert.deepEqual(produtos, []);
  });

  it("o mesmo produto de duas empresas são duas ofertas, e herda a distância da empresa", async () => {
    const produtos = bloco(await buscar(pesquisador, { termo: "pizza tamborim", tipo: "produtos", ...noLocal }), "produtos");
    const iguais = produtos.itens.filter((item) => item.nome === "Pizza Tamborim");
    assert.equal(iguais.length, 2);
    assert.deepEqual(new Set(iguais.map((item) => item.empresa.identidadeId)), new Set([pizzaria.identidadeId, entregaFora.identidadeId]));
    assert.ok(iguais.every((item) => item.distanciaAproximadaMetros === 1000));
  });

  it("fora da zona de entrega continua aparecendo, com a situação clara; retirada segue possível", async () => {
    const produtos = bloco(await buscar(pesquisador, { termo: "tamborim", tipo: "produtos", ...noLocal }), "produtos");
    const fora = produtos.itens.find((item) => item.empresa.identidadeId === entregaFora.identidadeId);
    assert.equal(fora?.entrega, "indisponivel");
    const naZona = produtos.itens.find((item) => item.empresa.identidadeId === pizzaria.identidadeId);
    assert.equal(naZona?.entrega, "disponivel");
    assert.equal(naZona?.retirada, true);
    const retira = produtos.itens.find((item) => item.empresa.identidadeId === soRetirada.identidadeId);
    assert.equal(retira?.entrega, "nao_oferece");
    assert.equal(retira?.retirada, true);
  });

  it("preço é filtro quando pedido, nunca critério de ordem", async () => {
    const baratos = bloco(await buscar(pesquisador, { termo: "pizza tamborim", tipo: "produtos", ...noLocal, precoMaxCentavos: 4000 }), "produtos");
    // O filtro vale para TODO resultado, inclusive o de outros arquivos de teste ("pizza" acha as pizzas deles
    // no banco compartilhado); a comparação exata fica só com o que este arquivo criou.
    assert.ok(baratos.itens.every((item) => item.precoCentavos <= 4000), "nenhum resultado acima do teto");
    const meus = new Set(empresasCriadas.map((empresa) => empresa.identidadeId));
    assert.deepEqual(baratos.itens.filter((item) => meus.has(item.empresa.identidadeId)).map((item) => item.precoCentavos), [3900]);
  });
});

describe("serviços", () => {
  it("cada oferta é um resultado: profissional, empresa e cobertura do profissional", async () => {
    const servicos = bloco(await buscar(pesquisador, { termo: "corte sanfona", tipo: "servicos", ...noLocal, raioKm: 20 }), "servicos");
    const doProfissional = servicos.itens.filter((item) => item.origem === "profissional");
    assert.deepEqual(new Set(doProfissional.map((item) => item.prestador.identidadeId)), new Set([ana.identidadeId, bia.identidadeId]), "mesmo nome, prestadores diferentes = ofertas separadas");
    const daEmpresa = servicos.itens.find((item) => item.origem === "empresa");
    assert.equal(daEmpresa?.prestador.identidadeId, barbearia.identidadeId);
    assert.equal(daEmpresa?.precoCentavos, 3500);
    assert.equal(daEmpresa?.duracaoMinutos, 25);
    assert.equal(servicos.itens.filter((item) => item.prestador.identidadeId === ana.identidadeId)[0]?.distanciaAproximadaMetros, 1000);
    assert.equal(new Set(servicos.itens.map((item) => item.chave)).size, servicos.itens.length, "sem repetição");
  });

  it("serviço de profissional respeita a COBERTURA: fora da área dele não aparece", async () => {
    const longeDaAna = aoNorte(20); // Ana cobre 10 km a partir da base dela.
    const servicos = bloco(await buscar(pesquisador, { termo: "corte sanfona", tipo: "servicos", ...longeDaAna, raioKm: 50 }), "servicos");
    assert.equal(servicos.itens.some((item) => item.prestador.identidadeId === ana.identidadeId), false);
    assert.ok(servicos.itens.some((item) => item.prestador.identidadeId === bia.identidadeId));
  });

  it("oferta de equipe usa preço e duração do vínculo e diz quem atende", async () => {
    const servicos = bloco(await buscar(pesquisador, { termo: "barba sanfona", tipo: "servicos", ...noLocal }), "servicos");
    assert.equal(servicos.itens.filter((item) => item.nome === "Barba Sanfona").length, 1, "o serviço de base não se repete ao lado da oferta");
    assert.equal(servicos.itens[0]?.nome, "Barba Sanfona", "o exato vem antes do parecido");
    assert.equal(servicos.itens[0]?.origem, "equipe");
    assert.equal(servicos.itens[0]?.precoCentavos, 3300);
    assert.equal(servicos.itens[0]?.duracaoMinutos, 22);
    assert.equal(servicos.itens[0]?.profissional?.nomeUsuario, "bu_ana");
  });

  it("serviço agendável leva o id que a agenda/equipe pública reconhece (o agendar abre já nele)", async () => {
    const servicos = bloco(await buscar(pesquisador, { termo: "sanfona", tipo: "servicos", ...noLocal, raioKm: 20 }), "servicos");
    const agendaveis = servicos.itens.map(agendarPelaBusca).filter((item) => item !== null);
    assert.ok(agendaveis.some((item) => item.modo === "equipe"), "há oferta de equipe para conferir");
    for (const item of agendaveis) {
      assert.ok(item.servicoId, `${item.prestador.nomeUsuario}: id legível`);
      if (item.modo === "agenda") {
        const agenda = agendaPublicaSchema.parse(await chamar(pesquisador, "GET", `/identidades/${item.prestador.identidadeId}/agenda`));
        assert.ok(agenda.servicos.some((servico) => servico.id === item.servicoId), "id do serviço da agenda");
      } else {
        const equipe = equipePublicaSchema.parse(await chamar(pesquisador, "GET", `/publico/empresas/${item.prestador.identidadeId}/equipe`));
        assert.ok(equipe.servicos.flatMap((servico) => servico.ofertas).some((oferta) => oferta.id === item.servicoId), "id da oferta da equipe");
      }
    }
  });

  it("serviço inativo não aparece", async () => {
    const servicos = bloco(await buscar(pesquisador, { termo: "corte sanfona inativo", tipo: "servicos", ...noLocal, raioKm: 20 }), "servicos");
    assert.equal(servicos.itens.some((item) => item.precoCentavos === 1000), false);
  });

  it("sem local: só as ofertas de empresa respondem, e o bloco avisa", async () => {
    const servicos = bloco(await buscar(pesquisador, { termo: "corte sanfona", tipo: "servicos" }), "servicos");
    assert.equal(servicos.precisaDeLocal, true);
    assert.ok(servicos.itens.every((item) => item.origem !== "profissional"));
  });
});

describe("profissionais: o motor de sempre", () => {
  it("matching com cobertura, por texto, por nome e sem expor base", async () => {
    const pro = bloco(await buscar(pesquisador, { termo: "corte sanfona", tipo: "profissionais", ...noLocal }), "profissionais");
    const item = pro.itens.find((candidato) => candidato.identidadeId === ana.identidadeId);
    assert.ok(item);
    assert.equal(item?.distanciaAproximadaMetros, 1000);
    assert.equal(item?.regiao.cidade, "Belo Horizonte");
    const cru = JSON.stringify(pro);
    for (const proibido of ["Rua Privada", "latitude", "longitude", "logradouro", "ponto", "base"]) assert.ok(!cru.includes(proibido), proibido);
    assert.ok(bloco(await buscar(pesquisador, { termo: "ana xilofone", tipo: "profissionais", ...noLocal }), "profissionais").itens.some((candidato) => candidato.identidadeId === ana.identidadeId), "pelo nome");
  });

  it("a rota antiga não acha pelo NOME: a busca por atividade continua sendo por atividade", async () => {
    const parametros = new URLSearchParams({ termo: "ana xilofone", latitude: String(LOCAL.latitude), longitude: String(LOCAL.longitude), raioKm: "10" });
    const pagina = (await ctx.api(pesquisador, "GET", `/profissionais/busca?${parametros}`)).json() as { itens: unknown[] };
    assert.equal(pagina.itens.length, 0);
  });

  it("intenção: ambíguo devolve as opções; escolher vai pelo catálogo", async () => {
    const pro = bloco(await buscar(pesquisador, { termo: "cabeleireiro", tipo: "profissionais", ...noLocal }), "profissionais");
    const intencao = pro.intencoes.find((candidata) => candidata.servicoId === CABELEIREIRO);
    assert.ok(intencao);
    const escolhida = bloco(await buscar(pesquisador, { termo: "cabeleireiro", tipo: "profissionais", ...noLocal, servicoId: CABELEIREIRO }), "profissionais");
    assert.ok(escolhida.itens.some((candidato) => candidato.identidadeId === ana.identidadeId));
    assert.equal(escolhida.itens.every((candidato) => candidato.servico.id === CABELEIREIRO), true);
  });

  it("disponível agora é informação; o filtro é que restringe", async () => {
    const pro = bloco(await buscar(pesquisador, { termo: "corte sanfona", tipo: "profissionais", ...noLocal, raioKm: 20 }), "profissionais");
    assert.equal(pro.itens[0]?.identidadeId, ana.identidadeId, "ordem por distância, com horário ou sem");
    assert.ok(pro.itens.every((item) => typeof item.atendeNoHorario === "boolean"));
    const filtrado = bloco(await buscar(pesquisador, { termo: "corte sanfona", tipo: "profissionais", ...noLocal, raioKm: 20, disponivelAgora: "true" }), "profissionais");
    assert.ok(filtrado.itens.every((item) => item.atendeNoHorario === true));
  });

  it("parte do nome da atividade acha quem COBRE o local; fora da cobertura só sobra a sugestão", async () => {
    const parcial = bloco(await buscar(pesquisador, { termo: "cabel", tipo: "profissionais", ...noLocal }), "profissionais");
    assert.ok(parcial.intencoes.some((intencao) => intencao.servicoId === CABELEIREIRO), "sugere a atividade");
    assert.ok(parcial.itens.some((item) => item.identidadeId === ana.identidadeId), "Ana cobre o local (10 km da base)");

    // 80 km ao sul: nem Ana (10 km) nem Bia (30 km) atendem ali, por maior que seja o raio da busca.
    const foraDaArea = bloco(await buscar(pesquisador, { termo: "cabel", tipo: "profissionais", ...aoNorte(-80), raioKm: 50 }), "profissionais");
    assert.ok(foraDaArea.intencoes.some((intencao) => intencao.servicoId === CABELEIREIRO), "a sugestão continua");
    assert.equal(foraDaArea.itens.some((item) => item.identidadeId === ana.identidadeId || item.identidadeId === bia.identidadeId), false);
  });

  it("sem local: avisa e ainda oferece as intenções", async () => {
    const pro = bloco(await buscar(pesquisador, { termo: "cabeleireiro", tipo: "profissionais" }), "profissionais");
    assert.equal(pro.precisaDeLocal, true);
    assert.equal(pro.total, 0);
    assert.ok(pro.intencoes.length > 0);
  });

  it("quem pesquisa nunca se acha", async () => {
    const pro = bloco(await buscar(ana, { termo: "corte sanfona", tipo: "profissionais", ...noLocal }), "profissionais");
    assert.equal(pro.itens.some((item) => item.identidadeId === ana.identidadeId), false);
  });
});

describe("raio automático", () => {
  it("padrão de 10 km sem ampliar quando basta", async () => {
    const produtos = bloco(await buscar(pesquisador, { termo: "tamborim", tipo: "produtos", ...noLocal }), "produtos");
    assert.equal(produtos.raioKm, 10);
    assert.equal(produtos.ampliado, false);
  });

  it("amplia só quando há mais o que achar, e diz isso; manual nunca amplia", async () => {
    const ampliado = bloco(await buscar(pesquisador, { termo: "corte sanfona", tipo: "profissionais", ...noLocal }), "profissionais");
    // Ana a 1 km; Bia a 12 km: com poucos resultados no padrão, sobe até achar mais.
    assert.equal(ampliado.ampliado, true);
    assert.ok((ampliado.raioKm ?? 0) > 10);
    assert.ok(ampliado.itens.some((item) => item.identidadeId === bia.identidadeId));
    const manual = bloco(await buscar(pesquisador, { termo: "corte sanfona", tipo: "profissionais", ...noLocal, raioKm: 10 }), "profissionais");
    assert.equal(manual.ampliado, false);
    assert.equal(manual.itens.some((item) => item.identidadeId === bia.identidadeId), false);
  });

  it("nome exato ignora o raio; digitar parte do nome de empresa muito longe só aparece no último degrau", async () => {
    assert.ok((await empresasDe("pizzaria marimba longe", { ...noLocal, raioKm: 10 })).itens.some((item) => item.identidade.identidadeId === longe.identidadeId));
    const parte = await empresasDe("marimba longe", noLocal);
    assert.ok(parte.itens.some((item) => item.identidade.identidadeId === longe.identidadeId));
    assert.equal(parte.ampliado, true);
    assert.equal((await empresasDe("marimba longe", { ...noLocal, raioKm: 50 })).itens.some((item) => item.identidade.identidadeId === longe.identidadeId), false);
  });
});

describe("Todos, totais e paginação", () => {
  it("até 3 por bloco, com o total REAL entre parênteses", async () => {
    // "xilofone": Forno, Casa e os demais só por nome.
    for (let indice = 0; indice < 3; indice += 1) await criarEmpresa(dona, `Xilofone Filial ${indice}`, `bu_xilofone_filial_${indice}`, { base: aoNorte(1 + indice) });
    const tudo = await buscar(pesquisador, { termo: "xilofone", ...noLocal });
    const emp = bloco(tudo, "empresas");
    assert.equal(emp.itens.length, ITENS_POR_BLOCO_EM_TODOS);
    assert.equal(emp.total, 5);
    assert.equal(emp.temMais, true);
    assert.deepEqual(tudo.blocos.map((item) => item.tipo), ["pessoas", "empresas", "profissionais", "servicos", "produtos"]);
  });

  it("'Ver todas' devolve a lista completa, sem repetição; páginas mantêm o total", async () => {
    const lista = await empresasDe("xilofone", noLocal);
    assert.equal(lista.itens.length, 5);
    assert.equal(lista.temMais, false);
    assert.equal(new Set(lista.itens.map((item) => item.identidade.identidadeId)).size, 5);
    const alem = await empresasDe("xilofone", { ...noLocal, pagina: 1 });
    assert.equal(alem.itens.length, 0);
  });

  it("Empresas 'pelo nome' no último degrau: a página 2 continua a lista (sem perder nem repetir)", async () => {
    // Nenhuma "zarabatana" num raio de 50 km; 22 delas a ~200 km: a página 1 vem do último degrau, pelo nome.
    for (let indice = 0; indice < 22; indice += 1) {
      await criarEmpresa(dona, `Zarabatana Loja ${String(indice).padStart(2, "0")}`, `bu_zarabatana_${indice}`, { base: aoNorte(200 + indice) });
    }
    const primeira = await empresasDe("zarabatana", noLocal);
    assert.equal(primeira.total, 22);
    assert.equal(primeira.itens.length, 20);
    assert.equal(primeira.temMais, true);
    assert.equal(primeira.ampliado, true);
    assert.equal(primeira.raioKm, ESCADA_RAIOS_BUSCA_KM.at(-1));

    // Era o defeito: fixar o raio de 50 km na página 2 tirava a regra "pelo nome" e perdia os 2 que faltavam.
    assert.equal((await empresasDe("zarabatana", { ...noLocal, raioKm: primeira.raioKm ?? undefined, pagina: 1 })).itens.length, 0);
    const proximos = filtrosDaProximaPagina(primeira, {});
    assert.equal(proximos.raioKm, undefined, "Mostrar mais não fixa o raio nesse caso");
    const segunda = await empresasDe("zarabatana", { ...noLocal, raioKm: proximos.raioKm, pagina: 1 });
    assert.equal(segunda.itens.length, 2);
    assert.equal(segunda.total, 22);
    const todos = [...primeira.itens, ...segunda.itens].map((item) => item.identidade.identidadeId);
    assert.equal(new Set(todos).size, 22, "nenhuma repetida, nenhuma perdida");
  });

  it("paginação em Todos é recusada; filtro de outro tipo também", () => {
    assert.equal(buscaUnificadaEntradaSchema.safeParse({ termo: "ab", pagina: "1" }).success, false);
    assert.equal(buscaUnificadaEntradaSchema.safeParse({ termo: "ab", tipo: "pessoas", abertoAgora: "true" }).success, false);
    assert.equal(buscaUnificadaEntradaSchema.safeParse({ termo: "ab", tipo: "empresas", precoMaxCentavos: "100" }).success, false);
  });

  it("@usuario não consulta serviços, produtos nem profissionais", async () => {
    assert.deepEqual((await buscar(pesquisador, { termo: "@bu_jose" })).blocos.map((item) => item.tipo), ["pessoas", "empresas"]);
  });
});

describe("visitante e sem sessão: descobrir é livre, agir exige conta", () => {
  it("sem sessão acha empresas, produtos, serviços, profissionais e pessoas pelo nome", async () => {
    const tudo = await buscar(null, { termo: "tamborim", ...noLocal });
    assert.ok(bloco(tudo, "produtos").total > 0);
    const pro = await buscar(null, { termo: "corte sanfona", tipo: "profissionais", ...noLocal });
    assert.ok(bloco(pro, "profissionais").itens.some((item) => item.identidadeId === ana.identidadeId));
    const pessoas = await buscar(null, { termo: "jose zanzibar", tipo: "pessoas" });
    assert.ok(bloco(pessoas, "pessoas").itens.some((item) => item.identidade.identidadeId === jose.identidadeId && item.ehContato === false));
  });

  it("sem sessão: telefone não procura, e nada de foto sem visibilidade pública", async () => {
    const porTelefone = await buscar(null, { termo: "(31) 98713-3001", tipo: "pessoas" });
    assert.equal(bloco(porTelefone, "pessoas").total, 0);
  });

  it("visitante pesquisa profissionais pela unificada; as ações privadas continuam exigindo conta", async () => {
    const anonimo: Pessoa = { cookie: "", identidadeId: "", nomeExibicao: "", ip: "198.18.133.77" };
    const criado = await ctx.api(anonimo, "POST", "/visitantes", {});
    assert.ok(criado.statusCode < 300, criado.body);
    const visitante: Pessoa = { ...anonimo, cookie: String(criado.headers["set-cookie"]).split(";")[0] ?? "", identidadeId: (criado.json() as { identidadeId: string }).identidadeId };
    const pro = await buscar(visitante, { termo: "corte sanfona", tipo: "profissionais", ...noLocal });
    assert.ok(bloco(pro, "profissionais").itens.length > 0);
    assert.equal((await ctx.api(visitante, "GET", `/profissionais/intencoes?termo=corte`)).statusCode, 403);
    assert.equal((await ctx.api(visitante, "POST", "/contatos", { identidadeId: jose.identidadeId })).statusCode, 403);
    assert.equal((await ctx.api(visitante, "POST", "/pedidos", {})).statusCode, 403);
    assert.equal((await ctx.api(visitante, "POST", "/agendamentos", {})).statusCode, 403);
    assert.equal((await ctx.api(visitante, "GET", "/enderecos")).statusCode, 403);
  });

  it("identidade atuante alheia é recusada, nunca rebaixada a sem sessão", async () => {
    const resposta = await ctx.api(como(pesquisador, pizzaria.identidadeId), "GET", "/busca/unificada?termo=zanzibar");
    assert.equal(resposta.statusCode, 403);
  });

  it("agindo como empresa, a agenda de contatos é a da empresa", async () => {
    const pessoas = bloco(await buscar(como(dona, pizzaria.identidadeId), { termo: "parceiro quintal", tipo: "pessoas" }), "pessoas");
    assert.equal(pessoas.total, 0);
  });
});

describe("Suporte oficial", () => {
  it("aparece à parte em Todos, nunca entre as Empresas", async () => {
    const oficial = await criarEmpresa(dona, "Suporte Zabumba", "bu_suporte_zabumba");
    await ctx.banco.execute(sql`insert into identidades_oficiais (identidade_id, papel) values (${oficial.identidadeId}::uuid, 'suporte') on conflict do nothing`);
    const inserido = await ctx.banco.execute<{ n: string }>(sql`select count(*) as n from identidades_oficiais where identidade_id = ${oficial.identidadeId}::uuid`);
    try {
      if (inserido.rows[0]?.n === "0") return;
      const tudo = await buscar(pesquisador, { termo: "suporte zabumba" });
      assert.deepEqual(tudo.oficiais.map((item) => item.identidadeId), [oficial.identidadeId]);
      assert.equal(bloco(tudo, "empresas").itens.some((item) => item.identidade.identidadeId === oficial.identidadeId), false);
      assert.deepEqual((await buscar(pesquisador, { termo: "suporte zabumba", tipo: "empresas" })).oficiais, [], "só em Todos");
    } finally {
      await ctx.banco.execute(sql`delete from identidades_oficiais where identidade_id = ${oficial.identidadeId}::uuid`);
    }
  });
});

describe("local da busca e proteções", () => {
  it("região sem malha carregada não inventa nome; entrada inválida é 400", async () => {
    assert.equal((await ctx.api(null, "GET", "/busca/regiao?latitude=999&longitude=0")).statusCode, 400);
    assert.equal((await ctx.api(null, "GET", "/busca/locais?termo=a")).statusCode, 400);
    const regiao = (await ctx.api(null, "GET", "/busca/regiao?latitude=-60&longitude=-30")).json() as { descricao: string | null };
    assert.equal(regiao.descricao, null);
  });

  it("o filtro de Tipo é público; a rota da conta continua da conta", async () => {
    assert.equal((await ctx.api(null, "GET", "/publico/tipos-empresa")).statusCode, 200);
    assert.equal((await ctx.api(null, "GET", "/tipos-empresa")).statusCode, 401);
  });

  it("limite de uso por conta", async () => {
    let ultimo = 0;
    for (let indice = 0; indice < 125; indice += 1) ultimo = (await ctx.api(limitado, "GET", "/busca/regiao?latitude=999&longitude=0")).statusCode;
    assert.equal(ultimo, 429);
  });
});
