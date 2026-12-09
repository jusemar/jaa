import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gruposDasConfiguracoes, secaoValida } from "./configuracoes.ts";

const mapa = (capacidades: Parameters<typeof gruposDasConfiguracoes>[0]) => gruposDasConfiguracoes(capacidades).map((grupo) => [grupo.titulo, grupo.secoes]);

describe("Configurações da empresa: grupos conforme as capacidades", () => {
  it("alimentação com Compra Rápida e entrega: empresa, funcionamento e personalização", () => {
    assert.deepEqual(mapa(["catalogo", "pedidos", "entrega", "retirada", "compra_rapida"]), [
      ["Empresa", ["dados", "privacidade", "horarios"]],
      ["Funcionamento", ["recursos", "entrega", "pagamentos"]],
      ["Personalização", ["aparencia", "qr-code"]],
    ]);
  });

  it("serviços (agenda e equipe, sem pedidos): nada de horário de pedidos, pagamentos, aparência ou QR Code", () => {
    assert.deepEqual(mapa(["agenda", "equipe"]), [
      ["Empresa", ["dados", "privacidade"]],
      ["Funcionamento", ["recursos", "agenda"]],
      ["Administração", ["equipe"]],
    ]);
  });

  it("sem capacidade nenhuma: o essencial continua (dados, privacidade, recursos)", () => {
    assert.deepEqual(mapa([]), [
      ["Empresa", ["dados", "privacidade"]],
      ["Funcionamento", ["recursos"]],
    ]);
  });

  it("seção guardada que deixou de existir (recurso desligado) cai na primeira", () => {
    const grupos = gruposDasConfiguracoes(["pedidos"]);
    assert.equal(secaoValida(grupos, "aparencia"), "dados");
    assert.equal(secaoValida(grupos, "horarios"), "horarios");
    assert.equal(secaoValida(grupos, null), "dados");
  });
});
