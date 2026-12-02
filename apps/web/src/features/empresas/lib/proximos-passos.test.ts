import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { proximosPassosDaEmpresa } from "./proximos-passos";

describe("depois de criar a empresa", () => {
  it("próximos passos seguem o que a empresa usa", () => {
    assert.deepEqual(proximosPassosDaEmpresa(["agenda", "equipe"], "servicos").map((passo) => [passo.id, passo.area]), [["servicos", "agenda"], ["equipe", "equipe"], ["recursos", "perfil"]]);
    assert.deepEqual(proximosPassosDaEmpresa(["catalogo", "pedidos", "entrega"], "alimentacao").map((passo) => passo.titulo), ["Montar o cardápio", "Revisar recursos e perfil"]);
    assert.equal(proximosPassosDaEmpresa(["catalogo"], "comercio")[0]?.titulo, "Cadastrar produtos");
  });

  it("confirma, mostra o Link do Jaa copiável e leva a agir como a empresa (sem assistente obrigatório)", () => {
    const area = readFileSync(new URL("../components/area-empresas.tsx", import.meta.url), "utf8");
    assert.ok(area.includes("foi criada"));
    assert.ok(area.includes("<LinkDoJaa nomeUsuario={empresa.nomeUsuario} />"));
    assert.ok(area.includes("Administrar {empresa.nome}"));
    assert.ok(area.includes("aoAdministrar(empresa, passo.area)"));
    assert.ok(!area.includes("/loja/"));
    const app = readFileSync(new URL("../../../components/navegacao/app-jaa.tsx", import.meta.url), "utf8");
    const administrar = app.slice(app.indexOf("async function administrarEmpresa"));
    assert.ok(administrar.indexOf("await identidades.selecionar(identidadeId)") < administrar.indexOf("abrir(area)"), "troca (conferida no servidor) e só então abre a área");
    assert.ok(administrar.includes("Agora você está agindo como"));
  });

  it("Recursos conforme o tipo: principais primeiro, outros recolhidos, e onde configurar Agenda e Equipe", () => {
    const recursos = readFileSync(new URL("../components/recursos-da-empresa.tsx", import.meta.url), "utf8");
    assert.ok(recursos.includes("organizarRecursos(empresa.capacidades, segmento)"));
    assert.ok(recursos.includes("data-outros-recursos"));
    assert.ok(recursos.includes("descricaoCapacidade(capacidade, segmento)"));
    assert.ok(recursos.includes("Menu Agenda → Serviços"));
    assert.ok(recursos.includes('aoAbrirArea("equipe")'));
  });
});
