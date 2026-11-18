import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { especialidadesServico, perfisProfissionais, servicosProfissionais, termosBuscaServico } from "@jaa/banco/schema";
import { respostaPerfilProfissionalSchema, type PerfilProfissionalDoDono } from "@jaa/contratos";
import { count, inArray } from "drizzle-orm";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * O QUE O PROFISSIONAL OFERECE pela API: serviços oferecidos (nome, preço em centavos, duração) dentro
 * de uma atividade do PRÓPRIO perfil, e palavras-chave livres do perfil (até 10). Nenhum dos dois
 * altera o catálogo global do Jaa.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const MOTOTAXI = "0199b000-0000-7000-8000-000000000012";

const ctx = criarAmbienteIntegracao({ telefones: ["+5531987111001", "+5531987111002"], prefixoIp: "198.18.111." });
let dani: Pessoa;
let edu: Pessoa;
let cabeleireiroId = "";
let mototaxiId = "";

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as Record<string, unknown> };
}

async function perfilApos(pessoa: Pessoa, metodo: "POST" | "PUT" | "PATCH" | "DELETE", caminho: string, corpo?: unknown, status = 200): Promise<PerfilProfissionalDoDono> {
  const resposta = await chamar(pessoa, metodo, caminho, corpo);
  assert.equal(resposta.status, status, JSON.stringify(resposta.corpo));
  const perfil = respostaPerfilProfissionalSchema.parse(resposta.corpo).perfil;
  assert.ok(perfil);
  return perfil;
}

const servicosDe = (perfil: PerfilProfissionalDoDono, atividadeId: string) => perfil.atividades.find((atividade) => atividade.id === atividadeId)?.servicosOferecidos ?? [];

async function contarCatalogo() {
  const [servicos, especialidades, termos] = await Promise.all([
    ctx.banco.select({ total: count() }).from(servicosProfissionais),
    ctx.banco.select({ total: count() }).from(especialidadesServico),
    ctx.banco.select({ total: count() }).from(termosBuscaServico),
  ]);
  return [servicos[0]?.total, especialidades[0]?.total, termos[0]?.total];
}

before(async () => {
  await ctx.iniciar();
  dani = await ctx.criarPessoa(0, "of_dani", "Dani");
  edu = await ctx.criarPessoa(1, "of_edu", "Edu");
  await perfilApos(dani, "POST", "/profissional/perfil");
  const comCabeleireiro = await perfilApos(dani, "POST", "/profissional/perfil/atividades", { servicoId: CABELEIREIRO }, 201);
  cabeleireiroId = comCabeleireiro.atividades.find((atividade) => atividade.atividadeId === CABELEIREIRO)?.id ?? "";
  const comMototaxi = await perfilApos(dani, "POST", "/profissional/perfil/atividades", { servicoId: MOTOTAXI }, 201);
  mototaxiId = comMototaxi.atividades.find((atividade) => atividade.atividadeId === MOTOTAXI)?.id ?? "";
});

after(async () => {
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [dani, edu].filter(Boolean).map((p) => p.identidadeId)));
  await ctx.encerrar();
});

describe("serviços oferecidos", () => {
  it("atividade nova começa sem serviços; adicionar devolve o serviço na atividade, com preço em centavos e duração", async () => {
    const antes = respostaPerfilProfissionalSchema.parse((await chamar(dani, "GET", "/profissional/perfil")).corpo).perfil;
    assert.ok(antes);
    assert.deepEqual(servicosDe(antes, cabeleireiroId), []);
    assert.deepEqual(antes.palavrasChave, []);

    const perfil = await perfilApos(dani, "POST", `/profissional/perfil/atividades/${cabeleireiroId}/servicos`, { nome: "  Corte   masculino ", precoCentavos: 4000, duracaoMinutos: 60 }, 201);
    const [corte] = servicosDe(perfil, cabeleireiroId);
    assert.deepEqual(corte && { ...corte, id: "x" }, { id: "x", nome: "Corte masculino", descricao: null, precoCentavos: 4000, duracaoMinutos: 60, ativo: true });
    // Fica só na atividade em que foi criado.
    assert.deepEqual(servicosDe(perfil, mototaxiId), []);
  });

  it("valida nome, preço (centavos inteiros > 0) e duração (5 min a 12 h)", async () => {
    const caminho = `/profissional/perfil/atividades/${cabeleireiroId}/servicos`;
    for (const corpo of [
      { nome: "", precoCentavos: 2000, duracaoMinutos: 30 },
      { nome: "Barba", precoCentavos: 0, duracaoMinutos: 30 },
      { nome: "Barba", precoCentavos: 20.5, duracaoMinutos: 30 },
      { nome: "Barba", precoCentavos: 2000, duracaoMinutos: 3 },
      { nome: "Barba", precoCentavos: 2000, duracaoMinutos: 721 },
      { nome: "x".repeat(61), precoCentavos: 2000, duracaoMinutos: 30 },
    ]) {
      const resposta = await chamar(dani, "POST", caminho, corpo);
      assert.deepEqual([resposta.status, resposta.corpo.codigo], [400, "DADOS_INVALIDOS"], JSON.stringify(corpo));
    }
  });

  it("o mesmo nome (sem diferenciar maiúsculas e acentos) não se repete na atividade, mas pode em outra", async () => {
    const repetido = await chamar(dani, "POST", `/profissional/perfil/atividades/${cabeleireiroId}/servicos`, { nome: "CORTE MASCULÍNO", precoCentavos: 5000, duracaoMinutos: 45 });
    assert.deepEqual([repetido.status, repetido.corpo.codigo], [409, "SERVICO_OFERECIDO_DUPLICADO"]);
    await perfilApos(dani, "POST", `/profissional/perfil/atividades/${mototaxiId}/servicos`, { nome: "Corte masculino", precoCentavos: 1500, duracaoMinutos: 15 }, 201);
  });

  it("edita, desativa e reativa; a ordem de criação é a ordem de exibição e pode ser trocada", async () => {
    const caminho = `/profissional/perfil/atividades/${cabeleireiroId}/servicos`;
    await perfilApos(dani, "POST", caminho, { nome: "Barba", descricao: "Com toalha quente", precoCentavos: 2000, duracaoMinutos: 30 }, 201);
    const tres = await perfilApos(dani, "POST", caminho, { nome: "Corte + Barba", precoCentavos: 5500, duracaoMinutos: 90 }, 201);
    assert.deepEqual(servicosDe(tres, cabeleireiroId).map((servico) => servico.nome), ["Corte masculino", "Barba", "Corte + Barba"]);
    const [corte, barba, combo] = servicosDe(tres, cabeleireiroId);
    assert.ok(corte && barba && combo);

    const editado = await perfilApos(dani, "PATCH", `${caminho}/${barba.id}`, { precoCentavos: 2500, descricao: "", ativo: false });
    assert.deepEqual(
      servicosDe(editado, cabeleireiroId).find((servico) => servico.id === barba.id),
      { id: barba.id, nome: "Barba", descricao: null, precoCentavos: 2500, duracaoMinutos: 30, ativo: false },
    );
    const reativado = await perfilApos(dani, "PATCH", `${caminho}/${barba.id}`, { ativo: true });
    assert.equal(servicosDe(reativado, cabeleireiroId).find((servico) => servico.id === barba.id)?.ativo, true);
    assert.equal((await chamar(dani, "PATCH", `${caminho}/${barba.id}`, {})).status, 400);
    // Renomear para um nome que já existe na atividade é recusado.
    const conflito = await chamar(dani, "PATCH", `${caminho}/${barba.id}`, { nome: "corte masculino" });
    assert.deepEqual([conflito.status, conflito.corpo.codigo], [409, "SERVICO_OFERECIDO_DUPLICADO"]);

    const ordenado = await perfilApos(dani, "PUT", `${caminho}/ordem`, { ids: [combo.id, corte.id, barba.id] });
    assert.deepEqual(servicosDe(ordenado, cabeleireiroId).map((servico) => servico.nome), ["Corte + Barba", "Corte masculino", "Barba"]);
    // A ordem precisa citar exatamente os serviços da atividade.
    assert.equal((await chamar(dani, "PUT", `${caminho}/ordem`, { ids: [combo.id, corte.id] })).status, 400);
  });

  it("excluir tira o serviço; serviço de outra atividade ou de outra pessoa não existe para quem pergunta", async () => {
    const perfil = respostaPerfilProfissionalSchema.parse((await chamar(dani, "GET", "/profissional/perfil")).corpo).perfil;
    assert.ok(perfil);
    const barba = servicosDe(perfil, cabeleireiroId).find((servico) => servico.nome === "Barba");
    assert.ok(barba);

    // Pela atividade ERRADA (do mesmo dono) não acha.
    const atividadeErrada = await chamar(dani, "DELETE", `/profissional/perfil/atividades/${mototaxiId}/servicos/${barba.id}`);
    assert.deepEqual([atividadeErrada.status, atividadeErrada.corpo.codigo], [404, "SERVICO_OFERECIDO_NAO_ENCONTRADO"]);

    // Outra pessoa: a atividade da Dani não existe para ela.
    await perfilApos(edu, "POST", "/profissional/perfil");
    for (const [metodo, caminho, corpo] of [
      ["POST", `/profissional/perfil/atividades/${cabeleireiroId}/servicos`, { nome: "Intruso", precoCentavos: 100, duracaoMinutos: 10 }],
      ["PATCH", `/profissional/perfil/atividades/${cabeleireiroId}/servicos/${barba.id}`, { ativo: false }],
      ["DELETE", `/profissional/perfil/atividades/${cabeleireiroId}/servicos/${barba.id}`, undefined],
    ] as const) {
      const resposta = await chamar(edu, metodo, caminho, corpo);
      assert.deepEqual([resposta.status, resposta.corpo.codigo], [404, "ATIVIDADE_NAO_ENCONTRADA"], `${metodo} ${caminho}`);
    }

    const depois = await perfilApos(dani, "DELETE", `/profissional/perfil/atividades/${cabeleireiroId}/servicos/${barba.id}`);
    assert.deepEqual(servicosDe(depois, cabeleireiroId).map((servico) => servico.nome), ["Corte + Barba", "Corte masculino"]);
  });

  it("agindo como EMPRESA não há serviços oferecidos (403)", async () => {
    const empresa = await chamar(edu, "POST", "/empresas", { nome: "Empresa OF", nomeUsuario: "of_empresa", slug: "of-empresa" });
    assert.equal(empresa.status, 201);
    const resposta = await chamar(como(edu, empresa.corpo.identidadeId as string), "POST", `/profissional/perfil/atividades/${cabeleireiroId}/servicos`, { nome: "X", precoCentavos: 100, duracaoMinutos: 10 });
    assert.equal(resposta.status, 403);
  });

  it("remover a atividade leva os serviços dela; as outras atividades seguem com os seus", async () => {
    const perfil = await perfilApos(dani, "DELETE", `/profissional/perfil/atividades/${mototaxiId}`);
    assert.equal(perfil.atividades.some((atividade) => atividade.id === mototaxiId), false);
    assert.equal(servicosDe(perfil, cabeleireiroId).length, 2);
  });
});

describe("palavras-chave (até 10 por perfil)", () => {
  it("salva a lista com espaços normalizados, na ordem dada; não mexe no catálogo global", async () => {
    const catalogoAntes = await contarCatalogo();
    const perfil = await perfilApos(dani, "PUT", "/profissional/perfil/palavras-chave", { palavras: ["chuveiro", "  ventilador   de teto ", "Padrão Cemig"] });
    assert.deepEqual(perfil.palavrasChave, ["chuveiro", "ventilador de teto", "Padrão Cemig"]);
    assert.deepEqual(await contarCatalogo(), catalogoAntes);
  });

  it("repetição sem diferenciar maiúsculas, acentos, espaços ou pontuação é recusada", async () => {
    for (const palavras of [
      ["Tomada", "tomada"],
      ["padrão cemig", "PADRAO CEMIG"],
      ["curto-circuito", "curto circuito"],
    ]) {
      const resposta = await chamar(dani, "PUT", "/profissional/perfil/palavras-chave", { palavras });
      assert.deepEqual([resposta.status, resposta.corpo.mensagem], [400, "Há palavras repetidas."], JSON.stringify(palavras));
    }
  });

  it("no máximo 10, cada uma com 2 a 40 caracteres e com letras ou números", async () => {
    const dez = Array.from({ length: 10 }, (_, indice) => `termo ${indice}`);
    assert.equal((await perfilApos(dani, "PUT", "/profissional/perfil/palavras-chave", { palavras: dez })).palavrasChave.length, 10);
    for (const palavras of [[...dez, "termo extra"], ["a"], ["x".repeat(41)], ["!!!"]]) {
      const resposta = await chamar(dani, "PUT", "/profissional/perfil/palavras-chave", { palavras });
      assert.equal(resposta.status, 400, JSON.stringify(palavras));
    }
    // Recusado não altera a lista salva.
    const perfil = respostaPerfilProfissionalSchema.parse((await chamar(dani, "GET", "/profissional/perfil")).corpo).perfil;
    assert.deepEqual(perfil?.palavrasChave, dez);
  });

  it("lista vazia limpa; cada perfil tem as suas", async () => {
    const edusPalavras = await perfilApos(edu, "PUT", "/profissional/perfil/palavras-chave", { palavras: ["tomada"] });
    assert.deepEqual(edusPalavras.palavrasChave, ["tomada"]);
    assert.deepEqual((await perfilApos(dani, "PUT", "/profissional/perfil/palavras-chave", { palavras: [] })).palavrasChave, []);
    const daEdu = respostaPerfilProfissionalSchema.parse((await chamar(edu, "GET", "/profissional/perfil")).corpo).perfil;
    assert.deepEqual(daEdu?.palavrasChave, ["tomada"]);
  });
});
