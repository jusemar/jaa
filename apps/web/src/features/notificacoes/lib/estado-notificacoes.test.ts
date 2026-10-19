import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Notificacao } from "@jaa/contratos";
import { estadoVazio, marcarTodasLidas, receberNotificacao, rotuloContador } from "./estado-notificacoes";

const aviso = (id: string, lida = false): Notificacao => ({ id, tipo: "agendamento_novo", titulo: "Novo agendamento", texto: "x", agendamento: { id: "a", papel: "profissional" }, lida, criadoEm: "2026-10-15T12:00:00.000Z" });

describe("estado dos avisos", () => {
  it("o que chega em tempo real entra no topo uma vez só e conta como não lido", () => {
    let estado = receberNotificacao(estadoVazio, aviso("1"));
    estado = receberNotificacao(estado, aviso("2"));
    estado = receberNotificacao(estado, aviso("2"));
    assert.deepEqual(estado.itens.map((item) => item.id), ["2", "1"]);
    assert.equal(estado.naoLidas, 2);
  });

  it("abrir a lista marca todas como lidas; contador curto", () => {
    const estado = marcarTodasLidas(receberNotificacao(estadoVazio, aviso("1")));
    assert.equal(estado.naoLidas, 0);
    assert.ok(estado.itens.every((item) => item.lida));
    assert.equal(rotuloContador(3), "3");
    assert.equal(rotuloContador(12), "9+");
  });
});
