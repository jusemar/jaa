import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { IdentidadeVisivel, RespostaBusca, VinculoProfissional } from "@jaa/contratos";
import { MAXIMO_SUGESTOES_CONVITE, candidatosAoConvite, situacaoNaEquipe } from "./convite";

const pessoa = (id: string, tipo: "pessoal" | "empresarial" = "pessoal"): IdentidadeVisivel => ({ identidadeId: id, tipo, nomeExibicao: `Nome ${id}`, nomeUsuario: `u_${id}`, fotoUrl: null });
const resultado = (identidade: IdentidadeVisivel) => ({ identidade, ehContato: false, apelido: null });

describe("convite: sugestões de profissionais", () => {
  it("só pessoas, sem repetir, contatos primeiro, nunca a própria empresa, com limite", () => {
    const resposta: RespostaBusca = { contatos: [resultado(pessoa("a")), resultado(pessoa("loja", "empresarial"))], externos: [resultado(pessoa("a")), resultado(pessoa("b")), resultado(pessoa("eu"))] };
    assert.deepEqual(candidatosAoConvite(resposta, "eu").map((item) => item.identidadeId), ["a", "b"]);
    const muitos: RespostaBusca = { contatos: [], externos: Array.from({ length: 20 }, (_, indice) => resultado(pessoa(String(indice)))) };
    assert.equal(candidatosAoConvite(muitos).length, MAXIMO_SUGESTOES_CONVITE);
  });

  it("vínculo em aberto (ativo ou em negociação) não é convidado de novo; encerrado/recusado, sim", () => {
    const vinculo = (status: VinculoProfissional["status"], id = "a") => ({ id: `v-${status}`, status, profissional: { identidadeId: id, nomeExibicao: "", nomeUsuario: "" } }) as unknown as VinculoProfissional;
    assert.deepEqual(situacaoNaEquipe([vinculo("ativo")], "a"), { tipo: "ativo", vinculoId: "v-ativo" });
    assert.deepEqual(situacaoNaEquipe([vinculo("em_negociacao")], "a"), { tipo: "em_negociacao", vinculoId: "v-em_negociacao" });
    assert.deepEqual(situacaoNaEquipe([vinculo("encerrado"), vinculo("recusado")], "a"), { tipo: "livre" });
    assert.deepEqual(situacaoNaEquipe(null, "a"), { tipo: "livre" });
  });

  it("a tela pesquisa enquanto digita (espera), confere o @usuario digitado e abre o vínculo existente", () => {
    const tela = readFileSync(new URL("../components/escolher-profissional.tsx", import.meta.url), "utf8");
    assert.ok(tela.includes("pesquisarNoJaa(limpo)") && tela.includes("}, 300);"));
    assert.ok(tela.includes('resposta.dados.tipo !== "pessoal"'), "@usuario digitado precisa ser de uma pessoa");
    assert.ok(tela.includes("aoAbrirVinculo(situacao.vinculoId)"));
    assert.ok(tela.includes("data-sem-sugestoes") && tela.includes("data-buscando-profissional"));
  });

  it("serviços: o mesmo cadastro da Agenda, sem perder o convite; preço do vínculo ≠ preço padrão", () => {
    const folha = readFileSync(new URL("../components/servicos-da-empresa.tsx", import.meta.url), "utf8");
    assert.ok(folha.includes("<ServicosDaAgenda agenda={agenda} aplicar={aplicar} pendente={pendente} erroAcao={erroAcao} dentroDeFolha") && folha.includes("sairComProtecao(aoFechar)"), "nenhum cadastro paralelo");
    const area = readFileSync(new URL("../components/area-equipe.tsx", import.meta.url), "utf8");
    assert.ok(area.includes("void carregarServicos(pessoa.nomeUsuario);"), "ao voltar, relê os serviços");
    const editor = readFileSync(new URL("../components/editor-proposta.tsx", import.meta.url), "utf8");
    assert.ok(editor.includes("const [rascunho, setRascunho] = useState(inicial);"), "o rascunho sobrevive à lista nova");
    assert.ok(editor.includes("preço padrão") && editor.includes("Preço neste vínculo (R$)"));
    assert.ok(editor.includes("o preço padrão da empresa e vínculos já aceitos não mudam"));
  });
});
