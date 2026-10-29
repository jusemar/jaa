import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FLUXO_STATUS_PEDIDO,
  ROTULO_ACAO_AVANCAR,
  ROTULO_STATUS_PEDIDO,
  montarTimelinePedido,
  motivoCancelamentoSchema,
  podeCancelarPedido,
  proximoStatusPedido,
  statusPedidoTerminal,
  type EventoStatusPedido,
  type StatusPedido,
} from "./status-pedido.ts";

const evento = (status: StatusPedido, hora: string, motivo: string | null = null): EventoStatusPedido => ({
  id: `01a0a394-6225-75f2-b809-b26909935${status.length}12`,
  status,
  ocorridoEm: `2026-09-15T${hora}:00.000Z`,
  motivo,
});

describe("máquina de estados do Pedido", () => {
  it("avança um passo por vez, na ordem do fluxo operacional", () => {
    const caminho: StatusPedido[] = [];
    let atual: StatusPedido | null = "recebido";
    while (atual) {
      caminho.push(atual);
      atual = proximoStatusPedido(atual);
    }
    assert.deepEqual(caminho, [...FLUXO_STATUS_PEDIDO]);
  });

  it("entregue e cancelado são terminais: não avançam nem podem ser cancelados", () => {
    for (const terminal of ["entregue", "cancelado"] as const) {
      assert.equal(statusPedidoTerminal(terminal), true);
      assert.equal(proximoStatusPedido(terminal), null);
      assert.equal(ROTULO_ACAO_AVANCAR[terminal], null);
      assert.equal(podeCancelarPedido(terminal), false);
    }
  });

  it("todo estado não terminal pode ser cancelado; pronto avança apenas pela saída", () => {
    for (const status of FLUXO_STATUS_PEDIDO.filter((etapa) => etapa !== "entregue")) {
      assert.equal(podeCancelarPedido(status), true, status);
      assert.equal(status === "pronto" ? ROTULO_ACAO_AVANCAR[status] : typeof ROTULO_ACAO_AVANCAR[status], status === "pronto" ? null : "string", status);
      assert.equal(proximoStatusPedido(status) !== null, true, status);
    }
  });

  it("todo status tem rótulo em português natural", () => {
    assert.equal(ROTULO_STATUS_PEDIDO.recebido, "Pedido recebido");
    assert.equal(ROTULO_STATUS_PEDIDO.em_preparacao, "Em preparação");
    assert.equal(ROTULO_STATUS_PEDIDO.cancelado, "Pedido cancelado");
  });

  it("motivo do cancelamento é texto curto obrigatório", () => {
    assert.equal(motivoCancelamentoSchema.safeParse("Produto indisponível").success, true);
    assert.equal(motivoCancelamentoSchema.safeParse("  ").success, false);
    assert.equal(motivoCancelamentoSchema.safeParse("x".repeat(201)).success, false);
  });
});

describe("timeline do pedido", () => {
  it("separa concluídas, atual e futuras — e não inventa horário para o que não aconteceu", () => {
    const timeline = montarTimelinePedido("em_preparacao", [evento("recebido", "12:00"), evento("confirmado", "12:05"), evento("em_preparacao", "12:09")]);

    assert.deepEqual(
      timeline.map((etapa) => [etapa.status, etapa.situacao]),
      [
        ["recebido", "concluida"],
        ["em_preparacao", "atual"],
        ["pronto", "futura"],
        ["saiu_para_entrega", "futura"],
        ["entregue", "futura"],
      ],
    );
    assert.equal(timeline[0]?.ocorridoEm, "2026-09-15T12:05:00.000Z");
    assert.equal(timeline.every((etapa) => etapa.situacao !== "futura" || etapa.ocorridoEm === null), true);
  });

  it("pedido entregue termina a timeline sem etapas futuras", () => {
    const timeline = montarTimelinePedido("entregue", FLUXO_STATUS_PEDIDO.map((status, indice) => evento(status, `1${indice}:00`)));
    assert.equal(timeline.length, FLUXO_STATUS_PEDIDO.length);
    assert.deepEqual(timeline.at(-1)?.status, "entregue");
    assert.equal(timeline.at(-1)?.situacao, "atual");
  });

  it("pedido cancelado não continua desenhando o fluxo: encerra em cancelado", () => {
    const timeline = montarTimelinePedido("cancelado", [evento("recebido", "12:00"), evento("confirmado", "12:05"), evento("cancelado", "12:20", "Produto indisponível")]);

    assert.deepEqual(
      timeline.map((etapa) => [etapa.status, etapa.situacao]),
      [
        ["recebido", "concluida"],
        ["cancelado", "atual"],
      ],
    );
    assert.equal(timeline.some((etapa) => etapa.situacao === "futura"), false);
  });
});

describe("modalidade RETIRADA: mesmos status, sem as etapas de rua", () => {
  it("recebido → em preparação → pronto → entregue (exibido como Retirado)", async () => {
    const { proximoStatusPedido, rotuloAcaoAvancar, rotuloStatusPedidoCliente, explicacaoStatusPedidoCliente, fluxoStatusPedido } = await import("./status-pedido.ts");
    assert.deepEqual([...fluxoStatusPedido("retirada")], ["recebido", "em_preparacao", "pronto", "entregue"]);
    assert.equal(proximoStatusPedido("pronto", "retirada"), "entregue");
    assert.equal(proximoStatusPedido("pronto"), "saiu_para_entrega");
    assert.equal(proximoStatusPedido("saiu_para_entrega", "retirada"), null);
    assert.equal(rotuloAcaoAvancar("pronto", "retirada"), "Marcar como retirado");
    assert.equal(rotuloAcaoAvancar("pronto"), null);
    assert.equal(rotuloStatusPedidoCliente("pronto", "retirada"), "Pronto para retirada");
    assert.equal(rotuloStatusPedidoCliente("entregue", "retirada"), "Retirado");
    assert.match(explicacaoStatusPedidoCliente("pronto", "retirada"), /retirar no local/);
  });

  it("a timeline da retirada não desenha 'Saiu para entrega'", async () => {
    const { montarTimelineAcompanhamento } = await import("./status-pedido.ts");
    const etapas = montarTimelineAcompanhamento("em_preparacao", [], "retirada");
    assert.deepEqual(etapas.map((etapa) => etapa.status), ["recebido", "em_preparacao", "pronto", "entregue"]);
  });
});
