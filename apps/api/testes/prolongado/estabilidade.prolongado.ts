import "../apoio/exigir-banco-de-teste.js";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { EVENTO_MENSAGEM_NOVA } from "@jaa/contratos";
import { io } from "socket.io-client";
import { iniciarRotinaLembretes } from "../../src/features/agendamentos/lib/rotina-lembretes.js";
import { iniciarRotinaDespacho } from "../../src/features/entregas/lib/rotina-despacho.js";
import { criarMotorDeRotas } from "../../src/features/entregas/lib/motor-rotas.js";
import { iniciarRotinaRetencaoNotificacoes } from "../../src/features/notificacoes/lib/rotina-retencao-notificacoes.js";
import { iniciarRotinaVisitantes } from "../../src/features/visitantes/lib/rotina-visitantes.js";
import { criarAvisoSessoesEncerradas } from "../../src/features/autenticacao/lib/sessoes-encerradas.js";
import { criarRegistroAtividade } from "../../src/lib/rotina-sob-demanda.js";
import { criarAmbienteIntegracao, esperar, type Pessoa } from "../apoio/integracao.js";

/*
 * TESTE PROLONGADO (fora da suíte padrão): `npm run test:prolongado -w @jaa/api`.
 *
 * 1. CARGA: por N minutos (JAA_PROLONGADO_MINUTOS, padrão 10), ciclos reais de conexão realtime →
 *    mensagem por HTTP → entrega em tempo real → desconexão, com as quatro rotinas periódicas ligadas.
 *    Memória (RSS, heap, externa) amostrada depois de GC: o heap não pode crescer sem limite.
 * 2. INATIVIDADE: sem nenhuma requisição, as rotinas não consultam o banco e o pool fica VAZIO
 *    (no Neon, é isso que deixa o compute suspender).
 */

const ORIGEM_WEB = "http://localhost:3000";
const MINUTOS = Number(process.env.JAA_PROLONGADO_MINUTOS ?? "10");
const ctx = criarAmbienteIntegracao({ telefones: ["+5531987659801", "+5531987659802"], prefixoIp: "192.0.2." });
const atividade = criarRegistroAtividade();
const rotinas: { encerrar(): void }[] = [];
let ana: Pessoa;
let bia: Pessoa;
let conversaId = "";

const gc = (globalThis as { gc?: () => void }).gc;
function memoria() {
  gc?.();
  const uso = process.memoryUsage();
  const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;
  return { rss: mb(uso.rss), heap: mb(uso.heapUsed), externa: mb(uso.external), buffers: mb(uso.arrayBuffers) };
}
type Pool = { totalCount: number; idleCount: number; waitingCount: number };
const pool = () => (ctx.banco as unknown as { $client: Pool }).$client;

before(async () => {
  assert.ok(gc, "rode com --expose-gc (o script test:prolongado já faz isso)");
  await ctx.iniciar();
  ana = await ctx.criarPessoa(0, "prolongado_ana", "Ana");
  bia = await ctx.criarPessoa(1, "prolongado_bia", "Bia");
  conversaId = await ctx.abrirConversa(ana, "prolongado_bia");
  const banco = ctx.banco;
  rotinas.push(
    iniciarRotinaDespacho({ banco, eventosEntregas: ctx.eventosEntregas, motorRotas: criarMotorDeRotas(null) }, undefined, atividade),
    iniciarRotinaLembretes({ banco, eventosMensagens: ctx.eventosMensagens }, undefined, atividade),
    iniciarRotinaVisitantes({ banco, sessoesEncerradas: criarAvisoSessoesEncerradas() }, undefined, atividade),
    iniciarRotinaRetencaoNotificacoes({ banco }, undefined, atividade),
  );
});

after(async () => {
  for (const rotina of rotinas) rotina.encerrar();
  await ctx.encerrar();
});

describe("estabilidade prolongada", () => {
  it(`carga por ${MINUTOS} min: conexões, mensagens e reconexões sem crescimento contínuo de memória`, { timeout: (MINUTOS + 5) * 60_000 }, async () => {
    const amostras: (ReturnType<typeof memoria> & { minuto: number; ciclos: number })[] = [];
    const inicio = Date.now();
    let ciclos = 0;
    let proximaAmostra = inicio;

    while (Date.now() - inicio < MINUTOS * 60_000) {
      // Bia conecta (como o app ao abrir), recebe a mensagem da Ana em tempo real e desconecta.
      const socket = io(ctx.urlServidor, { forceNew: true, reconnection: false, extraHeaders: { origin: ORIGEM_WEB, cookie: bia.cookie } });
      await new Promise<void>((resolver, rejeitar) => {
        socket.once("connect", () => resolver());
        socket.once("connect_error", rejeitar);
      });
      const recebida = new Promise<void>((resolver) => socket.once(EVENTO_MENSAGEM_NOVA, () => resolver()));
      await ctx.enviar(ana, conversaId, `ciclo ${ciclos}`);
      atividade.registrar();
      await Promise.race([recebida, esperar(5_000).then(() => assert.fail("mensagem não chegou em tempo real"))]);
      if (ciclos % 10 === 0) await ctx.historico(bia, conversaId, "limite=50");
      socket.disconnect();
      ciclos += 1;

      if (Date.now() >= proximaAmostra) {
        amostras.push({ minuto: Math.round((Date.now() - inicio) / 6_000) / 10, ciclos, ...memoria() });
        proximaAmostra += 30_000;
      }
      await esperar(200);
    }
    amostras.push({ minuto: Math.round((Date.now() - inicio) / 6_000) / 10, ciclos, ...memoria() });
    console.log(`\n[prolongado] ${ciclos} ciclos em ${MINUTOS} min`);
    console.table(amostras);

    // Depois do aquecimento (primeiro terço), o heap estabiliza: tolerância de 25% ou 15 MB.
    const aquecido = amostras[Math.floor(amostras.length / 3)];
    const final = amostras.at(-1);
    assert.ok(aquecido && final);
    assert.ok(final.heap <= Math.max(aquecido.heap * 1.25, aquecido.heap + 15), `heap cresceu de ${aquecido.heap} MB para ${final.heap} MB`);
  });

  it("inatividade: sem requisições, as rotinas não consultam o banco e o pool esvazia", { timeout: 5 * 60_000 }, async () => {
    // O pool fecha conexões ociosas em 30 s; uma volta de despacho (15 s) já teria reaberto alguma.
    const amostras: { segundo: number; conexoes: number }[] = [];
    for (let segundo = 0; segundo <= 120; segundo += 5) {
      amostras.push({ segundo, conexoes: pool().totalCount });
      await esperar(5_000);
    }
    console.log("\n[prolongado] conexões do pool durante a inatividade");
    console.table(amostras);
    const depoisDe45s = amostras.filter((amostra) => amostra.segundo >= 45);
    assert.ok(depoisDe45s.every((amostra) => amostra.conexoes === 0), "o pool deveria estar vazio sem atividade");
    console.log("[prolongado] memória depois da inatividade", memoria());
  });
});
