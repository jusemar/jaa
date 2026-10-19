import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { categoriasProfissionais, perfisProfissionais, servicosProfissionais, termosBuscaServico } from "@jaa/banco/schema";
import {
  LIMITE_SUGESTOES_ATIVIDADE,
  catalogoServicosSchema,
  respostaPerfilProfissionalSchema,
  respostaPesquisaAtividadesSchema,
  type AtividadeSugerida,
  type ServicoCatalogo,
} from "@jaa/contratos";
import { eq, inArray, like } from "drizzle-orm";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";
import { criarCategoriaProfissional, criarServicoProfissional } from "../src/features/profissionais/repositorios/repositorio-taxonomia.js";

/*
 * CATÁLOGO AMPLIADO de atividades (migration 0063) e a PESQUISA com que o profissional escolhe a sua:
 * no máximo 5, pelo dicionário de termos (nome, feminino, sinônimos, especialidades), sem acento nem
 * caixa, sem as que já estão no perfil. Especialidade continua opcional; nada aqui cria atividade.
 */

const ctx = criarAmbienteIntegracao({ telefones: ["+5531987694001", "+5531987694002"], prefixoIp: "198.18.94." });
let ana: Pessoa;
let beto: Pessoa;
const porSlug = new Map<string, ServicoCatalogo>();
const idsReais = new Set<string>();

async function chamar(pessoa: Pessoa | null, metodo: "GET" | "POST" | "PATCH", caminho: string, corpo?: unknown) {
  const resposta = await ctx.api(pessoa, metodo, caminho, corpo);
  return { status: resposta.statusCode, corpo: resposta.json() as unknown };
}

async function pesquisar(termo: string, pessoa: Pessoa = ana): Promise<AtividadeSugerida[]> {
  const resposta = await chamar(pessoa, "GET", `/profissional/catalogo/atividades?termo=${encodeURIComponent(termo)}`);
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  return respostaPesquisaAtividadesSchema.parse(resposta.corpo).atividades;
}

// Só o catálogo REAL: fixtures de outros arquivos de teste (slug "teste-…") podem existir ao mesmo tempo.
const reais = async (termo: string, pessoa?: Pessoa) => (await pesquisar(termo, pessoa)).filter((atividade) => idsReais.has(atividade.id));
const nomes = async (termo: string, pessoa?: Pessoa) => (await reais(termo, pessoa)).map((atividade) => atividade.nome);
const nomesFixture = async (termo: string) => (await pesquisar(termo)).filter((atividade) => atividade.nome.endsWith("fixture")).map((atividade) => atividade.nome);
const id = (slug: string) => {
  const servico = porSlug.get(slug);
  assert.ok(servico, slug);
  return servico.id;
};

before(async () => {
  await ctx.iniciar();
  ana = await ctx.criarPessoa(0, "ca_ana", "Ana");
  beto = await ctx.criarPessoa(1, "ca_beto", "Beto");
  const catalogo = catalogoServicosSchema.parse((await chamar(ana, "GET", "/profissional/catalogo")).corpo);
  for (const servico of catalogo.categorias.flatMap((categoria) => categoria.servicos)) {
    if (servico.slug.startsWith("teste-")) continue;
    porSlug.set(servico.slug, servico);
    idsReais.add(servico.id);
  }
  assert.equal((await chamar(ana, "POST", "/profissional/perfil")).status, 200);
});

after(async () => {
  await ctx.banco.delete(perfisProfissionais).where(inArray(perfisProfissionais.identidadeId, [ana, beto].filter(Boolean).map((pessoa) => pessoa.identidadeId)));
  const fixtures = await ctx.banco.select({ id: servicosProfissionais.id }).from(servicosProfissionais).where(like(servicosProfissionais.slug, "teste-ca-%"));
  if (fixtures.length > 0) await ctx.banco.delete(termosBuscaServico).where(inArray(termosBuscaServico.servicoId, fixtures.map((linha) => linha.id)));
  await ctx.banco.delete(servicosProfissionais).where(like(servicosProfissionais.slug, "teste-ca-%"));
  await ctx.banco.delete(categoriasProfissionais).where(like(categoriasProfissionais.slug, "teste-ca%"));
  await ctx.encerrar();
});

describe("catálogo ampliado", () => {
  it("cobre áreas diferentes — e o inicial continua lá", () => {
    for (const slug of ["entregador", "mototaxi", "cabeleireiro", "barbeiro", "manicure-e-pedicure", "massagista", "personal-trainer", "consultor", "mecanico", "eletricista", "dentista", "diarista", "veterinario", "professor-particular"]) id(slug);
    assert.ok(porSlug.size >= 100, `${porSlug.size} atividades`);
  });

  it("nenhum nome de atividade se repete (sem acento e sem caixa)", () => {
    const normalizados = [...porSlug.values()].map((servico) => servico.nome.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase());
    assert.equal(new Set(normalizados).size, normalizados.length);
  });

  it("especialidades pertencem à sua atividade e não se repetem nela", () => {
    for (const servico of porSlug.values()) {
      const especialidades = servico.especialidades.map((especialidade) => especialidade.nome.toLowerCase());
      assert.equal(new Set(especialidades).size, especialidades.length, servico.nome);
    }
    assert.deepEqual(
      porSlug.get("eletricista")?.especialidades.map((especialidade) => especialidade.nome),
      ["Residencial", "Comercial", "Predial", "Instalação", "Manutenção"],
    );
  });
});

describe("pesquisa de atividade", () => {
  it("digitação parcial: 'cabel' → Cabeleireiro primeiro", async () => {
    assert.equal((await nomes("cabel"))[0], "Cabeleireiro");
  });

  it("nunca mais que 5, mesmo com um termo que casa com muita coisa", async () => {
    for (const termo of ["de", "ma", "tec", "pro"]) {
      const encontradas = await pesquisar(termo);
      assert.ok(encontradas.length <= LIMITE_SUGESTOES_ATIVIDADE, termo);
    }
    assert.equal((await pesquisar("de")).length, LIMITE_SUGESTOES_ATIVIDADE);
  });

  it("acento e caixa não importam", async () => {
    for (const termo of ["MÚSICO", "musico", "Musico"]) assert.equal((await nomes(termo))[0], "Músico", termo);
    for (const termo of ["eletricista", "ELÉTRICISTA", "Eletrícista"]) assert.equal((await nomes(termo))[0], "Eletricista", termo);
  });

  it("sinônimos levam à atividade oficial, dizendo o termo que correspondeu", async () => {
    const [unha] = await reais("unha");
    assert.deepEqual([unha?.nome, unha?.termoEncontrado], ["Manicure e pedicure", "Unha"]);
    assert.equal((await nomes("carreto"))[0], "Freteiro");
    assert.equal((await nomes("marido de aluguel"))[0], "Faz-tudo");
    assert.equal((await nomes("faxina"))[0], "Diarista");
    assert.equal((await nomes("cabelereira"))[0], "Cabeleireiro", "erro comum de grafia também é termo");
  });

  it("começo de palavra no meio do termo também encontra ('hidraulico' → Encanador, por 'Bombeiro hidráulico')", async () => {
    assert.ok((await nomes("hidraulico")).includes("Encanador"));
  });

  it("termo de especialidade leva às atividades dela, cada uma uma vez só", async () => {
    const encontradas = await reais("corte masculino");
    assert.deepEqual(encontradas.map((atividade) => atividade.nome).slice(0, 2).sort(), ["Barbeiro", "Cabeleireiro"]);
    assert.equal(new Set(encontradas.map((atividade) => atividade.id)).size, encontradas.length);
  });

  it("erro de digitação leve ainda sugere ('eletrecista')", async () => {
    assert.ok((await nomes("eletrecista")).includes("Eletricista"));
  });

  it("atividade inexistente: lista vazia (o caminho é o Suporte, nunca criar)", async () => {
    assert.deepEqual(await pesquisar("xqzwyk"), []);
    const antes = (await ctx.banco.select({ id: servicosProfissionais.id }).from(servicosProfissionais)).length;
    await pesquisar("Encantador de serpentes");
    assert.equal((await ctx.banco.select({ id: servicosProfissionais.id }).from(servicosProfissionais)).length, antes);
  });

  it("atividade desligada (ou de categoria desligada) não aparece", async () => {
    const categoria = await criarCategoriaProfissional(ctx.banco, { slug: "teste-ca", nome: "Fixture catálogo" });
    const desligada = await criarServicoProfissional(ctx.banco, { categoriaId: categoria.id, slug: "teste-ca-desligada", nome: "Zelador de aquário fixture" });
    assert.deepEqual(await nomesFixture("zelador de aquario"), ["Zelador de aquário fixture"]);
    await ctx.banco.update(servicosProfissionais).set({ ativo: false }).where(eq(servicosProfissionais.id, desligada.id));
    assert.deepEqual(await nomesFixture("zelador de aquario"), []);
    await ctx.banco.update(servicosProfissionais).set({ ativo: true }).where(eq(servicosProfissionais.id, desligada.id));
    await ctx.banco.update(categoriasProfissionais).set({ ativa: false }).where(eq(categoriasProfissionais.id, categoria.id));
    assert.deepEqual(await nomesFixture("zelador de aquario"), []);
  });

  it("termo curto ou ausente é recusado; sem sessão, 401", async () => {
    for (const caminho of ["/profissional/catalogo/atividades", "/profissional/catalogo/atividades?termo=a", "/profissional/catalogo/atividades?termo=%20%20"]) {
      assert.equal((await chamar(ana, "GET", caminho)).status, 400, caminho);
    }
    assert.equal((await chamar(null, "GET", "/profissional/catalogo/atividades?termo=cabel")).status, 401);
  });
});

describe("escolher a atividade", () => {
  it("especialidade é OPCIONAL: atividade entra sem nenhuma e pode ganhar uma depois", async () => {
    const manicure = id("manicure-e-pedicure");
    const criada = await chamar(ana, "POST", "/profissional/perfil/atividades", { servicoId: manicure });
    assert.equal(criada.status, 201, JSON.stringify(criada.corpo));
    const atividade = respostaPerfilProfissionalSchema.parse(criada.corpo).perfil?.atividades.find((item) => item.atividadeId === manicure);
    assert.ok(atividade);
    assert.deepEqual(atividade.especialidadeIds, []);

    const nailArt = porSlug.get("manicure-e-pedicure")?.especialidades.find((especialidade) => especialidade.slug === "nail-art");
    assert.ok(nailArt);
    const comEspecialidade = await chamar(ana, "PATCH", `/profissional/perfil/atividades/${atividade.id}`, { especialidadeIds: [nailArt.id], opcaoIds: [] });
    assert.equal(comEspecialidade.status, 200);
    assert.deepEqual(respostaPerfilProfissionalSchema.parse(comEspecialidade.corpo).perfil?.atividades.find((item) => item.id === atividade.id)?.especialidadeIds, [nailArt.id]);

    // Especialidade de OUTRA atividade nunca entra.
    const barba = porSlug.get("barbeiro")?.especialidades.find((especialidade) => especialidade.slug === "barba");
    assert.ok(barba);
    assert.equal((await chamar(ana, "PATCH", `/profissional/perfil/atividades/${atividade.id}`, { especialidadeIds: [barba.id], opcaoIds: [] })).status, 400);
  });

  it("a atividade já escolhida sai das sugestões desta pessoa (e só dela)", async () => {
    assert.equal((await nomes("manicure")).includes("Manicure e pedicure"), false);
    assert.equal((await nomes("manicure", beto))[0], "Manicure e pedicure");
  });

  it("adicionar outra atividade preserva os serviços oferecidos já cadastrados", async () => {
    const manicure = id("manicure-e-pedicure");
    const perfil = respostaPerfilProfissionalSchema.parse((await chamar(ana, "GET", "/profissional/perfil")).corpo).perfil;
    const atividade = perfil?.atividades.find((item) => item.atividadeId === manicure);
    assert.ok(atividade);
    const servico = await chamar(ana, "POST", `/profissional/perfil/atividades/${atividade.id}/servicos`, { nome: "Pé e mão", precoCentavos: 5000, duracaoMinutos: 60 });
    assert.equal(servico.status, 201, JSON.stringify(servico.corpo));

    assert.equal((await chamar(ana, "POST", "/profissional/perfil/atividades", { servicoId: id("designer-de-sobrancelhas") })).status, 201);
    const depois = respostaPerfilProfissionalSchema.parse((await chamar(ana, "GET", "/profissional/perfil")).corpo).perfil;
    const mesma = depois?.atividades.find((item) => item.atividadeId === manicure);
    assert.deepEqual(
      mesma?.servicosOferecidos.map((oferecido) => [oferecido.nome, oferecido.precoCentavos, oferecido.duracaoMinutos]),
      [["Pé e mão", 5000, 60]],
    );
  });
});
