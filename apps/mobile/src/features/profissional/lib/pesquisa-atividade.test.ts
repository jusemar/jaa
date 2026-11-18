import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { RASCUNHO_ATIVIDADE_NAO_ENCONTRADA, type AtividadeSugerida, type ServicoCatalogo } from "@jaa/contratos";
import { detalheDaSugestao, devePesquisarAtividade, mensagemPesquisaAtividade, sugestoesEscolhiveis, TEXTO_ATIVIDADE_NAO_ENCONTRADA } from "./pesquisa-atividade.ts";

const sugestao = (extra: Partial<AtividadeSugerida> = {}): AtividadeSugerida => ({ id: "0199b000-0002-7000-8000-000000000002", nome: "Manicure e pedicure", categoriaNome: "Beleza", termoEncontrado: "Manicure e pedicure", ...extra });
const servico = (id: string): ServicoCatalogo => ({ id, slug: "x", nome: "X", categoriaId: "0199b000-0000-7000-8000-000000000002", especialidades: [], atributos: [] });

describe("pesquisa de atividade (apresentação)", () => {
  it("campo vazio ou com 1 letra só orienta — não pesquisa nem despeja o catálogo", () => {
    for (const texto of ["", " ", "c", " c "]) {
      assert.equal(devePesquisarAtividade(texto), false, texto);
      assert.match(mensagemPesquisaAtividade(texto, "ocioso", 0) ?? "", /^Digite o nome da sua atividade/);
    }
    assert.equal(devePesquisarAtividade("ca"), true);
  });

  it("buscando, erro e nada encontrado têm cada um sua mensagem; com sugestões, nenhuma", () => {
    assert.equal(mensagemPesquisaAtividade("cabel", "buscando", 0), "Buscando…");
    assert.equal(mensagemPesquisaAtividade("cabel", "buscando", 2), null, "não pisca enquanto refina");
    assert.equal(mensagemPesquisaAtividade("cabel", "erro", 0), "Não foi possível buscar agora. Tente de novo.");
    assert.equal(mensagemPesquisaAtividade("  encantador   de serpentes ", "pronto", 0), "Nenhuma atividade encontrada para “encantador de serpentes”.");
    assert.equal(mensagemPesquisaAtividade("cabel", "pronto", 1), null);
  });

  it("detalhe: só a categoria quando bateu pelo nome; com o termo quando foi por sinônimo", () => {
    assert.equal(detalheDaSugestao(sugestao()), "Beleza");
    assert.equal(detalheDaSugestao(sugestao({ termoEncontrado: "MANICURE E PEDICURE" })), "Beleza");
    assert.equal(detalheDaSugestao(sugestao({ termoEncontrado: "Unha" })), "Beleza · “Unha”");
  });

  it("só oferece o que está no catálogo carregado, na ordem do servidor", () => {
    const a = sugestao({ id: "0199b000-0002-7000-8000-00000000000a" });
    const b = sugestao({ id: "0199b000-0002-7000-8000-00000000000b" });
    const catalogo = new Map([[b.id, servico(b.id)]]);
    assert.deepEqual(sugestoesEscolhiveis([a, b], catalogo).map((item) => item.sugestao.id), [b.id]);
  });

  it("texto aprovado do Suporte e rascunho preparado (o envio é sempre de quem escreve)", () => {
    assert.equal(TEXTO_ATIVIDADE_NAO_ENCONTRADA, "Não encontrou? Fale com o Suporte");
    assert.equal(RASCUNHO_ATIVIDADE_NAO_ENCONTRADA, "Não encontrei minha atividade profissional.");
  });
});

describe("na tela", () => {
  const pesquisa = readFileSync(new URL("../components/pesquisa-atividade.tsx", import.meta.url), "utf8");
  const secao = readFileSync(new URL("../components/etapa-atividades.tsx", import.meta.url), "utf8");

  it("a atividade é escolhida pesquisando na API — a lista inteira de botões não existe mais", () => {
    assert.ok(pesquisa.includes("pesquisarAtividades(texto.trim())"));
    assert.ok(pesquisa.includes("sugestoesEscolhiveis(sugestoes, catalogo)"));
    assert.ok(secao.includes("<PesquisaAtividade catalogo={doCatalogo}"));
    assert.ok(!secao.includes("disponiveis.map("));
  });

  it("'Não encontrou? Fale com o Suporte' prepara o rascunho e não envia nada", () => {
    assert.ok(pesquisa.includes("falarComSuporte(RASCUNHO_ATIVIDADE_NAO_ENCONTRADA)"));
    assert.ok(pesquisa.includes("{TEXTO_ATIVIDADE_NAO_ENCONTRADA}"));
    for (const fonte of [pesquisa, secao]) {
      assert.ok(!fonte.includes("Não encontrou sua atividade?"), "texto antigo");
      assert.ok(!/enviarMensagem|\/mensagens/.test(fonte), "nenhum envio automático");
    }
  });

  it("especialidades aparecem como opcionais", () => {
    assert.match(secao, /Especialidades[\s\S]{0,80}[Oo]pcional/);
  });
});
