import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { capacidadesEmpresa, empresas, identidades } from "@jaa/banco/schema";
import { CAPACIDADES_SEM_TIPO, catalogoTiposEmpresaSchema, empresaSchema, ID_TIPO_EMPRESA, type CapacidadeEmpresa, type Empresa } from "@jaa/contratos";
import { and, eq } from "drizzle-orm";
import { inserirEmpresaComProprietario } from "../src/features/empresas/repositorios/repositorio-empresas.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * TIPOS DE EMPRESA × CAPACIDADES, pela API de verdade. Dona (uma conta) cria empresas de vários tipos;
 * Cliente conversa e tenta pedir. O TIPO só sugere capacidades; o que vale é a lista EFETIVA da
 * empresa, conferida no servidor em toda rota (esconder o menu não é a proteção).
 */
const PREFIXO = `tc${randomUUID().slice(0, 4)}`;
const ctx = criarAmbienteIntegracao({ telefones: ["+5531987177001", "+5531987177002"], prefixoIp: "198.18.177." });

let dona: Pessoa;
let cliente: Pessoa;
const criadas = new Map<string, Empresa>();

function corpoDe(sufixo: string, extra: Record<string, unknown> = {}) {
  return { nome: `Empresa ${sufixo}`, nomeUsuario: `${PREFIXO}_${sufixo}`.replace(/-/g, "_"), slug: `${PREFIXO}-${sufixo}`, ...extra };
}

async function criar(sufixo: string, extra: Record<string, unknown> = {}): Promise<Empresa> {
  const resposta = await ctx.api(dona, "POST", "/empresas", corpoDe(sufixo, extra));
  assert.equal(resposta.statusCode, 201, resposta.body);
  const empresa = empresaSchema.parse(resposta.json());
  criadas.set(sufixo, empresa);
  return empresa;
}

const empresa = (sufixo: string) => criadas.get(sufixo) as Empresa;
const comoEmpresa = (sufixo: string) => como(dona, empresa(sufixo).identidadeId);

async function alterar(sufixo: string, capacidade: CapacidadeEmpresa, ativa: boolean) {
  return ctx.api(dona, "PUT", `/empresas/${empresa(sufixo).id}/capacidades/${capacidade}`, { ativa });
}

async function capacidadesNoBanco(empresaId: string) {
  const linhas = await ctx.banco.select({ capacidade: capacidadesEmpresa.capacidade, origem: capacidadesEmpresa.origem }).from(capacidadesEmpresa).where(eq(capacidadesEmpresa.empresaId, empresaId));
  return new Map(linhas.map((linha) => [linha.capacidade, linha.origem]));
}

before(async () => {
  await ctx.iniciar();
  dona = await ctx.criarPessoa(0, `${PREFIXO}_dona`, "Dona Maria");
  cliente = await ctx.criarPessoa(1, `${PREFIXO}_cli`, "Cliente Caio");
});

after(async () => {
  for (const item of criadas.values()) await ctx.banco.delete(capacidadesEmpresa).where(eq(capacidadesEmpresa.empresaId, item.id));
  await ctx.encerrar();
});

describe("catálogo de tipos", () => {
  it("três segmentos, cada um com 'Outro' (com descrição) e sem Farmácia", async () => {
    const resposta = await ctx.api(dona, "GET", "/tipos-empresa");
    assert.equal(resposta.statusCode, 200, resposta.body);
    const catalogo = catalogoTiposEmpresaSchema.parse(resposta.json());
    assert.deepEqual(catalogo.segmentos.map((segmento) => segmento.segmento), ["alimentacao", "comercio", "servicos"]);
    for (const segmento of catalogo.segmentos) {
      assert.ok(segmento.tipos.some((tipo) => tipo.exigeDescricao && tipo.nome === "Outro"), segmento.segmento);
    }
    const todos = catalogo.segmentos.flatMap((segmento) => segmento.tipos);
    assert.equal(todos.length, Object.keys(ID_TIPO_EMPRESA).length);
    assert.ok(!todos.some((tipo) => /farm[aá]cia/i.test(tipo.nome)));
    const restaurante = todos.find((tipo) => tipo.id === ID_TIPO_EMPRESA.restaurante);
    assert.deepEqual(restaurante?.capacidadesPadrao, ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega"]);
  });

  it("sem sessão não lista", async () => {
    assert.equal((await ctx.api(null, "GET", "/tipos-empresa")).statusCode, 401);
  });
});

describe("criação por tipo", () => {
  it("Restaurante recebe programação semanal", async () => {
    const restaurante = await criar("rest", { tipoEmpresaId: ID_TIPO_EMPRESA.restaurante });
    assert.deepEqual(restaurante.capacidades, ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega"]);
    assert.equal(restaurante.tipo?.codigo, "restaurante");
    assert.equal(restaurante.tipo?.segmento, "alimentacao");
  });

  it("Pizzaria e Hamburgueria NÃO recebem programação semanal (mas têm adicionais)", async () => {
    for (const [sufixo, tipo] of [["pizza", ID_TIPO_EMPRESA.pizzaria], ["burger", ID_TIPO_EMPRESA.hamburgueria]] as const) {
      const criada = await criar(sufixo, { tipoEmpresaId: tipo });
      assert.deepEqual(criada.capacidades, ["catalogo", "pedidos", "opcoes_produto", "entrega"], sufixo);
    }
  });

  it("Distribuidora e Casa de ração: catálogo, pedidos e entrega", async () => {
    assert.deepEqual((await criar("bebidas", { tipoEmpresaId: ID_TIPO_EMPRESA["distribuidora-de-bebidas"] })).capacidades, ["catalogo", "pedidos", "entrega"]);
    assert.deepEqual((await criar("racao", { tipoEmpresaId: ID_TIPO_EMPRESA.agropecuaria })).capacidades, ["catalogo", "pedidos", "entrega"]);
  });

  it("Salão: agenda e equipe, sem catálogo nem pedidos", async () => {
    const salao = await criar("salao", { tipoEmpresaId: ID_TIPO_EMPRESA["salao-de-beleza"] });
    assert.deepEqual(salao.capacidades, ["agenda", "equipe"]);
  });

  it("Pet shop HÍBRIDO: comércio + agenda (a extra é 'manual', as do tipo 'padrao')", async () => {
    const pet = await criar("pet", { tipoEmpresaId: ID_TIPO_EMPRESA["pet-shop"], capacidadesExtras: ["agenda"] });
    assert.deepEqual(pet.capacidades, ["catalogo", "pedidos", "entrega", "agenda"]);
    const origens = await capacidadesNoBanco(pet.id);
    assert.equal(origens.get("agenda"), "manual");
    assert.equal(origens.get("catalogo"), "padrao");
  });

  it("extra com dependência entra com o que ela exige (Salão que também vende)", async () => {
    const salao = await criar("salao2", { tipoEmpresaId: ID_TIPO_EMPRESA.barbearia, capacidadesExtras: ["pedidos"] });
    assert.deepEqual(salao.capacidades, ["catalogo", "pedidos", "entrega", "agenda", "equipe"]);
  });

  it("'Outro' exige descrição curta, guardada na empresa (não vira tipo novo)", async () => {
    const semDescricao = await ctx.api(dona, "POST", "/empresas", corpoDe("outro", { tipoEmpresaId: ID_TIPO_EMPRESA["outro-comercio"] }));
    assert.equal(semDescricao.statusCode, 400);
    assert.equal(semDescricao.json().codigo, "DADOS_INVALIDOS");
    const outro = await criar("outro", { tipoEmpresaId: ID_TIPO_EMPRESA["outro-comercio"], tipoDescricao: "  Loja de   bicicletas " });
    assert.equal(outro.tipoDescricao, "Loja de bicicletas");
    assert.equal(outro.tipo?.nome, "Outro");
    // Em tipo comum a descrição é descartada.
    const comum = await criar("comum", { tipoEmpresaId: ID_TIPO_EMPRESA.mercado, tipoDescricao: "ignorado" });
    assert.equal(comum.tipoDescricao, null);
  });

  it("tipo inexistente é recusado e nada é criado", async () => {
    const resposta = await ctx.api(dona, "POST", "/empresas", corpoDe("fantasma", { tipoEmpresaId: randomUUID() }));
    assert.equal(resposta.statusCode, 400);
    assert.equal(resposta.json().codigo, "TIPO_EMPRESA_NAO_ENCONTRADO");
    const [sobra] = await ctx.banco.select({ id: empresas.id }).from(empresas).where(eq(empresas.slug, `${PREFIXO}-fantasma`));
    assert.equal(sobra, undefined);
  });

  it("SEM tipo (cliente antigo, ex.: APK 0.7.0): tudo o que toda empresa sempre teve", async () => {
    const antiga = await criar("semtipo");
    assert.equal(antiga.tipo, null);
    assert.deepEqual(antiga.capacidades, [...CAPACIDADES_SEM_TIPO]);
  });

  it("as capacidades chegam ao contexto da conta (navegação do Web/Mobile)", async () => {
    const resposta = await ctx.api(dona, "GET", "/identidades/operaveis");
    assert.equal(resposta.statusCode, 200, resposta.body);
    const salao = (resposta.json().identidades as { identidadeId: string; empresa?: { capacidades: string[]; segmento: string | null } }[]).find((item) => item.identidadeId === empresa("salao").identidadeId);
    assert.deepEqual(salao?.empresa, { ...salao?.empresa, capacidades: ["agenda", "equipe"], segmento: "servicos" });
  });
});

describe("o servidor confere a capacidade (esconder o menu não é a proteção)", () => {
  it("Salão (proprietária!) não alcança produtos, pedidos nem logística", async () => {
    const id = empresa("salao").id;
    assert.equal((await ctx.api(dona, "GET", `/empresas/${id}/produtos`)).statusCode, 404);
    assert.equal((await ctx.api(dona, "POST", `/empresas/${id}/produtos`, { nome: "Shampoo", precoCentavos: 1000 })).statusCode, 404);
    assert.equal((await ctx.api(dona, "GET", `/empresas/${id}/pedidos`)).statusCode, 404);
    assert.equal((await ctx.api(dona, "GET", `/empresas/${id}/zonas`)).statusCode, 404);
    assert.equal((await ctx.api(dona, "GET", `/empresas/${id}/entregadores`)).statusCode, 404);
    // O que não depende de capacidade continua: ver e editar a empresa.
    assert.equal((await ctx.api(dona, "GET", `/empresas/${id}`)).statusCode, 200);
    assert.equal((await ctx.api(dona, "PATCH", `/empresas/${id}`, { nome: "Salão da Maria" })).statusCode, 200);
  });

  it("Salão usa a agenda; Pizzaria, agindo como empresa, recebe RECURSO_NAO_HABILITADO", async () => {
    const salao = await ctx.api(comoEmpresa("salao"), "POST", "/agenda/ativar");
    assert.equal(salao.statusCode, 200, salao.body);
    for (const [metodo, caminho] of [["GET", "/agenda"], ["POST", "/agenda/ativar"], ["GET", "/agenda/dia"], ["GET", "/agenda/agendamentos"]] as const) {
      const pizzaria = await ctx.api(comoEmpresa("pizza"), metodo, caminho);
      assert.equal(pizzaria.statusCode, 403, `${metodo} ${caminho}`);
      assert.equal(pizzaria.json().codigo, "RECURSO_NAO_HABILITADO");
    }
    // A pessoa (sem capacidades de empresa) continua com a agenda dela.
    assert.equal((await ctx.api(dona, "GET", "/agenda")).statusCode, 200);
    // E o lado CLIENTE de agendamentos não é afetado.
    assert.equal((await ctx.api(comoEmpresa("pizza"), "GET", "/agendamentos")).statusCode, 200);
  });

  it("Restaurante monta a programação semanal; Pizzaria tem grupos, mas não a programação", async () => {
    const ids: Record<string, { produto: string; grupo: string }> = {};
    for (const sufixo of ["rest", "pizza"]) {
      const produto = await ctx.api(dona, "POST", `/empresas/${empresa(sufixo).id}/produtos`, { nome: "Prato", precoCentavos: 2500 });
      assert.equal(produto.statusCode, 201, produto.body);
      const grupo = await ctx.api(dona, "POST", `/empresas/${empresa(sufixo).id}/produtos/${produto.json().id}/grupos-opcoes`, { nome: "Acompanhamentos", minimo: 0, maximo: 2 });
      assert.equal(grupo.statusCode, 201, grupo.body);
      ids[sufixo] = { produto: produto.json().id, grupo: (grupo.json() as { grupos: { id: string }[] }).grupos.at(-1)?.id ?? "" };
    }
    const caminho = (sufixo: string) => `/empresas/${empresa(sufixo).id}/produtos/${ids[sufixo]?.produto}/grupos-opcoes/${ids[sufixo]?.grupo}/programacao`;
    const ligada = await ctx.api(dona, "PUT", caminho("rest"), { programacaoSemanal: true });
    assert.equal(ligada.statusCode, 200, ligada.body);
    assert.equal((await ctx.api(dona, "GET", caminho("pizza"))).statusCode, 404);
    assert.equal((await ctx.api(dona, "PUT", caminho("pizza"), { programacaoSemanal: true })).statusCode, 404);
  });

  it("empresa sem `pedidos` não recebe pedido, mesmo com o cliente chamando a API direto", async () => {
    // Empresa só VITRINE: catálogo sem pedidos (Salão que liga só o catálogo).
    assert.equal((await alterar("salao", "catalogo", true)).statusCode, 200);
    const produto = await ctx.api(dona, "POST", `/empresas/${empresa("salao").id}/produtos`, { nome: "Kit", precoCentavos: 5000 });
    assert.equal(produto.statusCode, 201, produto.body);
    const conversaId = await ctx.abrirConversa(cliente, empresa("salao").nomeUsuario);
    const enderecoId = await ctx.criarEnderecoConfirmado(cliente);
    const resposta = await ctx.api(cliente, "POST", "/pedidos", {
      idCliente: randomUUID(),
      empresaIdentidadeId: empresa("salao").identidadeId,
      conversaId,
      enderecoId,
      itens: [{ produtoId: produto.json().id, quantidade: 1 }],
      pagamento: { forma: "cartao" },
    });
    assert.equal(resposta.statusCode, 409, resposta.body);
    assert.equal(resposta.json().codigo, "RECURSO_NAO_HABILITADO");
  });
});

describe("dependências e uso", () => {
  it("ligar uma capacidade traz o que ela exige; equipe traz a agenda", async () => {
    const resposta = await alterar("bebidas", "equipe", true);
    assert.equal(resposta.statusCode, 200, resposta.body);
    assert.deepEqual(resposta.json().capacidades, ["catalogo", "pedidos", "entrega", "agenda", "equipe"]);
    const programacao = await alterar("pizza", "programacao_semanal", true);
    assert.deepEqual(programacao.json().capacidades, ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega"]);
  });

  it("desligar o que outra capacidade exige é recusado, sem mudar nada", async () => {
    const antes = empresa("racao").capacidades;
    const resposta = await alterar("racao", "catalogo", false);
    assert.equal(resposta.statusCode, 409);
    assert.equal(resposta.json().codigo, "CAPACIDADE_COM_DEPENDENTES");
    assert.match(resposta.json().mensagem, /Pedidos/);
    assert.deepEqual([...(await capacidadesNoBanco(empresa("racao").id)).keys()].sort(), [...antes].sort());
  });

  it("pedidos e entrega desligam JUNTOS (pedido hoje exige entrega)", async () => {
    const resposta = await alterar("racao", "pedidos", false);
    assert.equal(resposta.statusCode, 200, resposta.body);
    assert.deepEqual(resposta.json().capacidades, ["catalogo"]);
    assert.deepEqual((await alterar("racao", "entrega", true)).json().capacidades, ["catalogo", "pedidos", "entrega"]);
  });

  it("recurso EM USO não é desligado: produto à venda e agenda ativa", async () => {
    const catalogo = await alterar("salao", "catalogo", false);
    assert.equal(catalogo.statusCode, 409);
    assert.equal(catalogo.json().codigo, "CAPACIDADE_EM_USO");
    const agenda = await alterar("salao", "equipe", false);
    assert.equal(agenda.statusCode, 200, agenda.body);
    const comAgendaAtiva = await alterar("salao", "agenda", false);
    assert.equal(comAgendaAtiva.statusCode, 409);
    assert.equal(comAgendaAtiva.json().codigo, "CAPACIDADE_EM_USO");
  });

  it("o banco recusa capacidades incoerentes mesmo fora da API", async () => {
    await assert.rejects(
      ctx.banco.delete(capacidadesEmpresa).where(and(eq(capacidadesEmpresa.empresaId, empresa("bebidas").id), eq(capacidadesEmpresa.capacidade, "catalogo"))),
      (erro: unknown) => JSON.stringify(erro).includes("capacidades_empresa_dependencias") || String((erro as Error).cause ?? erro).includes("capacidades incoerentes"),
    );
  });

  it("só quem pode editar a empresa altera tipo e capacidades", async () => {
    const id = empresa("pet").id;
    assert.equal((await ctx.api(cliente, "PUT", `/empresas/${id}/capacidades/agenda`, { ativa: false })).statusCode, 404);
    assert.equal((await ctx.api(cliente, "PUT", `/empresas/${id}/tipo`, { tipoEmpresaId: ID_TIPO_EMPRESA.mercado })).statusCode, 404);
  });
});

describe("trocar o tipo nunca remove capacidade", () => {
  it("Pizzaria → Restaurante acrescenta a programação semanal", async () => {
    const resposta = await ctx.api(dona, "PUT", `/empresas/${empresa("burger").id}/tipo`, { tipoEmpresaId: ID_TIPO_EMPRESA.restaurante });
    assert.equal(resposta.statusCode, 200, resposta.body);
    assert.equal(resposta.json().tipo.codigo, "restaurante");
    assert.deepEqual(resposta.json().capacidades, ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega"]);
  });

  it("Restaurante → Salão mantém catálogo, pedidos e entrega e acrescenta agenda/equipe", async () => {
    const resposta = await ctx.api(dona, "PUT", `/empresas/${empresa("rest").id}/tipo`, { tipoEmpresaId: ID_TIPO_EMPRESA["salao-de-beleza"] });
    assert.equal(resposta.statusCode, 200, resposta.body);
    assert.deepEqual(resposta.json().capacidades, ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega", "agenda", "equipe"]);
  });

  it("para 'Outro' a descrição é exigida também na troca", async () => {
    const resposta = await ctx.api(dona, "PUT", `/empresas/${empresa("semtipo").id}/tipo`, { tipoEmpresaId: ID_TIPO_EMPRESA["outro-servicos"] });
    assert.equal(resposta.statusCode, 400);
    const certo = await ctx.api(dona, "PUT", `/empresas/${empresa("semtipo").id}/tipo`, { tipoEmpresaId: ID_TIPO_EMPRESA["outro-servicos"], tipoDescricao: "Aulas de violão" });
    assert.equal(certo.statusCode, 200, certo.body);
    // Empresa antiga que escolhe o tipo continua com TUDO o que tinha.
    assert.deepEqual(certo.json().capacidades, [...CAPACIDADES_SEM_TIPO]);
  });
});

describe("empresa anterior aos tipos (backfill / repositório)", () => {
  it("criada sem lista explícita continua com produtos, pedidos, logística e agenda", async () => {
    const [conta] = await ctx.banco.select({ usuarioId: identidades.usuarioId }).from(identidades).where(eq(identidades.id, dona.identidadeId));
    assert.ok(conta?.usuarioId);
    const empresaId = await inserirEmpresaComProprietario(ctx.banco, { usuarioId: conta.usuarioId, nome: "Antiga", nomeUsuario: `${PREFIXO}_antiga`, slug: `${PREFIXO}-antiga` });
    const lida = await ctx.api(dona, "GET", `/empresas/${empresaId}`);
    criadas.set("antiga", lida.json());
    assert.deepEqual(lida.json().capacidades, [...CAPACIDADES_SEM_TIPO]);
    assert.equal(lida.json().tipo, null);
    assert.equal((await ctx.api(dona, "GET", `/empresas/${empresaId}/produtos`)).statusCode, 200);
    assert.equal((await ctx.api(dona, "GET", `/empresas/${empresaId}/pedidos`)).statusCode, 200);
    assert.equal((await ctx.api(dona, "GET", `/empresas/${empresaId}/zonas`)).statusCode, 200);
  });
});
