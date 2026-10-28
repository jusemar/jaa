import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { capacidadesDaEmpresaOperavel, segmentoDaEmpresaOperavel } from "../identidades/identidade-operavel.ts";
import { criarEmpresaEntradaSchema } from "./empresa.ts";
import {
  CAPACIDADES_EMPRESA,
  CAPACIDADES_SEM_TIPO,
  capacidadesNaCriacao,
  comDependencias,
  DEPENDENCIAS_CAPACIDADE,
  dependenciasFaltando,
  grupoDaCapacidade,
  ID_TIPO_EMPRESA,
  planejarDesativacao,
  ROTULO_CAPACIDADE,
  rotuloDoCatalogo,
  tipoDescricaoSchema,
} from "./tipos-empresa.ts";

describe("dependências das capacidades", () => {
  it("cada capacidade traz o que exige, transitivamente", () => {
    assert.deepEqual(comDependencias(["programacao_semanal"]), ["catalogo", "opcoes_produto", "programacao_semanal"]);
    assert.deepEqual(comDependencias(["equipe"]), ["agenda", "equipe"]);
    // pedidos ⇄ entrega (pedido hoje exige entrega): um traz o outro.
    assert.deepEqual(comDependencias(["pedidos"]), ["catalogo", "pedidos", "entrega"]);
    assert.deepEqual(comDependencias(["entrega"]), ["catalogo", "pedidos", "entrega"]);
  });

  it("o fechamento é sempre coerente, para qualquer combinação", () => {
    for (let mascara = 0; mascara < 1 << CAPACIDADES_EMPRESA.length; mascara += 1) {
      const escolha = CAPACIDADES_EMPRESA.filter((_, posicao) => mascara & (1 << posicao));
      assert.deepEqual(dependenciasFaltando(comDependencias(escolha)), [], escolha.join(","));
    }
  });

  it("nenhuma capacidade futura (retirada, estoque, comissão) existe ainda", () => {
    assert.deepEqual([...CAPACIDADES_EMPRESA], ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega", "agenda", "equipe"]);
    assert.ok(Object.values(DEPENDENCIAS_CAPACIDADE).flat().every((dependencia) => CAPACIDADES_EMPRESA.includes(dependencia)));
  });

  it("grupos: pedidos e entrega andam juntos; o resto é sozinho", () => {
    assert.deepEqual(grupoDaCapacidade("pedidos"), ["pedidos", "entrega"]);
    assert.deepEqual(grupoDaCapacidade("entrega"), ["pedidos", "entrega"]);
    assert.deepEqual(grupoDaCapacidade("catalogo"), ["catalogo"]);
    assert.deepEqual(grupoDaCapacidade("agenda"), ["agenda"]);
  });

  it("desativar não deixa órfãos", () => {
    const restaurante = comDependencias(["programacao_semanal", "pedidos"]);
    // Só os que dependem DIRETAMENTE (é o que a pessoa desliga primeiro).
    assert.deepEqual(planejarDesativacao(restaurante, "catalogo").bloqueadaPor, ["pedidos", "opcoes_produto"]);
    assert.deepEqual(planejarDesativacao(restaurante, "opcoes_produto").bloqueadaPor, ["programacao_semanal"]);
    assert.deepEqual(planejarDesativacao(restaurante, "programacao_semanal"), { saem: ["programacao_semanal"], bloqueadaPor: [] });
    assert.deepEqual(planejarDesativacao(restaurante, "entrega"), { saem: ["pedidos", "entrega"], bloqueadaPor: [] });
    assert.deepEqual(planejarDesativacao(["agenda", "equipe"], "agenda").bloqueadaPor, ["equipe"]);
  });
});

describe("criação", () => {
  it("sem tipo = tudo o que toda empresa sempre teve (sem equipe)", () => {
    assert.deepEqual(capacidadesNaCriacao(null), [...CAPACIDADES_SEM_TIPO]);
    assert.ok(!CAPACIDADES_SEM_TIPO.includes("equipe"));
  });

  it("padrão + extras híbridas, fechadas pelas dependências", () => {
    assert.deepEqual(capacidadesNaCriacao(["catalogo", "pedidos", "entrega"], ["agenda"]), ["catalogo", "pedidos", "entrega", "agenda"]);
    assert.deepEqual(capacidadesNaCriacao(["agenda", "equipe"], ["pedidos"]), ["catalogo", "pedidos", "entrega", "agenda", "equipe"]);
  });

  it("tipo é opcional na entrada (compatibilidade); 'Outro' tem descrição curta e normalizada", () => {
    assert.equal(criarEmpresaEntradaSchema.safeParse({ nome: "X", nomeUsuario: "empresa_x", slug: "empresa-x" }).success, true);
    assert.equal(criarEmpresaEntradaSchema.safeParse({ nome: "X", nomeUsuario: "empresa_x", slug: "empresa-x", tipoEmpresaId: ID_TIPO_EMPRESA.pizzaria, capacidadesExtras: ["retirada"] }).success, false);
    assert.equal(tipoDescricaoSchema.parse("  Aulas   de violão "), "Aulas de violão");
    assert.equal(tipoDescricaoSchema.safeParse("ab").success, false);
    assert.equal(tipoDescricaoSchema.safeParse("x".repeat(61)).success, false);
  });

  it("vocabulário: alimentação diz Cardápio; o resto, Produtos (mesma capacidade)", () => {
    assert.equal(rotuloDoCatalogo("alimentacao"), "Cardápio");
    assert.equal(rotuloDoCatalogo("comercio"), "Produtos");
    assert.equal(rotuloDoCatalogo(null), "Produtos");
    assert.ok(Object.values(ROTULO_CAPACIDADE).every((rotulo) => !rotulo.includes("_")));
  });
});

describe("leitura tolerante no cliente", () => {
  it("capacidade desconhecida é ignorada; sem lista, vale o que sempre existiu", () => {
    assert.deepEqual(capacidadesDaEmpresaOperavel({ capacidades: ["catalogo", "retirada"] }), ["catalogo"]);
    assert.deepEqual(capacidadesDaEmpresaOperavel({}), [...CAPACIDADES_SEM_TIPO]);
    assert.equal(segmentoDaEmpresaOperavel({ segmento: "futuro" }), null);
    assert.equal(segmentoDaEmpresaOperavel({ segmento: "servicos" }), "servicos");
  });
});
