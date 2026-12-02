import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { criarConexaoBanco } from "@jaa/banco";
import { betterAuth } from "better-auth";
import type { FastifyInstance } from "fastify";
import { criarAplicacao } from "../src/aplicacao.js";
import { criarOpcoesAutenticacao } from "../src/features/autenticacao/autenticacao.js";
import { criarAvisoSessoesEncerradas } from "../src/features/autenticacao/lib/sessoes-encerradas.js";
import { criarCanalEventosEntregas } from "../src/features/entregas/lib/eventos-entregas.js";
import { criarCanalEventosMensagens } from "../src/features/mensagens/lib/eventos-mensagens.js";
import { criarCanalEventosPedidos } from "../src/features/pedidos/lib/eventos-pedidos.js";
import { carregarAmbiente } from "../src/lib/ambiente.js";
import { descreverErroSeguro, ehBancoInalcancavel } from "../src/lib/erro-seguro.js";
import { sql } from "drizzle-orm";

/*
 * BANCO FORA DO AR (Neon suspenso sem cota, rede caída): a API continua de pé, responde 500 genérico
 * e não entrega ao cliente — nem grava no log — o SQL e os parâmetros que o Drizzle põe na mensagem.
 * Nenhum banco real: a conexão aponta para uma porta local onde ninguém escuta.
 */

const BANCO_INALCANCAVEL = "postgres://jaa:nada@127.0.0.1:9/inexistente";
const linhasDeLog: string[] = [];
let app: FastifyInstance;
let encerrarConexao: () => Promise<void>;

before(async () => {
  const ambiente = { ...carregarAmbiente(), DATABASE_URL: BANCO_INALCANCAVEL };
  const conexao = criarConexaoBanco(BANCO_INALCANCAVEL);
  encerrarConexao = conexao.encerrar;
  const autenticacao = betterAuth(
    criarOpcoesAutenticacao({ banco: conexao.banco, ambiente, entregadorOtp: { enviar: async () => {} }, sessoesEncerradas: criarAvisoSessoesEncerradas() }),
  );
  app = await criarAplicacao({
    ambiente,
    banco: conexao.banco,
    autenticacao,
    eventosMensagens: criarCanalEventosMensagens(),
    eventosPedidos: criarCanalEventosPedidos(),
    eventosEntregas: criarCanalEventosEntregas(),
    logger: { level: "error", stream: { write: (linha: string) => linhasDeLog.push(linha) } },
  });
});
after(async () => {
  await app.close();
  await encerrarConexao();
});

describe("API com o banco indisponível", () => {
  it("rota que consulta o banco responde 500 genérico, sem SQL nem parâmetros", async () => {
    const resposta = await app.inject({ method: "GET", url: "/publico/identidades/fulano_secreto" });
    assert.equal(resposta.statusCode, 500);
    assert.deepEqual(resposta.json(), { statusCode: 500, error: "Internal Server Error", message: "Erro interno." });
    const log = linhasDeLog.join("\n");
    assert.ok(log.includes("Erro interno na requisição"), "a falha fica registrada");
    assert.ok(!/fulano_secreto|Failed query|select /i.test(log), `o log não pode ter SQL nem parâmetros: ${log}`);
  });

  it("healthcheck continua respondendo (a hospedagem não reinicia a API à toa)", async () => {
    const resposta = await app.inject({ method: "GET", url: "/health" });
    assert.equal(resposta.statusCode, 200);
  });

  it("erros 4xx seguem o tratamento padrão", async () => {
    const resposta = await app.inject({ method: "GET", url: "/rota-que-nao-existe" });
    assert.equal(resposta.statusCode, 404);
  });
});

describe("descrição segura de erro", () => {
  it("de uma falha do Drizzle sobra só a causa do driver", () => {
    const causa = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:9"), { code: "ECONNREFUSED" });
    const falha = new Error('Failed query: select * from sessions where token = $1\nparams: token-secreto', { cause: causa });
    const descricao = descreverErroSeguro(falha);
    assert.equal(descricao, "consulta ao banco: Error: connect ECONNREFUSED 127.0.0.1:9 [ECONNREFUSED]");
    assert.ok(!descricao.includes("token-secreto"));
    assert.equal(descreverErroSeguro(new Error("Failed query: x\nparams: y")), "falha de consulta ao banco");
    assert.equal(descreverErroSeguro("texto"), "desconhecido");
    assert.equal(descreverErroSeguro(new TypeError("outro")), "TypeError: outro");
  });
});

describe("banco inalcançável × consulta com erro (decide se a rotina insiste ou espera)", () => {
  it("erro REAL do driver com o banco fora é classificado como inalcançável", async () => {
    const conexao = criarConexaoBanco(BANCO_INALCANCAVEL);
    try {
      const erro = await conexao.banco.execute(sql`select 1`).then(() => null, (falha: unknown) => falha);
      assert.ok(erro instanceof Error, "a consulta deveria falhar");
      assert.equal(ehBancoInalcancavel(erro), true, descreverErroSeguro(erro));
    } finally {
      await conexao.encerrar();
    }
  });

  it("erro REAL de consulta com o banco respondendo NÃO é inalcançável (aí a rotina espera cada vez mais)", async () => {
    const url = process.env.DATABASE_URL;
    assert.ok(url, "o teste roda no banco descartável");
    const conexao = criarConexaoBanco(url);
    try {
      const erro = await conexao.banco.execute(sql`select * from tabela_que_nao_existe`).then(() => null, (falha: unknown) => falha);
      assert.ok(erro instanceof Error);
      assert.equal(ehBancoInalcancavel(erro), false, descreverErroSeguro(erro));
    } finally {
      await conexao.encerrar();
    }
  });

  it("códigos e mensagens de conexão; parâmetro no SQL nunca engana a classificação", () => {
    const comCodigo = (codigo: string) => Object.assign(new Error("x"), { code: codigo });
    for (const codigo of ["ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "08006", "57P01", "53300"]) assert.equal(ehBancoInalcancavel(comCodigo(codigo)), true, codigo);
    assert.equal(ehBancoInalcancavel(new Error("Your project has exceeded the compute time quota.")), true);
    assert.equal(ehBancoInalcancavel(new Error("Connection terminated unexpectedly")), true);
    assert.equal(ehBancoInalcancavel(comCodigo("23505")), false);
    assert.equal(ehBancoInalcancavel(new Error("Failed query: select $1\nparams: Connection terminated")), false);
    assert.equal(ehBancoInalcancavel("texto"), false);
  });
});
