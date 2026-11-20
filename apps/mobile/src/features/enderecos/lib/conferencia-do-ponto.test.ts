import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/*
 * Aviso de localização nos MAPAS do app (checkout e Meus endereços): a mesma regra da Web (@jaa/contratos),
 * pelo mesmo hook. Só avisa: o segundo toque salva assim mesmo, e falha da conferência nunca impede salvar.
 */
const fonte = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");
const HOOK = fonte("../hooks/use-conferencia-do-ponto.ts");

describe("conferência do ponto no app", () => {
  it("o hook usa a decisão comum e confirma quando a conferência falha", () => {
    assert.ok(HOOK.includes('passoAoConfirmar(conferencia, alvo) === "confirmar"'));
    assert.ok(HOOK.includes("const aviso: AvisoLocalizacao | null = resposta.ok ? resposta.dados.aviso : null;"), "falha = sem aviso");
    assert.ok(HOOK.includes("if (!aviso && !mudou) aoConfirmar(alvo);"), "não salva um ponto que a pessoa já mudou");
    assert.ok(HOOK.includes("conferirAoAbrir ? ponto : null"), "ponto já salvo é conferido ao abrir");
  });

  for (const [nome, caminho] of [["checkout", "../components/confirmar-ponto-entrega.tsx"], ["Meus endereços", "../components/confirmar-ponto-do-endereco.tsx"]] as const) {
    it(`${nome}: mostra o aviso e troca o botão para "Salvar assim mesmo"`, () => {
      const mapa = fonte(caminho);
      assert.ok(mapa.includes("useConferenciaDoPonto({ endereco, ponto, conferirAoAbrir })"));
      assert.ok(mapa.includes("textoAvisoLocalizacao(conferencia.aviso)"));
      assert.ok(mapa.includes('conferencia.aviso ? "Salvar assim mesmo"'));
      assert.ok(mapa.includes("conferencia.confirmar(ponto, aoConfirmar)"));
    });
  }

  it("quem abre o mapa sobre um ponto já confirmado pede a conferência ao abrir", () => {
    assert.ok(fonte("../components/etapa-endereco-entrega.tsx").includes("pontoSalvo: salvo !== null"));
    assert.ok(fonte("../components/meus-enderecos.tsx").includes("pontoSalvo: true"));
  });
});
