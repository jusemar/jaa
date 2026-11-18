/// <reference types="node" />
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { apresentacaoDoGatilho, avisoDeContexto } from "./gatilho-identidade.ts";

const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");
const NOME_LONGO = "Distribuidora de Bebidas e Conveniência Nossa Senhora Aparecida do Bairro Santa Efigênia Ltda";

describe("cabeçalho do app: avatar da identidade ativa, sem o nome", () => {
  it("pessoa: nenhum selo; o nome só no rótulo do leitor de tela", () => {
    assert.deepEqual(apresentacaoDoGatilho({ tipo: "pessoal", nomeExibicao: "Junior" }), { rotuloAcessivel: "Agindo como Junior. Trocar identidade", selo: null });
  });

  it("empresa → selo 'Empresa'; Suporte oficial → 'Suporte'; sem identidade ainda → só 'Trocar identidade'", () => {
    assert.equal(apresentacaoDoGatilho({ tipo: "empresarial", nomeExibicao: "Restaurante Mineiro" }).selo, "Empresa");
    assert.equal(apresentacaoDoGatilho({ tipo: "empresarial", nomeExibicao: "Suporte", oficial: "suporte" }).selo, "Suporte");
    assert.equal(apresentacaoDoGatilho({ tipo: "empresarial", nomeExibicao: "Suporte", oficial: "suporte" }).rotuloAcessivel, "Agindo como Suporte (suporte). Trocar identidade");
    assert.deepEqual(apresentacaoDoGatilho(null), { rotuloAcessivel: "Trocar identidade", selo: null });
  });

  it("nome enorme não muda nada visível: o selo é fixo e curto", () => {
    const visivel = apresentacaoDoGatilho({ tipo: "empresarial", nomeExibicao: NOME_LONGO }).selo;
    assert.equal(visivel, "Empresa");
    assert.ok((visivel ?? "").length <= 8);
  });

  it("o lembrete de isolamento da empresa vai para DENTRO do seletor (com o nome); pessoa não tem", () => {
    assert.equal(avisoDeContexto({ tipo: "empresarial", nomeExibicao: "Restaurante Mineiro" }), "Você responde como Restaurante Mineiro. Suas conversas pessoais não aparecem aqui.");
    assert.equal(avisoDeContexto({ tipo: "pessoal", nomeExibicao: "Junior" }), null);
    assert.equal(avisoDeContexto(null), null);
  });

  it("a barra do topo não desenha nome nem 'Sair' e tem altura fixa; o gatilho do seletor não desenha o nome", () => {
    const barra = ler("../../../components/navegacao/barra-topo.tsx");
    for (const proibido of ["nomeExibicao", "useSairDaConta", 'rotulo="Sair"', "Você responde como"]) assert.ok(!barra.includes(proibido), proibido);
    assert.match(barra, /height: ALTURA_BARRA_TOPO/);
    assert.match(barra, /<BotaoAjuda \/>/);
    assert.match(barra, /<SinoAvisos \/>/);

    const seletor = ler("../components/seletor-identidade.tsx");
    const gatilho = seletor.slice(seletor.indexOf("<Pressable"), seletor.indexOf("</Pressable>"));
    assert.ok(gatilho.includes("<AvatarIdentidade") && gatilho.includes('nome="expandir"'));
    assert.ok(!gatilho.includes("nomeExibicao"), "o nome não volta ao cabeçalho");
    // Na lista, cada identidade continua identificada por nome e @usuario.
    assert.ok(seletor.includes("{identidade.nomeExibicao}") && seletor.includes("@{identidade.nomeUsuario}"));
  });

  it("um cabeçalho só: Tela (todas as áreas) e a lista de Conversas usam a mesma BarraTopo", () => {
    assert.match(ler("../../../components/ui/tela.tsx"), /<BarraTopo \/>/);
    assert.match(ler("../../conversas/components/tela-conversas.tsx"), /<BarraTopo \/>/);
  });

  it("'Sair da conta' está no Perfil (pessoa e empresa, e também quando o perfil não carrega)", () => {
    const perfil = ler("../../perfil/components/tela-perfil.tsx");
    assert.equal(perfil.match(/<SairDaConta \/>/g)?.length, 2);
    assert.match(ler("../../conta/components/sair-da-conta.tsx"), /useSairDaConta\(\)/);
  });
});
