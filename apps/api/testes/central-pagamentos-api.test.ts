import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { alteracoesRecebimentoPix, ativacoesProvedorPagamento, capacidadesEmpresa, eventosProvedorPagamento, recebimentosPixEmpresa } from "@jaa/banco/schema";
import { ID_TIPO_EMPRESA, ativacaoProvedorSchema, centralPagamentosSchema, empresaSchema, type Empresa } from "@jaa/contratos";
import { eq } from "drizzle-orm";
import { criarPixDireto } from "../src/features/pix/lib/pix-direto-banco.js";
import { pixDiretoIndisponivel, somenteParaEmpresas, type PixDireto } from "../src/features/pedidos/lib/pix-direto.js";
import { comAtivacaoDaCentral } from "../src/features/pagamentos/provedores/pix-direto/ativacao-pix-direto.js";
import { criarProvedorPixDireto } from "../src/features/pagamentos/provedores/pix-direto/provedor-pix-direto.js";
import { criarRegistroProvedoresPagamento } from "../src/features/pagamentos/registro-provedores.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * CENTRAL DE PAGAMENTOS (E1), pela API real no banco descartável: só provedor IMPLEMENTADO e DISPONÍVEL
 * para a empresa aparece; a situação da conexão acompanha o cadastro do Pix direto (que não muda); a
 * liberação gradual de sempre continua valendo; quem não é da empresa recebe 404; nada interno vaza.
 */
const PREFIXO = `cp${randomUUID().slice(0, 4)}`;
const CPF = "52998224725";
let atual: PixDireto = pixDiretoIndisponivel;
const pixDireto: PixDireto = {
  empresaRecebe: (empresaId) => atual.empresaRecebe(empresaId),
  cobranca: (pedido) => atual.cobranca(pedido),
  liberadoPara: (empresaId) => atual.liberadoPara(empresaId),
};
const ctx = criarAmbienteIntegracao({ telefones: ["+5531987260001", "+5531987260002"], prefixoIp: "198.18.253.", pixDireto });

let dona: Pessoa;
let estranho: Pessoa;
let comCompraRapida: Empresa;
let semCompraRapida: Empresa;

const central = async (quem: Pessoa, empresa: Empresa) => {
  const resposta = await ctx.api(quem, "GET", `/empresas/${empresa.id}/pagamentos/provedores`);
  return { status: resposta.statusCode, corpo: resposta.body, json: () => centralPagamentosSchema.parse(resposta.json()) };
};

before(async () => {
  await ctx.iniciar();
  dona = await ctx.criarPessoa(0, `${PREFIXO}_dona`, "Dona");
  estranho = await ctx.criarPessoa(1, `${PREFIXO}_outro`, "Outra conta");
  const criar = async (nome: string, sufixo: string) => {
    const criada = await ctx.api(dona, "POST", "/empresas", { nome, nomeUsuario: `${PREFIXO}_${sufixo}`, slug: `${PREFIXO}-${sufixo}`, tipoEmpresaId: ID_TIPO_EMPRESA.lanchonete });
    assert.equal(criada.statusCode, 201, criada.body);
    return empresaSchema.parse(criada.json());
  };
  comCompraRapida = await criar("Lanchonete Central", "com");
  semCompraRapida = await criar("Lanchonete Sem", "sem");
  assert.equal((await ctx.api(dona, "PUT", `/empresas/${comCompraRapida.id}/capacidades/compra_rapida`, { ativa: true })).statusCode, 200);
  atual = somenteParaEmpresas(criarPixDireto(ctx.banco), [comCompraRapida.id]);
});

after(async () => {
  for (const empresa of [comCompraRapida, semCompraRapida]) {
    if (!empresa) continue;
    await ctx.banco.delete(eventosProvedorPagamento).where(eq(eventosProvedorPagamento.empresaId, empresa.id));
    await ctx.banco.delete(ativacoesProvedorPagamento).where(eq(ativacoesProvedorPagamento.empresaId, empresa.id));
    await ctx.banco.delete(alteracoesRecebimentoPix).where(eq(alteracoesRecebimentoPix.empresaId, empresa.id));
    await ctx.banco.delete(recebimentosPixEmpresa).where(eq(recebimentosPixEmpresa.empresaId, empresa.id));
    await ctx.banco.delete(capacidadesEmpresa).where(eq(capacidadesEmpresa.empresaId, empresa.id));
  }
  await ctx.encerrar();
});

describe("Central de Pagamentos: só o implementado e disponível", () => {
  it("com a Compra Rápida: só o Pix direto, ainda não configurado, já liberado para esta empresa", async () => {
    const resposta = await central(dona, comCompraRapida);
    assert.equal(resposta.status, 200, resposta.corpo);
    const { provedores } = resposta.json();
    assert.deepEqual(
      provedores.map((provedor) => provedor.id),
      ["pix_direto"],
    );
    const [pix] = provedores;
    assert.equal(pix?.tipoConexao, "chave_pix");
    assert.deepEqual(pix?.capacidades, ["pix", "qr_code", "copia_e_cola", "confirmacao_manual"]);
    assert.deepEqual(pix?.conexao, { situacao: "nao_configurada", atualizadaEm: null, modoTeste: null });
    assert.equal(pix?.liberadoParaUso, true);
    // Sem nunca ter mexido na Central: ativo (o Pix direto já funcionava antes dela), com o próximo passo.
    assert.equal(pix?.ativo, true);
    assert.ok(pix?.aviso?.includes("Cadastre a chave"));
  });

  it("cadastrar a chave (rota de sempre) deixa o Pix direto configurado, sem a chave sair pela Central", async () => {
    const cadastro = await ctx.api(dona, "PUT", `/empresas/${comCompraRapida.id}/recebimento-pix`, { tipoChave: "cpf", chave: CPF, nomeRecebedor: "Lanchonete Central", cidade: "Belo Horizonte" });
    assert.equal(cadastro.statusCode, 200, cadastro.body);
    const resposta = await central(dona, comCompraRapida);
    const [pix] = resposta.json().provedores;
    assert.equal(pix?.conexao.situacao, "configurada");
    assert.equal(pix?.conexao.atualizadaEm, cadastro.json().atualizadoEm);
    assert.equal(pix?.aviso, null);
    assert.ok(!resposta.corpo.includes(CPF));
  });

  it("sem a aplicação do Mercado Pago configurada no servidor, ele não existe na Central", async () => {
    const { provedores } = (await central(dona, comCompraRapida)).json();
    assert.ok(!provedores.some((provedor) => provedor.id === "mercado_pago"));
    const conectar = await ctx.api(dona, "POST", `/empresas/${comCompraRapida.id}/pagamentos/provedores/mercado_pago/conexao`);
    assert.equal(conectar.statusCode, 404);
  });

  it("remover a chave volta para não configurado", async () => {
    assert.equal((await ctx.api(dona, "DELETE", `/empresas/${comCompraRapida.id}/recebimento-pix`)).statusCode, 200);
    const [pix] = (await central(dona, comCompraRapida)).json().provedores;
    assert.equal(pix?.conexao.situacao, "nao_configurada");
  });

  it("sem a Compra Rápida: nenhum provedor disponível (a Central não aparece)", async () => {
    const resposta = await central(dona, semCompraRapida);
    assert.equal(resposta.status, 200, resposta.corpo);
    assert.deepEqual(resposta.json().provedores, []);
  });

  it("liberação gradual de sempre: fora da lista, disponível mas não liberado para uso", async () => {
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${semCompraRapida.id}/capacidades/compra_rapida`, { ativa: true })).statusCode, 200);
    const [pix] = (await central(dona, semCompraRapida)).json().provedores;
    assert.equal(pix?.id, "pix_direto");
    assert.equal(pix?.liberadoParaUso, false);
  });

  it("outra conta e empresa inexistente: 404 iguais", async () => {
    const deOutro = await central(estranho, comCompraRapida);
    assert.equal(deOutro.status, 404);
    const inexistente = await ctx.api(dona, "GET", `/empresas/${randomUUID()}/pagamentos/provedores`);
    assert.equal(inexistente.statusCode, 404);
    assert.equal(inexistente.body, deOutro.corpo);
    assert.equal((await ctx.api(dona, "GET", "/empresas/nao-e-uuid/pagamentos/provedores")).statusCode, 400);
  });
});

describe("registro de provedores", () => {
  it("dois adaptadores com o mesmo id: falha na montagem, nunca uma cobrança com responsável ambíguo", () => {
    const provedor = criarProvedorPixDireto({ banco: ctx.banco, pixDireto });
    assert.throws(() => criarRegistroProvedoresPagamento([provedor, provedor]), /registrado duas vezes/);
    const registro = criarRegistroProvedoresPagamento([provedor]);
    assert.equal(registro.obter("pix_direto"), provedor);
    assert.deepEqual(registro.listar(), [provedor]);
  });
});

describe("ativar e desativar o Pix direto", () => {
  const ativacao = (quem: Pessoa, empresa: Empresa, corpo: unknown, provedor = "pix_direto") =>
    ctx.api(quem, "PUT", `/empresas/${empresa.id}/pagamentos/provedores/${provedor}/ativacao`, corpo);
  const recebe = comAtivacaoDaCentral(criarPixDireto(ctx.banco), ctx.banco);

  before(async () => {
    const cadastro = await ctx.api(dona, "PUT", `/empresas/${comCompraRapida.id}/recebimento-pix`, { tipoChave: "cpf", chave: CPF, nomeRecebedor: "Lanchonete Central", cidade: "Belo Horizonte" });
    assert.equal(cadastro.statusCode, 200, cadastro.body);
  });

  it("desativar: a chave continua cadastrada, mas a empresa deixa de receber nas vendas novas", async () => {
    assert.equal(await recebe.empresaRecebe(comCompraRapida.id), true);
    const resposta = await ativacao(dona, comCompraRapida, { ativo: false });
    assert.equal(resposta.statusCode, 200, resposta.body);
    assert.deepEqual(ativacaoProvedorSchema.parse(resposta.json()), { provedor: "pix_direto", ativo: false });

    const [pix] = (await central(dona, comCompraRapida)).json().provedores;
    assert.equal(pix?.ativo, false);
    assert.equal(pix?.conexao.situacao, "configurada");
    assert.ok(pix?.aviso?.includes("Desativado"));
    assert.equal(await recebe.empresaRecebe(comCompraRapida.id), false);
    // A configuração foi preservada: a rota de sempre ainda devolve a chave.
    const recebimento = await ctx.api(dona, "GET", `/empresas/${comCompraRapida.id}/recebimento-pix`);
    assert.ok(recebimento.body.includes("Lanchonete Central"));
  });

  it("reativar volta a receber, sem recadastrar nada; repetir o mesmo estado não gera evento", async () => {
    assert.equal((await ativacao(dona, comCompraRapida, { ativo: true })).statusCode, 200);
    assert.equal((await ativacao(dona, comCompraRapida, { ativo: true })).statusCode, 200);
    assert.equal(await recebe.empresaRecebe(comCompraRapida.id), true);
    const eventos = await ctx.banco.select().from(eventosProvedorPagamento).where(eq(eventosProvedorPagamento.empresaId, comCompraRapida.id));
    assert.deepEqual(
      eventos.map((evento) => [evento.provedor, evento.acao, evento.usuarioId !== null]),
      [
        ["pix_direto", "desativado", true],
        ["pix_direto", "ativado", true],
      ],
    );
  });

  it("pedido já feito continua com o Pix que recebeu, mesmo com o Pix direto desativado", async () => {
    const pedido = { empresaId: comCompraRapida.id, pedidoId: randomUUID(), numero: 9101, totalCentavos: 1590 };
    // Só a leitura da cobrança importa aqui: sem pedido real, a congelada não grava (FK), e o invólucro
    // repassa ao Pix direto sem olhar a ativação.
    const base = criarPixDireto(ctx.banco);
    let chamou = false;
    const espiao = comAtivacaoDaCentral(
      {
        ...base,
        cobranca: async () => {
          chamou = true;
          return { copiaECola: "congelado" };
        },
      },
      ctx.banco,
    );
    assert.equal((await ativacao(dona, comCompraRapida, { ativo: false })).statusCode, 200);
    assert.deepEqual(await espiao.cobranca(pedido), { copiaECola: "congelado" });
    assert.equal(chamou, true);
    assert.equal((await ativacao(dona, comCompraRapida, { ativo: true })).statusCode, 200);
  });

  it("ativar sem configurar: 409; desativar sem configurar pode", async () => {
    const resposta = await ativacao(dona, semCompraRapida, { ativo: true });
    // semCompraRapida ganhou a Compra Rápida no teste da liberação gradual, mas não tem chave.
    assert.equal(resposta.statusCode, 409, resposta.body);
    assert.equal(resposta.json().codigo, "PROVEDOR_PAGAMENTO_NAO_CONFIGURADO");
    assert.equal((await ativacao(dona, semCompraRapida, { ativo: false })).statusCode, 200);
    assert.equal((await ativacao(dona, semCompraRapida, { ativo: true })).statusCode, 409);
  });

  it("isolamento: outra conta, empresa inexistente e provedor não implementado respondem 404", async () => {
    const deOutro = await ativacao(estranho, comCompraRapida, { ativo: false });
    assert.equal(deOutro.statusCode, 404);
    assert.equal((await ctx.api(estranho, "PUT", `/empresas/${randomUUID()}/pagamentos/provedores/pix_direto/ativacao`, { ativo: false })).statusCode, 404);
    assert.equal((await ativacao(dona, comCompraRapida, { ativo: false }, "efi")).statusCode, 404);
    assert.equal((await ativacao(dona, comCompraRapida, { ativo: "nao" })).statusCode, 400);
    assert.equal(await recebe.empresaRecebe(comCompraRapida.id), true);
  });
});
