import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { autorizacoesOauthPagamento, capacidadesEmpresa, conexoesProvedorPagamento, eventosProvedorPagamento } from "@jaa/banco/schema";
import { ID_TIPO_EMPRESA, centralPagamentosSchema, conexaoOauthIniciadaSchema, empresaSchema, type Empresa } from "@jaa/contratos";
import { eq } from "drizzle-orm";
import { criarCifragem } from "../src/features/pagamentos/lib/cifragem.js";
import { desafioPkce, hashDoEstado } from "../src/features/pagamentos/lib/oauth.js";
import type { ClienteOauthMercadoPago } from "../src/features/pagamentos/provedores/mercado-pago/cliente-oauth-mercado-pago.js";
import type { MercadoPagoNoServidor } from "../src/features/pagamentos/provedores/mercado-pago/mercado-pago-no-servidor.js";
import type { CredenciaisOauth } from "../src/features/pagamentos/provedores/provedor.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * CONEXÃO OAUTH com o Mercado Pago (E3), pela API real no banco descartável e com o cliente do Mercado
 * Pago FALSO (nenhuma chamada sai para o provedor). O que se verifica: `state` de uso único, com prazo e
 * amarrado à empresa e à conta; PKCE conferido; tokens só cifrados no banco; isolamento por empresa;
 * desconectar e reconectar; o Mercado Pago aparece só com a aplicação configurada e só para as empresas
 * da liberação controlada. (Cobrança e webhook: `mercado-pago-cobrancas.test.ts`.)
 */
const PREFIXO = `mp${randomUUID().slice(0, 4)}`;
const TOKEN = "TEST-1234567890-token-de-acesso-falso";
const REFRESH = "TG-refresh-falso";

// Cliente FALSO: confere o PKCE como o Mercado Pago faria (challenge da URL × verifier da troca).
const desafios = new Map<string, string>();
let falharTroca = false;
const trocas: { codigo: string; codeVerifier: string }[] = [];
const clienteFalso: ClienteOauthMercadoPago = {
  urlAutorizacao({ estado, codeChallenge }) {
    desafios.set(estado, codeChallenge);
    return `https://auth.mercadopago.test/authorization?state=${estado}&code_challenge=${codeChallenge}`;
  },
  async trocarCodigo({ codigo, codeVerifier }): Promise<CredenciaisOauth> {
    trocas.push({ codigo, codeVerifier });
    if (falharTroca) throw new Error("recusado");
    // O código falso carrega o state, para o teste conferir o PKCE daquela autorização.
    const estado = codigo.replace(/^codigo-/, "");
    assert.equal(desafioPkce(codeVerifier), desafios.get(estado), "code_verifier não confere com o code_challenge");
    return { contaExternaId: "998877", accessToken: TOKEN, refreshToken: REFRESH, escopo: "read write offline_access", modoTeste: true, expiraEm: new Date(Date.now() + 180 * 86_400_000) };
  },
  renovar: async () => {
    throw new Error("não usado aqui");
  },
};

// Liberação controlada: as empresas do teste entram na lista depois de criadas (lista vazia = nenhuma).
const empresasLiberadas = new Set<string>();
const empresasBloqueadas = new Set<string>();
const mercadoPagoFalso: MercadoPagoNoServidor = {
  oauth: clienteFalso,
  orders: {
    criarOrderPix: async () => {
      throw new Error("não usado aqui");
    },
    consultarOrder: async () => {
      throw new Error("não usado aqui");
    },
    cancelarOrder: async () => {
      throw new Error("não usado aqui");
    },
  },
  modoTeste: true,
  liberacaoGeral: false,
  empresasLiberadas,
  empresasBloqueadas,
  // Cobranças novas desligadas: conectar não muda nenhuma venda.
  novasCobrancas: false,
  segredoWebhook: null,
};

const ctx = criarAmbienteIntegracao({
  telefones: ["+5531987260003", "+5531987260004"],
  prefixoIp: "198.18.254.",
  cifragemPagamentos: criarCifragem(randomBytes(32)),
  mercadoPago: mercadoPagoFalso,
});

let dona: Pessoa;
let estranho: Pessoa;
let empresa: Empresa;
let outraEmpresa: Empresa;

const iniciar = async (quem: Pessoa, alvo: Empresa) => ctx.api(quem, "POST", `/empresas/${alvo.id}/pagamentos/provedores/mercado_pago/conexao`);
const retorno = (consulta: string) => ctx.api(null, "GET", `/pagamentos/oauth/mercado_pago/retorno?${consulta}`);
const mercadoPago = async (quem: Pessoa, alvo: Empresa) => {
  const resposta = await ctx.api(quem, "GET", `/empresas/${alvo.id}/pagamentos/provedores`);
  return centralPagamentosSchema.parse(resposta.json()).provedores.find((provedor) => provedor.id === "mercado_pago");
};
const estadoDe = (url: string) => {
  const estado = new URL(url).searchParams.get("state");
  assert.ok(estado);
  return estado;
};

before(async () => {
  await ctx.iniciar();
  dona = await ctx.criarPessoa(0, `${PREFIXO}_dona`, "Dona");
  estranho = await ctx.criarPessoa(1, `${PREFIXO}_outro`, "Outra conta");
  const criar = async (nome: string, sufixo: string) => {
    const criada = await ctx.api(dona, "POST", "/empresas", { nome, nomeUsuario: `${PREFIXO}_${sufixo}`, slug: `${PREFIXO}-${sufixo}`, tipoEmpresaId: ID_TIPO_EMPRESA.lanchonete });
    assert.equal(criada.statusCode, 201, criada.body);
    const dados = empresaSchema.parse(criada.json());
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${dados.id}/capacidades/compra_rapida`, { ativa: true })).statusCode, 200);
    return dados;
  };
  empresa = await criar("Lanchonete MP", "a");
  outraEmpresa = await criar("Lanchonete MP B", "b");
  empresasLiberadas.add(empresa.id);
  empresasLiberadas.add(outraEmpresa.id);
});

after(async () => {
  for (const alvo of [empresa, outraEmpresa]) {
    if (!alvo) continue;
    await ctx.banco.delete(eventosProvedorPagamento).where(eq(eventosProvedorPagamento.empresaId, alvo.id));
    await ctx.banco.delete(conexoesProvedorPagamento).where(eq(conexoesProvedorPagamento.empresaId, alvo.id));
    await ctx.banco.delete(autorizacoesOauthPagamento).where(eq(autorizacoesOauthPagamento.empresaId, alvo.id));
    await ctx.banco.delete(capacidadesEmpresa).where(eq(capacidadesEmpresa.empresaId, alvo.id));
  }
  await ctx.encerrar();
});

describe("Mercado Pago na Central (aplicação configurada)", () => {
  it("aparece depois do Pix direto, não configurado e sem cobrar enquanto as cobranças novas estão desligadas", async () => {
    const resposta = await ctx.api(dona, "GET", `/empresas/${empresa.id}/pagamentos/provedores`);
    const { provedores } = centralPagamentosSchema.parse(resposta.json());
    assert.deepEqual(
      provedores.map((provedor) => provedor.id),
      ["pix_direto", "mercado_pago"],
    );
    const mp = provedores[1];
    assert.equal(mp?.tipoConexao, "oauth");
    assert.equal(mp?.liberadoParaUso, false);
    assert.deepEqual(mp?.conexao, { situacao: "nao_configurada", atualizadaEm: null, modoTeste: null });
  });

  it("liberação: lista fechada esconde; \"todas\" mostra a toda empresa elegível; bloqueada some e é recusada mesmo assim", async () => {
    empresasLiberadas.delete(outraEmpresa.id);
    try {
      assert.equal(await mercadoPago(dona, outraEmpresa), undefined);
      assert.equal((await iniciar(dona, outraEmpresa)).statusCode, 404);
      mercadoPagoFalso.liberacaoGeral = true;
      // Disponível e ainda não conectada: aparece com a ação de conectar.
      assert.equal((await mercadoPago(dona, outraEmpresa))?.conexao.situacao, "nao_configurada");
      empresasBloqueadas.add(outraEmpresa.id);
      assert.equal(await mercadoPago(dona, outraEmpresa), undefined);
      assert.equal((await iniciar(dona, outraEmpresa)).statusCode, 404);
      // O bloqueio vence também a lista.
      empresasLiberadas.add(outraEmpresa.id);
      mercadoPagoFalso.liberacaoGeral = false;
      assert.equal(await mercadoPago(dona, outraEmpresa), undefined);
    } finally {
      mercadoPagoFalso.liberacaoGeral = false;
      empresasBloqueadas.clear();
      empresasLiberadas.add(outraEmpresa.id);
    }
  });

  it("iniciar: devolve a URL do provedor; o banco guarda só o HASH do state e o verifier cifrado", async () => {
    const resposta = await iniciar(dona, empresa);
    assert.equal(resposta.statusCode, 200, resposta.body);
    const { urlAutorizacao } = conexaoOauthIniciadaSchema.parse(resposta.json());
    const estado = estadoDe(urlAutorizacao);
    const [linha] = await ctx.banco.select().from(autorizacoesOauthPagamento).where(eq(autorizacoesOauthPagamento.estadoHash, hashDoEstado(estado)));
    assert.ok(linha);
    assert.equal(linha.empresaId, empresa.id);
    assert.equal(linha.usadoEm, null);
    assert.ok(!JSON.stringify(linha).includes(estado));
    assert.ok(linha.codeVerifierCifrado.startsWith("v1."));
    assert.ok(linha.expiraEm.getTime() - Date.now() <= 10 * 60 * 1000);
  });

  it("state desconhecido, malformado ou ausente: 400 e nada conectado", async () => {
    for (const consulta of ["code=codigo-x&state=" + "a".repeat(43), "code=x&state=curto", "code=x", ""]) {
      const resposta = await retorno(consulta);
      assert.equal(resposta.statusCode, 400, consulta);
      assert.match(resposta.headers["content-type"] ?? "", /text\/html/);
    }
    assert.equal((await mercadoPago(dona, empresa))?.conexao.situacao, "nao_configurada");
  });

  it("concluir: troca o código com o PKCE certo, grava os tokens CIFRADOS e a Central mostra conectado (teste)", async () => {
    const estado = estadoDe(conexaoOauthIniciadaSchema.parse((await iniciar(dona, empresa)).json()).urlAutorizacao);
    const resposta = await retorno(`code=codigo-${estado}&state=${estado}`);
    assert.equal(resposta.statusCode, 200, resposta.body);
    assert.equal(resposta.headers["cache-control"], "no-store");
    assert.equal(resposta.headers["referrer-policy"], "no-referrer");
    assert.ok(!resposta.body.includes(TOKEN));

    const [conexao] = await ctx.banco.select().from(conexoesProvedorPagamento).where(eq(conexoesProvedorPagamento.empresaId, empresa.id));
    assert.ok(conexao);
    assert.equal(conexao.contaExternaId, "998877");
    assert.equal(conexao.modoTeste, true);
    const gravado = JSON.stringify(conexao);
    assert.ok(!gravado.includes(TOKEN) && !gravado.includes(REFRESH), "token em claro no banco");

    const mp = await mercadoPago(dona, empresa);
    assert.equal(mp?.conexao.situacao, "configurada");
    assert.equal(mp?.conexao.modoTeste, true);
    assert.equal(mp?.liberadoParaUso, false);
    assert.ok(mp?.aviso);
    const central = await ctx.api(dona, "GET", `/empresas/${empresa.id}/pagamentos/provedores`);
    assert.ok(!central.body.includes(TOKEN) && !central.body.includes("998877"), "nada da conta no provedor sai pela Central");
  });

  it("o mesmo state não serve duas vezes (uso único)", async () => {
    const estado = estadoDe(conexaoOauthIniciadaSchema.parse((await iniciar(dona, empresa)).json()).urlAutorizacao);
    assert.equal((await retorno(`code=codigo-${estado}&state=${estado}`)).statusCode, 200);
    const trocasAntes = trocas.length;
    assert.equal((await retorno(`code=codigo-${estado}&state=${estado}`)).statusCode, 400);
    assert.equal(trocas.length, trocasAntes, "segundo retorno nem chega ao provedor");
  });

  it("state vencido: 400 sem chamar o provedor", async () => {
    const estado = estadoDe(conexaoOauthIniciadaSchema.parse((await iniciar(dona, outraEmpresa)).json()).urlAutorizacao);
    await ctx.banco.update(autorizacoesOauthPagamento).set({ expiraEm: new Date(Date.now() - 1000) }).where(eq(autorizacoesOauthPagamento.estadoHash, hashDoEstado(estado)));
    const trocasAntes = trocas.length;
    assert.equal((await retorno(`code=codigo-${estado}&state=${estado}`)).statusCode, 400);
    assert.equal(trocas.length, trocasAntes);
    assert.equal((await mercadoPago(dona, outraEmpresa))?.conexao.situacao, "nao_configurada");
  });

  it("recusa no provedor (error=access_denied) gasta o state e não conecta", async () => {
    const estado = estadoDe(conexaoOauthIniciadaSchema.parse((await iniciar(dona, outraEmpresa)).json()).urlAutorizacao);
    assert.equal((await retorno(`error=access_denied&state=${estado}`)).statusCode, 400);
    assert.equal((await retorno(`code=codigo-${estado}&state=${estado}`)).statusCode, 400);
    assert.equal((await mercadoPago(dona, outraEmpresa))?.conexao.situacao, "nao_configurada");
  });

  it("falha na troca do código: não grava nada", async () => {
    const estado = estadoDe(conexaoOauthIniciadaSchema.parse((await iniciar(dona, outraEmpresa)).json()).urlAutorizacao);
    falharTroca = true;
    try {
      assert.equal((await retorno(`code=codigo-${estado}&state=${estado}`)).statusCode, 400);
    } finally {
      falharTroca = false;
    }
    assert.equal((await mercadoPago(dona, outraEmpresa))?.conexao.situacao, "nao_configurada");
  });

  it("isolamento: o state de uma empresa só conecta ela; outra conta não inicia nem desconecta (404)", async () => {
    assert.equal((await mercadoPago(dona, outraEmpresa))?.conexao.situacao, "nao_configurada");
    assert.equal((await iniciar(estranho, empresa)).statusCode, 404);
    assert.equal((await ctx.api(estranho, "DELETE", `/empresas/${empresa.id}/pagamentos/provedores/mercado_pago/conexao`)).statusCode, 404);
    assert.equal((await ctx.api(estranho, "GET", `/empresas/${empresa.id}/pagamentos/provedores`)).statusCode, 404);
    assert.equal((await ctx.api(dona, "POST", `/empresas/${empresa.id}/pagamentos/provedores/efi/conexao`)).statusCode, 404);
    // Pix direto não é OAuth: não há "conexão" a iniciar.
    assert.equal((await ctx.api(dona, "POST", `/empresas/${empresa.id}/pagamentos/provedores/pix_direto/conexao`)).statusCode, 404);
  });

  it("perdeu o acesso entre iniciar e concluir: não conecta", async () => {
    const estado = estadoDe(conexaoOauthIniciadaSchema.parse((await iniciar(dona, outraEmpresa)).json()).urlAutorizacao);
    // Sem a Compra Rápida o Mercado Pago deixa de estar disponível para a empresa.
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${outraEmpresa.id}/capacidades/compra_rapida`, { ativa: false })).statusCode, 200);
    assert.equal((await retorno(`code=codigo-${estado}&state=${estado}`)).statusCode, 400);
    assert.equal((await ctx.api(dona, "PUT", `/empresas/${outraEmpresa.id}/capacidades/compra_rapida`, { ativa: true })).statusCode, 200);
    assert.equal((await mercadoPago(dona, outraEmpresa))?.conexao.situacao, "nao_configurada");
  });

  it("token vencido aparece como expirado (reconectar)", async () => {
    await ctx.banco.update(conexoesProvedorPagamento).set({ expiraEm: new Date(Date.now() - 1000), refreshTokenCifrado: null }).where(eq(conexoesProvedorPagamento.empresaId, empresa.id));
    const mp = await mercadoPago(dona, empresa);
    assert.equal(mp?.conexao.situacao, "expirada");
    assert.ok(mp?.aviso?.includes("Conecte de novo"));
  });

  it("desconectar apaga os tokens; reconectar depois funciona; o rastro registra tudo", async () => {
    const desconectar = await ctx.api(dona, "DELETE", `/empresas/${empresa.id}/pagamentos/provedores/mercado_pago/conexao`);
    assert.equal(desconectar.statusCode, 200, desconectar.body);
    assert.equal((await ctx.banco.select().from(conexoesProvedorPagamento).where(eq(conexoesProvedorPagamento.empresaId, empresa.id))).length, 0);
    assert.equal((await mercadoPago(dona, empresa))?.conexao.situacao, "nao_configurada");
    assert.equal((await ctx.api(dona, "DELETE", `/empresas/${empresa.id}/pagamentos/provedores/mercado_pago/conexao`)).statusCode, 404);

    const estado = estadoDe(conexaoOauthIniciadaSchema.parse((await iniciar(dona, empresa)).json()).urlAutorizacao);
    assert.equal((await retorno(`code=codigo-${estado}&state=${estado}`)).statusCode, 200);
    assert.equal((await mercadoPago(dona, empresa))?.conexao.situacao, "configurada");

    const eventos = await ctx.banco.select().from(eventosProvedorPagamento).where(eq(eventosProvedorPagamento.empresaId, empresa.id));
    assert.deepEqual(
      eventos.map((evento) => evento.acao),
      ["conectado", "reconectado", "desconectado", "conectado"],
    );
  });
});
