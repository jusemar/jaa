import "./apoio/exigir-banco-de-teste.js";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { io } from "socket.io-client";
import type { RegistroAtividade } from "../src/lib/rotina-sob-demanda.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * O sinal que acorda as rotinas sob demanda (`rotina-sob-demanda.ts`): todo comando/leitura HTTP conta;
 * healthcheck e preflight não (a hospedagem chama /health o tempo todo e isso manteria o banco acordado).
 * O realtime não conta: nenhum evento de socket cria trabalho para as rotinas (presença e "digitando"
 * vivem em memória; mensagens, pedidos, saídas e agendamentos nascem de comandos HTTP).
 */

let registros = 0;
const atividade: RegistroAtividade = {
  registrar: () => {
    registros += 1;
  },
  ultimaEm: () => 0,
};
const ctx = criarAmbienteIntegracao({ telefones: ["+5531987650231"], prefixoIp: "198.18.230.", atividade });
let ana: Pessoa;

before(async () => {
  await ctx.iniciar();
  ana = await ctx.criarPessoa(0, "atividade_ana", "Ana");
});
after(() => ctx.encerrar());

describe("atividade HTTP das rotinas sob demanda", () => {
  it("comando e leitura autenticados contam (na chegada e no envio da resposta)", async () => {
    registros = 0;
    const resposta = await fetch(`${ctx.urlServidor}/conversas`, { headers: { cookie: ana.cookie, origin: "http://localhost:3000" } });
    assert.equal(resposta.status, 200);
    await resposta.arrayBuffer();
    // onRequest + onSend. O onSend dispara mesmo quando o cliente desiste antes da resposta (o handler
    // termina e commita no Fastify) — por isso o sinal não depende do onResponse.
    assert.equal(registros, 2);
  });

  it("healthcheck e preflight de CORS não contam", async () => {
    registros = 0;
    for (const rota of ["/health", "/saude"]) {
      const resposta = await fetch(`${ctx.urlServidor}${rota}`);
      await resposta.arrayBuffer();
    }
    const preflight = await fetch(`${ctx.urlServidor}/conversas`, {
      method: "OPTIONS",
      headers: { origin: "http://localhost:3000", "access-control-request-method": "GET" },
    });
    await preflight.arrayBuffer();
    assert.equal(registros, 0);
  });

  it("conexão realtime sozinha não conta (não cria trabalho para as rotinas)", async () => {
    registros = 0;
    const socket = io(ctx.urlServidor, { forceNew: true, reconnection: false, extraHeaders: { origin: "http://localhost:3000", cookie: ana.cookie } });
    await new Promise<void>((resolver, rejeitar) => {
      socket.once("connect", () => resolver());
      socket.once("connect_error", rejeitar);
    });
    socket.disconnect();
    assert.equal(registros, 0);
  });
});
