import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { capacidadesDaEmpresaOperavel, segmentoDaEmpresaOperavel } from "../identidades/identidade-operavel.ts";
import { criarEmpresaEntradaSchema } from "./empresa.ts";
import {
  CAPACIDADES_COM_TELA,
  DESCRICAO_CAPACIDADE,
  descricaoCapacidade,
  organizarRecursos,
  rotuloCapacidade,
  CAPACIDADES_EMPRESA,
  CAPACIDADES_SEM_TIPO,
  capacidadesNaCriacao,
  comDependencias,
  DEPENDENCIAS_CAPACIDADE,
  dependenciasFaltando,
  modalidadesDaEmpresa,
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
    // pedidos sem modalidade ganha a entrega (o padrão de sempre); cada modalidade traz pedidos.
    assert.deepEqual(comDependencias(["pedidos"]), ["catalogo", "pedidos", "entrega"]);
    assert.deepEqual(comDependencias(["entrega"]), ["catalogo", "pedidos", "entrega"]);
    // Retirada é independente da entrega: sozinha, não traz entrega nenhuma.
    assert.deepEqual(comDependencias(["retirada"]), ["catalogo", "pedidos", "retirada"]);
  });

  it("o fechamento é sempre coerente, para qualquer combinação", () => {
    for (let mascara = 0; mascara < 1 << CAPACIDADES_EMPRESA.length; mascara += 1) {
      const escolha = CAPACIDADES_EMPRESA.filter((_, posicao) => mascara & (1 << posicao));
      assert.deepEqual(dependenciasFaltando(comDependencias(escolha)), [], escolha.join(","));
    }
  });

  it("nenhuma capacidade futura (estoque, comissão) existe ainda; retirada passou a existir", () => {
    assert.deepEqual([...CAPACIDADES_EMPRESA], ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega", "retirada", "compra_rapida", "agenda", "equipe"]);
    assert.ok(Object.values(DEPENDENCIAS_CAPACIDADE).flat().every((dependencia) => CAPACIDADES_EMPRESA.includes(dependencia)));
  });

  it("pedidos exige ao menos uma modalidade; as duas convivem", () => {
    assert.deepEqual(dependenciasFaltando(["catalogo", "pedidos"]), ["entrega"]);
    assert.deepEqual(dependenciasFaltando(["catalogo", "pedidos", "retirada"]), []);
    assert.deepEqual(modalidadesDaEmpresa(["catalogo", "pedidos", "entrega", "retirada"]), ["entrega", "retirada"]);
    assert.deepEqual(modalidadesDaEmpresa(["catalogo", "pedidos", "retirada"]), ["retirada"]);
    // Sem pedidos, nenhuma modalidade vale (nem que a linha exista).
    assert.deepEqual(modalidadesDaEmpresa(["catalogo"]), []);
  });

  it("desligar uma modalidade com a outra ligada sai só ela; a última leva os pedidos junto", () => {
    const ambas = comDependencias(["entrega", "retirada"]);
    assert.deepEqual(planejarDesativacao(ambas, "entrega"), { saem: ["entrega"], bloqueadaPor: [] });
    assert.deepEqual(planejarDesativacao(ambas, "retirada"), { saem: ["retirada"], bloqueadaPor: [] });
    assert.deepEqual(planejarDesativacao(["catalogo", "pedidos", "retirada"], "retirada"), { saem: ["pedidos", "retirada"], bloqueadaPor: [] });
    assert.deepEqual(planejarDesativacao(ambas, "pedidos"), { saem: ["pedidos", "entrega", "retirada"], bloqueadaPor: [] });
  });

  it("Compra Rápida é canal próprio: não depende da retirada e sustenta os pedidos sozinha", () => {
    assert.deepEqual(DEPENDENCIAS_CAPACIDADE.compra_rapida, ["pedidos"]);
    // Ligada sozinha: catálogo e pedidos, sem entrega nem retirada (venda só pelo balcão).
    assert.deepEqual(comDependencias(["compra_rapida"]), ["catalogo", "pedidos", "compra_rapida"]);
    assert.deepEqual(dependenciasFaltando(["catalogo", "pedidos", "compra_rapida"]), []);
    // A conversa não ganha modalidade por causa dela.
    assert.deepEqual(modalidadesDaEmpresa(["catalogo", "pedidos", "compra_rapida"]), []);
    // Combinada: desligar a retirada ou a entrega deixa os pedidos (a Compra Rápida continua).
    const combinada = comDependencias(["entrega", "retirada", "compra_rapida"]);
    assert.deepEqual(planejarDesativacao(combinada, "retirada"), { saem: ["retirada"], bloqueadaPor: [] });
    assert.deepEqual(planejarDesativacao(["catalogo", "pedidos", "retirada", "compra_rapida"], "retirada"), { saem: ["retirada"], bloqueadaPor: [] });
    // Último canal leva os pedidos; desligar pedidos leva todos os canais.
    assert.deepEqual(planejarDesativacao(["catalogo", "pedidos", "compra_rapida"], "compra_rapida"), { saem: ["pedidos", "compra_rapida"], bloqueadaPor: [] });
    assert.deepEqual(planejarDesativacao(combinada, "pedidos"), { saem: ["pedidos", "entrega", "retirada", "compra_rapida"], bloqueadaPor: [] });
  });

  it("nenhum tipo de empresa traz a Compra Rápida: ela nasce desligada", () => {
    assert.ok(!Object.keys(ID_TIPO_EMPRESA).some((codigo) => codigo.includes("compra")));
  });

  it("Compra Rápida: principal em Alimentação e Comércio; em Serviços, opcional e só com catálogo", () => {
    assert.ok(organizarRecursos([], "alimentacao").principais.includes("compra_rapida"));
    assert.ok(organizarRecursos([], "comercio").principais.includes("compra_rapida"));
    const servicos = organizarRecursos(["agenda"], "servicos");
    assert.ok(!servicos.principais.includes("compra_rapida") && !servicos.outros.includes("compra_rapida"));
    const servicosComProdutos = organizarRecursos(["agenda", "catalogo"], "servicos");
    assert.ok(servicosComProdutos.outros.includes("compra_rapida"));
    assert.ok(organizarRecursos(["agenda", "catalogo", "pedidos", "compra_rapida"], "servicos").principais.includes("compra_rapida"));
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

  it("'Como o cliente recebe?' troca a entrega padrão pelo que foi marcado", () => {
    const pizzaria = ["catalogo", "pedidos", "opcoes_produto", "entrega"] as const;
    assert.deepEqual(capacidadesNaCriacao(pizzaria, [], ["entrega", "retirada"]), ["catalogo", "pedidos", "opcoes_produto", "entrega", "retirada"]);
    assert.deepEqual(capacidadesNaCriacao(pizzaria, [], ["retirada"]), ["catalogo", "pedidos", "opcoes_produto", "retirada"]);
    // Sem pedidos (Salão), a escolha não se aplica.
    assert.deepEqual(capacidadesNaCriacao(["agenda", "equipe"], [], ["retirada"]), ["agenda", "equipe"]);
    // Os tipos não trazem retirada por padrão, e as empresas antigas também não.
    assert.ok(!CAPACIDADES_SEM_TIPO.includes("retirada"));
  });

  it("padrão + extras híbridas, fechadas pelas dependências", () => {
    assert.deepEqual(capacidadesNaCriacao(["catalogo", "pedidos", "entrega"], ["agenda"]), ["catalogo", "pedidos", "entrega", "agenda"]);
    assert.deepEqual(capacidadesNaCriacao(["agenda", "equipe"], ["pedidos"]), ["catalogo", "pedidos", "entrega", "agenda", "equipe"]);
  });

  it("tipo é opcional na entrada (compatibilidade); 'Outro' tem descrição curta e normalizada", () => {
    assert.equal(criarEmpresaEntradaSchema.safeParse({ nome: "X", nomeUsuario: "empresa_x", slug: "empresa-x" }).success, true);
    assert.equal(criarEmpresaEntradaSchema.safeParse({ nome: "X", nomeUsuario: "empresa_x", slug: "empresa-x", tipoEmpresaId: ID_TIPO_EMPRESA.pizzaria, capacidadesExtras: ["estoque"] }).success, false);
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
    assert.deepEqual(capacidadesDaEmpresaOperavel({ capacidades: ["catalogo", "estoque"] }), ["catalogo"]);
    assert.deepEqual(capacidadesDaEmpresaOperavel({}), [...CAPACIDADES_SEM_TIPO]);
    assert.equal(segmentoDaEmpresaOperavel({ segmento: "futuro" }), null);
    assert.equal(segmentoDaEmpresaOperavel({ segmento: "servicos" }), "servicos");
  });
});

describe("recursos conforme o tipo (só apresentação)", () => {
  it("serviços priorizam agenda e equipe; alimentação, cardápio, pedidos e entrega; ligados aparecem sempre", () => {
    assert.deepEqual(organizarRecursos(["agenda", "equipe"], "servicos"), { principais: ["agenda", "equipe"], outros: ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega", "retirada"] });
    assert.ok(organizarRecursos(["agenda", "catalogo"], "servicos").principais.includes("catalogo"), "barbearia que vende produtos: o recurso ligado continua à vista");
    assert.deepEqual(organizarRecursos(["catalogo", "pedidos", "entrega"], "alimentacao").outros, ["agenda", "equipe"]);
    assert.deepEqual(organizarRecursos([], null).outros, [], "sem tipo: tudo à vista");
  });

  it("textos sem comida fora da alimentação; equipe não está mais 'em breve' e tem chave na tela", () => {
    for (const capacidade of CAPACIDADES_COM_TELA) {
      assert.ok(!/prato|sabor|card[aá]pio|comida/i.test(descricaoCapacidade(capacidade, "servicos")), capacidade);
      assert.ok(!/card[aá]pio/i.test(rotuloCapacidade(capacidade, "servicos")), capacidade);
    }
    assert.equal(rotuloCapacidade("catalogo", "alimentacao"), "Produtos / cardápio");
    assert.ok(CAPACIDADES_COM_TELA.includes("equipe"));
    assert.ok(Object.values(DESCRICAO_CAPACIDADE).every((texto) => !/em breve/i.test(texto)));
  });
});

