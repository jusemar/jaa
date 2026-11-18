import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CANAIS_PUSH,
  dadosPushSchema,
  registrarDispositivoPushEntradaSchema,
  TEXTO_PUSH_NOVA_MENSAGEM,
  TIPOS_NOTIFICACAO,
  TITULO_PUSH_NOVA_MENSAGEM,
  type Notificacao,
} from "@jaa/contratos";
import type { NotificacaoNovaMensagem } from "../src/features/mensagens/lib/eventos-mensagens.js";
import { avisoDeNotificacaoJaa, avisoDeNovaMensagem } from "../src/features/push/lib/avisos-push.js";
import { criarProvedorExpo } from "../src/features/push/lib/provedor-expo.js";
import type { AlvoPush } from "../src/features/push/repositorios/repositorio-dispositivos-push.js";
import { carregarAmbiente } from "../src/lib/ambiente.js";

/* Peças puras do push: ambiente, contrato, o que cada aviso diz e o adaptador HTTP do Expo (sem rede: fetch falso). */

const variaveisValidas = {
  NODE_ENV: "development",
  DATABASE_URL: "postgres://localhost/jaa",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3333",
  ORIGENS_WEB_PERMITIDAS: "http://localhost:3000",
  OTP_ENTREGA: "desenvolvimento",
};

describe("ambiente do push", () => {
  it("ausente = desativado (nenhuma chamada externa); só 'desativado' e 'expo' são aceitos", () => {
    assert.equal(carregarAmbiente(variaveisValidas).PUSH_ENTREGA, "desativado");
    assert.equal(carregarAmbiente({ ...variaveisValidas, PUSH_ENTREGA: "expo" }).PUSH_ENTREGA, "expo");
    assert.throws(() => carregarAmbiente({ ...variaveisValidas, PUSH_ENTREGA: "firebase" }), /PUSH_ENTREGA/);
  });

  it("EXPO_ACCESS_TOKEN é opcional, mesmo com o push ligado", () => {
    assert.equal(carregarAmbiente({ ...variaveisValidas, PUSH_ENTREGA: "expo" }).EXPO_ACCESS_TOKEN, undefined);
  });
});


describe("contrato do registro do aparelho", () => {
  const valido = { instalacaoId: "0199b000-0000-7000-8000-0000000000c1", token: "ExponentPushToken[abc_-1]", plataforma: "android" };

  it("aceita Expo Push Token; recusa outro formato, campo a mais e plataforma desconhecida", () => {
    assert.ok(registrarDispositivoPushEntradaSchema.safeParse(valido).success);
    assert.ok(registrarDispositivoPushEntradaSchema.safeParse({ ...valido, token: "ExpoPushToken[x]" }).success);
    for (const invalido of [{ ...valido, token: "fcm-token-cru" }, { ...valido, usuarioId: "u" }, { ...valido, plataforma: "web" }, { ...valido, instalacaoId: "1" }]) {
      assert.equal(registrarDispositivoPushEntradaSchema.safeParse(invalido).success, false, JSON.stringify(invalido));
    }
  });
});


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
const alvo = (extra: Partial<AlvoPush> = {}): AlvoPush => ({ dispositivoId: "d", token: "t", usuarioId: "u", identidadeId: "0199b000-0000-7000-8000-0000000000c4", somMensagens: true, somAgendamentos: true, ...extra });

describe("o que o push de mensagem diz (o formato dos APKs instalados)", () => {
  it("texto FIXO para qualquer tipo de mensagem: nunca o conteúdo nem o autor", () => {
    for (const tipo of ["texto", "imagem", "audio", "pedido"] as const) {
      const aviso = avisoDeNovaMensagem(evento(tipo), alvo());
      assert.deepEqual([aviso.titulo, aviso.texto], [TITULO_PUSH_NOVA_MENSAGEM, TEXTO_PUSH_NOVA_MENSAGEM]);
      assert.ok(!JSON.stringify(aviso).includes("conteúdo privado") && !JSON.stringify(aviso).includes("Ana"), tipo);
    }
  });

  it("`data` de mensagem é EXATAMENTE `{ v: 1, evento: \"nova-mensagem\", identidadeId, conversaId }` (o APK 0.7.0 só conhece este)", () => {
    const aviso = avisoDeNovaMensagem(evento("texto"), alvo());
    assert.deepEqual(aviso.dados, { v: 1, evento: "nova-mensagem", identidadeId: "0199b000-0000-7000-8000-0000000000c4", conversaId: "0199b000-0000-7000-8000-0000000000c1" });
  });

  it("agendamento é uma variante NOVA de `evento`: o app antigo não a reconhece (ignora o toque), nunca abre o lugar errado", () => {
    const antigo = (bruto: unknown) => {
      const dados = bruto as { v?: unknown; evento?: unknown };
      return dados.v === 1 && dados.evento === "nova-mensagem";
    };
    const agendamento = { v: 1, evento: "agendamento", identidadeId: "0199b000-0000-7000-8000-0000000000c4", agendamentoId: "0199b000-0000-7000-8000-0000000000c6", papel: "cliente" };
    assert.ok(dadosPushSchema.safeParse(agendamento).success);
    assert.equal(antigo(agendamento), false);
    assert.equal(dadosPushSchema.safeParse({ ...agendamento, evento: "outro" }).success, false);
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

  it("som de mensagens desligado: só as mensagens vão ao canal sem som; agendamento segue com som", () => {
    const semSom = alvo({ somMensagens: false });
    assert.deepEqual([avisoDeNovaMensagem(evento("audio"), semSom).canal, avisoDeNovaMensagem(evento("audio"), semSom).comSom], [CANAIS_PUSH.mensagensSemSom.id, false]);
    assert.equal(avisoDeNotificacaoJaa(notificacao, semSom).canal, CANAIS_PUSH.agendamentos.id);
  });

  it("som de agendamentos desligado: só os agendamentos vão ao canal sem som", () => {
    const semSom = alvo({ somAgendamentos: false });
    assert.deepEqual([avisoDeNotificacaoJaa(notificacao, semSom).canal, avisoDeNotificacaoJaa(notificacao, semSom).comSom], [CANAIS_PUSH.agendamentosSemSom.id, false]);
    assert.equal(avisoDeNovaMensagem(evento("texto"), semSom).canal, CANAIS_PUSH.mensagens.id);
  });
});


describe("provedor Expo (HTTP)", () => {
  const mensagem = (indice: number) => ({ token: `ExponentPushToken[t${indice}]`, titulo: "x", texto: "y", dados: { v: 1 as const, evento: "agendamento" as const, identidadeId: "0199b000-0000-7000-8000-0000000000c4", agendamentoId: "0199b000-0000-7000-8000-0000000000c5", papel: "cliente" as const }, canal: "agendamentos", comSom: true });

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

  it("sem token de acesso: nenhum cabeçalho de autorização", async () => {
    let autorizacao: string | null = "x";
    const buscar: typeof fetch = async (_url, init) => {
      autorizacao = new Headers(init?.headers).get("authorization");
      return new Response(JSON.stringify({ data: [{ status: "ok", id: "a" }] }), { status: 200 });
    };
    await criarProvedorExpo({ buscar }).enviar([mensagem(0)]);
    assert.equal(autorizacao, null);
  });

  it("resposta de erro HTTP ou fora do formato vira exceção sem o token na mensagem (quem chama só registra)", async () => {
    const quebrado: typeof fetch = async () => new Response("{}", { status: 500 });
    await assert.rejects(criarProvedorExpo({ tokenDeAcesso: "segredo", buscar: quebrado }).enviar([mensagem(1)]), (erro: Error) => !erro.message.includes("segredo") && !erro.message.includes("ExponentPushToken"));
    const estranho: typeof fetch = async () => new Response(JSON.stringify({ errors: [{ code: "X" }] }), { status: 200 });
    await assert.rejects(criarProvedorExpo({ buscar: estranho }).enviar([mensagem(1)]));
  });

  it("recibos: devolve o estado de cada id consultado", async () => {
    const buscar: typeof fetch = async () => new Response(JSON.stringify({ data: { a: { status: "ok" }, b: { status: "error", message: "m", details: { error: "DeviceNotRegistered" } } } }), { status: 200 });
    const recibos = await criarProvedorExpo({ buscar }).consultarRecibos(["a", "b"]);
    assert.deepEqual([...recibos], [["a", { status: "ok" }], ["b", { status: "erro", erro: "DeviceNotRegistered" }]]);
  });
});
