import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OperacaoAtendimento } from "@jaa/contratos";
import { acaoPrincipal, horaValida, rotuloEtapa, textoAtraso } from "./apresentacao-atendimento";

const operacao = (etapa: OperacaoAtendimento["etapa"], acoes: OperacaoAtendimento["acoes"]) => ({ operacao: { etapa, acoes } as OperacaoAtendimento });

describe("operação do atendimento na tela", () => {
  it("a próxima ação é uma só, e só o que o servidor permite", () => {
    assert.equal(acaoPrincipal(operacao("agendado", ["cheguei"])), "cheguei");
    assert.equal(acaoPrincipal(operacao("agendado", ["registrar_chegada", "iniciar"])), "registrar_chegada");
    assert.equal(acaoPrincipal(operacao("chegou", ["iniciar", "concluir"])), "iniciar");
    assert.equal(acaoPrincipal(operacao("em_atendimento", ["concluir", "servico_extra"])), "concluir");
    assert.equal(acaoPrincipal(operacao("concluido", ["agendar_retorno"])), null);
    assert.equal(acaoPrincipal(operacao("agendado", [])), null);
    assert.equal(acaoPrincipal({}), null, "resposta sem operação (API antiga) não quebra");
  });
  it("etapa em palavras: para o cliente é 'Você chegou'; desfecho fica com o status", () => {
    assert.equal(rotuloEtapa("chegou", "cliente"), "Você chegou");
    assert.equal(rotuloEtapa("chegou", "empresa"), "Chegou");
    assert.equal(rotuloEtapa("em_atendimento", "profissional"), "Em atendimento");
    for (const etapa of ["agendado", "concluido", "cancelado", "nao_compareceu"] as const) assert.equal(rotuloEtapa(etapa, "empresa"), null);
  });
  it("atraso em uma frase, sem dizer de quem", () => {
    assert.equal(textoAtraso(null, "cliente"), null);
    assert.equal(textoAtraso(0, "empresa"), null);
    assert.match(textoAtraso(10, "cliente") ?? "", /pode atrasar cerca de 10 min/);
    assert.equal(textoAtraso(10, "empresa"), "Passando 10 min do previsto.");
  });
  it("hora digitada", () => {
    assert.ok(horaValida("14:30"));
    for (const invalida of ["24:00", "9:30", "14:60", ""]) assert.ok(!horaValida(invalida));
  });
});
