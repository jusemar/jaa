import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CANAIS_PUSH, PREVIA_AUDIO, PREVIA_IMAGEM, TEXTO_PUSH_NOVA_MENSAGEM, TEXTO_PUSH_SUPORTE, TIPOS_NOTIFICACAO, TITULO_PUSH_SUPORTE, type Notificacao } from "@jaa/contratos";
import type { NotificacaoNovaMensagem } from "../src/features/mensagens/lib/eventos-mensagens.js";
import { avisoDeNotificacaoJaa, avisoDeNovaMensagem } from "../src/features/push/lib/avisos-push.js";
import { criarProvedorExpo } from "../src/features/push/lib/provedor-expo.js";
import type { AlvoPush } from "../src/features/push/repositorios/repositorio-dispositivos-push.js";

/* Peças puras do push: o texto seguro de cada tipo e o adaptador HTTP do Expo (sem rede: fetch falso). */

const evento = (tipoMensagem: NotificacaoNovaMensagem["tipoMensagem"]): NotificacaoNovaMensagem => ({
  tipo: "notificacao-nova-mensagem",
  conversaId: "0199b000-0000-7000-8000-0000000000c1",
  mensagemId: "0199b000-0000-7000-8000-0000000000c2",
  remetente: { identidadeId: "0199b000-0000-7000-8000-0000000000c3", tipo: "pessoal", nomeExibicao: "Ana", nomeUsuario: "ana" },
  previaConteudo: "conteúdo privado",
  conteudoTruncado: false,
  criadoEm: new Date(),
  tipoMensagem,
  operadorUsuarioId: null,
  destinatariosIdentidadeIds: [],
});
const alvo = (extra: Partial<AlvoPush> = {}): AlvoPush => ({ dispositivoId: "d", token: "t", usuarioId: "u", identidadeId: "0199b000-0000-7000-8000-0000000000c4", tipoIdentidade: "pessoal", nomeExibicao: "Bia", oficial: null, somMensagens: true, somAgendamentos: true, ...extra });

describe("texto seguro do push de mensagem", () => {
  it("texto → 'Nova mensagem'; foto e áudio → os rótulos da lista; pedido → 'Novo pedido'; nunca o conteúdo", () => {
    const textos = (["texto", "imagem", "audio", "pedido"] as const).map((tipo) => avisoDeNovaMensagem(evento(tipo), alvo()).texto);
    assert.deepEqual(textos, [TEXTO_PUSH_NOVA_MENSAGEM, PREVIA_IMAGEM, PREVIA_AUDIO, "Novo pedido"]);
    for (const tipo of ["texto", "imagem", "audio", "pedido"] as const) assert.ok(!JSON.stringify(avisoDeNovaMensagem(evento(tipo), alvo())).includes("conteúdo privado"));
  });

  it("Suporte: 'Suporte Jaaa — Nova mensagem de atendimento', qualquer que seja o tipo", () => {
    const aviso = avisoDeNovaMensagem(evento("imagem"), alvo({ tipoIdentidade: "empresarial", oficial: "suporte", nomeExibicao: "Suporte" }));
    assert.deepEqual([aviso.titulo, aviso.texto], [TITULO_PUSH_SUPORTE, TEXTO_PUSH_SUPORTE]);
  });
});

describe("canal e som de cada aviso (escolha da conta do aparelho)", () => {
  const notificacao: Notificacao = {
    id: "0199b000-0000-7000-8000-0000000000c7",
    tipo: TIPOS_NOTIFICACAO[0],
    titulo: "Novo agendamento",
    texto: "x",
    agendamento: { id: "0199b000-0000-7000-8000-0000000000c6", papel: "profissional" },
    lida: false,
    criadoEm: new Date().toISOString(),
  };

  it("padrão: mensagem no canal Mensagens e agendamento no Agendamentos, os dois com som", () => {
    assert.deepEqual([avisoDeNovaMensagem(evento("texto"), alvo()).canal, avisoDeNovaMensagem(evento("texto"), alvo()).comSom], [CANAIS_PUSH.mensagens.id, true]);
    assert.deepEqual([avisoDeNotificacaoJaa(notificacao, alvo()).canal, avisoDeNotificacaoJaa(notificacao, alvo()).comSom], [CANAIS_PUSH.agendamentos.id, true]);
  });

  it("som de mensagens desligado: só as mensagens (inclusive do Suporte) vão ao canal sem som; agendamento segue com som", () => {
    const semSom = alvo({ somMensagens: false });
    assert.deepEqual([avisoDeNovaMensagem(evento("audio"), semSom).canal, avisoDeNovaMensagem(evento("audio"), semSom).comSom], [CANAIS_PUSH.mensagensSemSom.id, false]);
    assert.equal(avisoDeNovaMensagem(evento("texto"), alvo({ somMensagens: false, oficial: "suporte", tipoIdentidade: "empresarial" })).canal, CANAIS_PUSH.mensagensSemSom.id);
    assert.equal(avisoDeNotificacaoJaa(notificacao, semSom).canal, CANAIS_PUSH.agendamentos.id);
  });

  it("som de agendamentos desligado: só os agendamentos vão ao canal sem som", () => {
    const semSom = alvo({ somAgendamentos: false });
    assert.deepEqual([avisoDeNotificacaoJaa(notificacao, semSom).canal, avisoDeNotificacaoJaa(notificacao, semSom).comSom], [CANAIS_PUSH.agendamentosSemSom.id, false]);
    assert.equal(avisoDeNovaMensagem(evento("texto"), semSom).canal, CANAIS_PUSH.mensagens.id);
  });
});

describe("provedor Expo (HTTP)", () => {
  const mensagem = (indice: number) => ({ token: `ExponentPushToken[t${indice}]`, titulo: "x", texto: "y", dados: { v: 1 as const, destino: "agendamento" as const, identidadeId: "0199b000-0000-7000-8000-0000000000c4", agendamentoId: "0199b000-0000-7000-8000-0000000000c5", papel: "cliente" as const }, canal: "agendamentos", comSom: true });

  it("envia em lotes de 100, com o token de acesso no cabeçalho, e devolve os tickets na ordem", async () => {
    const chamadas: { url: string; corpo: unknown[]; autorizacao: string | null }[] = [];
    const buscar: typeof fetch = async (url, init) => {
      const corpo = JSON.parse(String(init?.body)) as { to: string }[];
      chamadas.push({ url: String(url), corpo, autorizacao: new Headers(init?.headers).get("authorization") });
      const data = corpo.map((item) => (item.to === "ExponentPushToken[t3]" ? { status: "error", message: "x", details: { error: "DeviceNotRegistered" } } : { status: "ok", id: `id-${item.to}` }));
      return new Response(JSON.stringify({ data }), { status: 200 });
    };
    const tickets = await criarProvedorExpo({ tokenDeAcesso: "segredo", buscar }).enviar(Array.from({ length: 150 }, (_, i) => mensagem(i)));
    assert.deepEqual(chamadas.map((chamada) => chamada.corpo.length), [100, 50]);
    assert.equal(chamadas[0]?.autorizacao, "Bearer segredo");
    assert.equal(tickets.length, 150);
    assert.deepEqual(tickets[3], { status: "erro", erro: "DeviceNotRegistered" });
    assert.deepEqual(tickets[4], { status: "ok", id: "id-ExponentPushToken[t4]" });
    assert.deepEqual(chamadas[0]?.corpo[0], { to: "ExponentPushToken[t0]", title: "x", body: "y", data: mensagem(0).dados, channelId: "agendamentos", priority: "high", sound: "default" });
  });

  it("sem som: vai ao canal sem som e não pede som (o campo só vale onde não há canal)", async () => {
    let corpo: Record<string, unknown>[] = [];
    const buscar: typeof fetch = async (_url, init) => {
      corpo = JSON.parse(String(init?.body)) as Record<string, unknown>[];
      return new Response(JSON.stringify({ data: [{ status: "ok", id: "a" }] }), { status: 200 });
    };
    await criarProvedorExpo({ buscar }).enviar([{ ...mensagem(0), canal: CANAIS_PUSH.agendamentosSemSom.id, comSom: false }]);
    assert.equal(corpo[0]?.channelId, CANAIS_PUSH.agendamentosSemSom.id);
    assert.equal("sound" in (corpo[0] ?? {}), false);
    assert.equal(corpo[0]?.priority, "high", "sem som continua chegando com o app fechado");
  });

  it("resposta de erro HTTP ou fora do formato vira exceção (quem chama só registra)", async () => {
    const quebrado: typeof fetch = async () => new Response("{}", { status: 500 });
    await assert.rejects(criarProvedorExpo({ buscar: quebrado }).enviar([mensagem(1)]));
    const estranho: typeof fetch = async () => new Response(JSON.stringify({ errors: [{ code: "X" }] }), { status: 200 });
    await assert.rejects(criarProvedorExpo({ buscar: estranho }).enviar([mensagem(1)]));
  });

  it("recibos: devolve o estado de cada id consultado", async () => {
    const buscar: typeof fetch = async () => new Response(JSON.stringify({ data: { a: { status: "ok" }, b: { status: "error", message: "m", details: { error: "DeviceNotRegistered" } } } }), { status: 200 });
    const recibos = await criarProvedorExpo({ buscar }).consultarRecibos(["a", "b"]);
    assert.deepEqual([...recibos], [["a", { status: "ok" }], ["b", { status: "erro", erro: "DeviceNotRegistered" }]]);
  });
});
