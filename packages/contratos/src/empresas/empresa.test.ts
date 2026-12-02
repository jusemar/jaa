import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { identidadeOperavelSchema } from "../identidades/identidade-operavel.ts";
import { atualizarEmpresaEntradaSchema, criarEmpresaEntradaSchema, empresaSchema, slugEmpresaSchema, slugsCandidatosDoNomeUsuario } from "./empresa.ts";

const uuid = "01a0a394-6225-75f2-b809-b2690993c512";

describe("slugEmpresaSchema", () => {
  it("normaliza espaços nas pontas e maiúsculas", () => {
    assert.equal(slugEmpresaSchema.parse("  Pizzaria-BH "), "pizzaria-bh");
    assert.equal(slugEmpresaSchema.parse("loja24h"), "loja24h");
  });

  it("recusa formato inválido, tamanho e reservados", () => {
    for (const slug of ["pi", "pizzaria bh", "pizzaria--bh", "-pizzaria", "pizzaria-", "pizzária", "pizza_bh", "a".repeat(61), "loja", "ADMIN", ""]) {
      assert.equal(slugEmpresaSchema.safeParse(slug).success, false, slug);
    }
  });
});

describe("criarEmpresaEntradaSchema", () => {
  it("normaliza nome, @usuario e slug; descarta proprietário/conta enviados pelo cliente", () => {
    const entrada = criarEmpresaEntradaSchema.parse({
      nome: "  Pizzaria   BH ",
      nomeUsuario: "@PizzariaBH",
      slug: "Pizzaria-BH",
      usuarioId: "outra-conta",
      proprietarioId: "outra-conta",
      papel: "proprietario",
    });
    assert.deepEqual(entrada, { nome: "Pizzaria BH", nomeUsuario: "pizzariabh", slug: "pizzaria-bh" });
  });

  it("exige nome e @usuario válidos; @usuario reservado é recusado; o slug é opcional (o servidor deriva)", () => {
    assert.equal(criarEmpresaEntradaSchema.safeParse({ nome: "", nomeUsuario: "pizzariabh", slug: "pizzaria-bh" }).success, false);
    assert.equal(criarEmpresaEntradaSchema.safeParse({ nome: "Jaa", nomeUsuario: "suporte", slug: "jaa-oficial" }).success, false);
    assert.equal(criarEmpresaEntradaSchema.safeParse({ nome: "Pizzaria", nomeUsuario: "pizzariabh" }).success, true);
    assert.equal(criarEmpresaEntradaSchema.safeParse({ nome: "Pizzaria", nomeUsuario: "pizzariabh", slug: "loja" }).success, false, "slug enviado (app antigo) continua validado");
  });

  it("slug derivado do @usuario: formato válido, nunca reservado, com variações para o caso de já existir", () => {
    assert.deepEqual(slugsCandidatosDoNomeUsuario("barbearia_top", 3), ["barbearia-top", "barbearia-top-2", "barbearia-top-3"]);
    assert.equal(slugsCandidatosDoNomeUsuario("Loja")[0], "loja-2", "reservado puro não é usado");
    assert.ok(slugsCandidatosDoNomeUsuario("a__b").every((slug) => slugEmpresaSchema.safeParse(slug).success));
    assert.ok(slugsCandidatosDoNomeUsuario("x".repeat(30)).every((slug) => slug.length <= 60));
  });
});

describe("atualizarEmpresaEntradaSchema", () => {
  it("aceita nome e/ou slug, exige ao menos um e ignora campos de autorização", () => {
    assert.deepEqual(atualizarEmpresaEntradaSchema.parse({ slug: "Nova-Pizzaria", papel: "proprietario" }), { slug: "nova-pizzaria" });
    assert.equal(atualizarEmpresaEntradaSchema.safeParse({}).success, false);
  });
});

describe("empresa e identidades operáveis", () => {
  it("empresa não aceita papel desconhecido; identidade operável é discriminada por tipo", () => {
    const empresa = { id: uuid, nome: "P", slug: "pizzaria-bh", status: "ativa", identidadeId: uuid, nomeUsuario: "pizzariabh", papel: "proprietario", tipo: null, tipoDescricao: null, capacidades: ["catalogo"], criadoEm: "2026-09-15T12:00:00.000Z", atualizadoEm: "2026-09-15T12:00:00.000Z" };
    assert.equal(empresaSchema.safeParse(empresa).success, true);
    assert.equal(empresaSchema.safeParse({ ...empresa, papel: "dono" }).success, false);
    assert.equal(identidadeOperavelSchema.safeParse({ tipo: "pessoal", identidadeId: uuid, nomeExibicao: "Junior", nomeUsuario: "junior", fotoUrl: null }).success, true);
    assert.equal(identidadeOperavelSchema.safeParse({ tipo: "empresarial", identidadeId: uuid, nomeExibicao: "P", nomeUsuario: "p", fotoUrl: null }).success, false, "empresarial exige empresa");
  });
});
