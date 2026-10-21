import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { textoJanelaAgendamento } from "./agenda.ts";

// A janela em palavras: dias corridos à frente COM hoje (7 = hoje até hoje + 7). Nunca "N dias disponíveis".
describe("texto da janela de marcação", () => {
  it("hoje e os próximos N dias; 1 = hoje e amanhã", () => {
    assert.deepEqual([1, 7, 30].map(textoJanelaAgendamento), ["hoje e amanhã", "hoje e os próximos 7 dias", "hoje e os próximos 30 dias"]);
  });
});
