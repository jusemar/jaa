import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { perfisProfissionais } from "@jaa/banco/schema";
import { paginaProfissionaisEncontradosSchema, respostaIntencoesProfissionaisSchema, respostaPerfilProfissionalSchema } from "@jaa/contratos";
import { inArray } from "drizzle-orm";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * BUSCA POR TEXTO LIVRE: atividade, especialidade escolhida, serviço oferecido ATIVO e palavra-chave
 * do perfil, juntos — um profissional uma vez só, por relevância (igual → começo de palavra →
 * parecido) e, dentro dela, distância. Catálogo REAL (Cabeleireiro com Corte masculino; Mototáxi).
 */
const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const MOTOTAXI = "0199b000-0000-7000-8000-000000000012";
const CORTE_MASCULINO = "0199b000-0000-7000-8000-000000000041";

// Ponto EXCLUSIVO deste arquivo (Curitiba): os arquivos de teste rodam em paralelo no mesmo banco e
// dezenas deles criam profissionais ativos no centro de BH — uma busca de 10 km ali também os encontra
// (corretamente), e a ordem exata conferida aqui deixaria de ser determinística.
const LOCAL = { latitude: -25.4284, longitude: -49.2733 };
const aoNorte = (km: number) => ({ latitude: Number((LOCAL.latitude + km * 0.009).toFixed(6)), longitude: LOCAL.longitude });

const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 7 }, (_, i) => `+553198711200${i}`), prefixoIp: "198.18.112." });
let pesquisador: Pessoa;
let ana: Pessoa; // Cabeleireiro + especialidade Corte masculino + palavra "degradê" — 2 km
let bia: Pessoa; // Cabeleireiro + serviço "Corte + Barba" — 1 km
let caio: Pessoa; // Cabeleireiro, só serviço DESATIVADO "Corte infantil" — 1,5 km
let duda: Pessoa; // Mototáxi + palavra "ventilador de teto" — 3 km
let edu: Pessoa; // Cabeleireiro (Corte masculino) + Mototáxi + palavra "corte" + serviço "Corte" — 4 km
let inativo: Pessoa; // palavra "ventilador de teto", perfil NÃO ativado
const todos: Pessoa[] = [];

async function chamar(pessoa: Pessoa, metodo: "GET" | "POST" | "PUT" | "PATCH", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  assert.ok(resposta.statusCode < 300, `${metodo} ${caminho}: ${resposta.body}`);
  return resposta.json() as unknown;
}

async function profissional(
  pessoa: Pessoa,
  { base, atividades, palavras = [], servicos = [], ativar = true }: {
    base: { latitude: number; longitude: number };
    atividades: Array<{ servicoId: string; especialidadeIds?: string[] }>;
    palavras?: string[];
    servicos?: Array<{ atividade: string; nome: string; ativo?: boolean }>;
    ativar?: boolean;
  },
) {
  await chamar(pessoa, "POST", "/profissional/perfil");
  await chamar(pessoa, "PUT", "/profissional/perfil/base", { cep: "30130-010", logradouro: "Rua de Teste Privada", numero: "10", bairro: "Centro", cidade: "Belo Horizonte", uf: "MG" });
  await chamar(pessoa, "PUT", "/profissional/perfil/base/ponto", base);
  let perfil = null;
  for (const atividade of atividades) perfil = respostaPerfilProfissionalSchema.parse(await chamar(pessoa, "POST", "/profissional/perfil/atividades", atividade)).perfil;
  for (const servico of servicos) {
    const atividadeId = perfil?.atividades.find((item) => item.atividadeId === servico.atividade)?.id;
    const criado = respostaPerfilProfissionalSchema.parse(await chamar(pessoa, "POST", `/profissional/perfil/atividades/${atividadeId}/servicos`, { nome: servico.nome, precoCentavos: 4000, duracaoMinutos: 30 })).perfil;
    const id = criado?.atividades.find((item) => item.id === atividadeId)?.servicosOferecidos.find((item) => item.nome === servico.nome)?.id;
    if (servico.ativo === false) await chamar(pessoa, "PATCH", `/profissional/perfil/atividades/${atividadeId}/servicos/${id}`, { ativo: false });
  }
  if (palavras.length > 0) await chamar(pessoa, "PUT", "/profissional/perfil/palavras-chave", { palavras });
  await chamar(pessoa, "POST", "/profissional/perfil/areas", { modalidade: "raio", raioMetros: 10_000 });
  if (ativar) await chamar(pessoa, "POST", "/profissional/perfil/ativar");
}

const intencoes = async (termo: string) =>
  respostaIntencoesProfissionaisSchema.parse(await chamar(pesquisador, "GET", `/profissionais/intencoes?termo=${encodeURIComponent(termo)}`)).intencoes;

async function nomesEncontrados(termo: string) {
  const parametros = new URLSearchParams({ termo, latitude: String(LOCAL.latitude), longitude: String(LOCAL.longitude), raioKm: "10" });
  const pagina = paginaProfissionaisEncontradosSchema.parse(await chamar(pesquisador, "GET", `/profissionais/busca?${parametros}`));
  return pagina.itens.map((item) => item.nomeExibicao);
}

before(async () => {
  await ctx.iniciar();
  pesquisador = await ctx.criarPessoa(0, "tl_pesquisador", "Pesquisador");
  ana = await ctx.criarPessoa(1, "tl_ana", "Ana");
  bia = await ctx.criarPessoa(2, "tl_bia", "Bia");
  caio = await ctx.criarPessoa(3, "tl_caio", "Caio");
  duda = await ctx.criarPessoa(4, "tl_duda", "Duda");
  edu = await ctx.criarPessoa(5, "tl_edu", "Edu");
  inativo = await ctx.criarPessoa(6, "tl_inativo", "Inativo");
  todos.push(pesquisador, ana, bia, caio, duda, edu, inativo);

  await profissional(ana, { base: aoNorte(2), atividades: [{ servicoId: CABELEIREIRO, especialidadeIds: [CORTE_MASCULINO] }], palavras: ["degradê"] });
  await profissional(bia, { base: aoNorte(1), atividades: [{ servicoId: CABELEIREIRO }], servicos: [{ atividade: CABELEIREIRO, nome: "Corte + Barba" }] });
  await profissional(caio, { base: aoNorte(1.5), atividades: [{ servicoId: CABELEIREIRO }], servicos: [{ atividade: CABELEIREIRO, nome: "Corte infantil", ativo: false }] });
  await profissional(duda, { base: aoNorte(3), atividades: [{ servicoId: MOTOTAXI }], palavras: ["ventilador de teto"] });
  await profissional(edu, {
    base: aoNorte(4),
    atividades: [{ servicoId: CABELEIREIRO, especialidadeIds: [CORTE_MASCULINO] }, { servicoId: MOTOTAXI }],
    palavras: ["corte"],
    servicos: [{ atividade: MOTOTAXI, nome: "Corte" }],
  });
  await profissional(inativo, { base: aoNorte(1), atividades: [{ servicoId: MOTOTAXI }], palavras: ["ventilador de teto", "tomada"], ativar: false });
});

after(async () => {
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, todos.map((pessoa) => pessoa.identidadeId)));
  await ctx.encerrar();
});

describe("intenção de texto livre", () => {
  it("aparece quando o texto está em serviço oferecido ou palavra-chave de perfil ATIVO", async () => {
    const livre = (await intencoes("ventilador de teto")).filter((intencao) => intencao.termoLivre !== null);
    assert.deepEqual(livre, [
      { servicoId: null, especialidadeId: null, opcaoId: null, termoLivre: "ventilador de teto", rotulo: "“ventilador de teto” em atividades, serviços e palavras-chave", exata: false },
    ]);
  });

  it("sem serviço/palavra correspondente, só as do catálogo (nada repetido); perfil inativo não conta", async () => {
    assert.equal((await intencoes("cabeleireiro")).some((intencao) => intencao.termoLivre !== null), false);
    assert.deepEqual(await intencoes("tomada"), []);
  });

  it("vem antes das sugestões aproximadas do catálogo e depois das exatas", async () => {
    const corte = await intencoes("corte");
    assert.equal(corte[0]?.termoLivre, "corte");
    assert.ok(corte.slice(1).some((intencao) => intencao.especialidadeId === CORTE_MASCULINO));
  });
});

describe("busca por texto livre", () => {
  it("'corte': palavra igual primeiro; depois começo de palavra (serviço e especialidade) por distância; uma vez só", async () => {
    // Edu: palavra "corte" (igual). Bia: serviço "Corte + Barba" (1 km). Ana: especialidade Corte masculino (2 km).
    // Caio fica de fora: o serviço dele está DESATIVADO e ele não escolheu a especialidade.
    assert.deepEqual(await nomesEncontrados("corte"), ["Edu", "Bia", "Ana"]);
  });

  it("'cabeleireiro' encontra pela ATIVIDADE, na ordem de distância de sempre", async () => {
    assert.deepEqual(await nomesEncontrados("Cabeleireiro"), ["Bia", "Caio", "Ana", "Edu"]);
  });

  it("'degrade' (sem acento) encontra pela palavra-chave 'degradê'", async () => {
    assert.deepEqual(await nomesEncontrados("degrade"), ["Ana"]);
  });

  it("'ventilador de teto' e 'ventilador' encontram pela palavra-chave; perfil inativo nunca aparece", async () => {
    assert.deepEqual(await nomesEncontrados("ventilador de teto"), ["Duda"]);
    assert.deepEqual(await nomesEncontrados("VENTILADOR"), ["Duda"]);
  });

  it("o resultado público mostra a atividade que correspondeu, sem dado privado", async () => {
    const parametros = new URLSearchParams({ termo: "ventilador", latitude: String(LOCAL.latitude), longitude: String(LOCAL.longitude), raioKm: "10" });
    const [item] = paginaProfissionaisEncontradosSchema.parse(await chamar(pesquisador, "GET", `/profissionais/busca?${parametros}`)).itens;
    assert.equal(item?.servico.id, MOTOTAXI);
    assert.equal(item?.distanciaAproximadaMetros, 3000);
  });

  it("texto e atividade juntos, ou nenhum dos dois, é recusado", async () => {
    const invalidos: Array<Record<string, string>> = [{ termo: "corte", servicoId: CABELEIREIRO }, {}, { termo: "corte", especialidadeId: CORTE_MASCULINO }];
    for (const parametros of invalidos) {
      const resposta = await ctx.api(pesquisador, "GET", `/profissionais/busca?${new URLSearchParams({ ...parametros, latitude: String(LOCAL.latitude), longitude: String(LOCAL.longitude), raioKm: "10" })}`);
      assert.equal(resposta.statusCode, 400, JSON.stringify(parametros));
    }
  });
});
