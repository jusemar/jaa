import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAXIMO_NOTIFICACOES, TEXTO_RETENCAO_NOTIFICACOES, type Notificacao } from "@jaa/contratos";
import { readFileSync } from "node:fs";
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

  it("retenção: com 20 na tela, a nova entra no topo e a mais antiga sai; se ela não estava lida, deixa de contar", () => {
    let estado = estadoVazio;
    estado = receberNotificacao(estado, aviso("antiga", false));
    for (let i = 1; i < MAXIMO_NOTIFICACOES; i += 1) estado = receberNotificacao(estado, aviso(`n${i}`, true));
    assert.deepEqual([estado.itens.length, estado.naoLidas], [20, 1]);
    estado = receberNotificacao(estado, aviso("nova"));
    assert.equal(estado.itens.length, 20);
    assert.equal(estado.itens[0]?.id, "nova");
    assert.ok(!estado.itens.some((item) => item.id === "antiga"));
    assert.equal(estado.naoLidas, 1, "só a nova: sem contagem fantasma");
  });

  it("o painel diz a política, uma vez, e não pagina", () => {
    const sino = readFileSync(new URL("../components/sino-avisos.tsx", import.meta.url), "utf8");
    assert.equal(TEXTO_RETENCAO_NOTIFICACOES, "Exibimos suas 20 notificações mais recentes, por até 30 dias.");
    assert.equal(sino.split("{TEXTO_RETENCAO_NOTIFICACOES}").length, 2, "uma vez só, fora dos itens");
    for (const paginacao of ["proximoCursor", "antesDe", "Carregar mais", "onEndReached"]) assert.ok(!sino.includes(paginacao), paginacao);
  });
});
