import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { atualizarPreferenciasPushEntradaSchema, CANAIS_PUSH, canalPush, dadosPushSchema, PREFERENCIAS_PUSH_PADRAO, registrarDispositivoPushEntradaSchema } from "./push.ts";

const ID = "0199b000-0000-7000-8000-000000000001";

describe("contrato do push", () => {
  it("registro: instalação UUID, Expo Push Token e plataforma; nada de conta no corpo", () => {
    assert.ok(registrarDispositivoPushEntradaSchema.safeParse({ instalacaoId: ID, token: "ExponentPushToken[abc-123_X]", plataforma: "android" }).success);
    assert.ok(registrarDispositivoPushEntradaSchema.safeParse({ instalacaoId: ID, token: "ExpoPushToken[abc]", plataforma: "ios" }).success);
    for (const invalido of [
      { instalacaoId: ID, token: "fcm-token-cru", plataforma: "android" },
      { instalacaoId: "x", token: "ExponentPushToken[a]", plataforma: "android" },
      { instalacaoId: ID, token: "ExponentPushToken[a]", plataforma: "web" },
      { instalacaoId: ID, token: "ExponentPushToken[a]", plataforma: "android", usuarioId: "outra-conta" },
    ]) {
      assert.equal(registrarDispositivoPushEntradaSchema.safeParse(invalido).success, false, JSON.stringify(invalido));
    }
  });

  it("dados do toque: versão 1, conversa ou agendamento; versão/destino desconhecidos são recusados", () => {
    const conversa = { v: 1, destino: "conversa", identidadeId: ID, conversaId: ID, outra: { identidadeId: ID, tipo: "pessoal", nomeExibicao: "Ana", nomeUsuario: "ana" } };
    const agendamento = { v: 1, destino: "agendamento", identidadeId: ID, agendamentoId: ID, papel: "cliente" };
    assert.ok(dadosPushSchema.safeParse(conversa).success);
    assert.ok(dadosPushSchema.safeParse(agendamento).success);
    assert.equal(dadosPushSchema.safeParse({ ...conversa, v: 2 }).success, false);
    assert.equal(dadosPushSchema.safeParse({ ...agendamento, destino: "pedido" }).success, false);
    assert.equal(dadosPushSchema.safeParse({ ...conversa, conversaId: "../../admin" }).success, false);
  });

  it("som: padrão LIGADO nas duas categorias; cada categoria tem o canal com som e o sem som", () => {
    assert.deepEqual(PREFERENCIAS_PUSH_PADRAO, { somMensagens: true, somAgendamentos: true });
    assert.equal(canalPush("mensagens", true), "mensagens", "o id original continua sendo o com som");
    assert.equal(canalPush("agendamentos", true), "agendamentos");
    assert.equal(canalPush("mensagens", false), CANAIS_PUSH.mensagensSemSom.id);
    assert.equal(canalPush("agendamentos", false), CANAIS_PUSH.agendamentosSemSom.id);
    assert.equal(new Set(Object.values(CANAIS_PUSH).map((canal) => canal.id)).size, 4, "ids distintos");
  });

  it("atualizar preferências: uma ou as duas; vazio, tipo errado ou campo estranho são recusados", () => {
    assert.ok(atualizarPreferenciasPushEntradaSchema.safeParse({ somMensagens: false }).success);
    assert.ok(atualizarPreferenciasPushEntradaSchema.safeParse({ somMensagens: true, somAgendamentos: false }).success);
    for (const invalido of [{}, { somMensagens: "nao" }, { somMensagens: false, usuarioId: "outra-conta" }]) {
      assert.equal(atualizarPreferenciasPushEntradaSchema.safeParse(invalido).success, false, JSON.stringify(invalido));
    }
  });
});
