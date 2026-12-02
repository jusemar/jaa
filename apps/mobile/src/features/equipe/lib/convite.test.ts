import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { IdentidadeVisivel, RespostaBusca, VinculoProfissional } from "@jaa/contratos";
import { candidatosAoConvite, situacaoNaEquipe } from "./convite.ts";

/* Paridade com a Web: convite com sugestões, serviços sem sair da proposta, empresa criada e recursos por tipo. */
const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");
const pessoa = (id: string, tipo: "pessoal" | "empresarial" = "pessoal"): IdentidadeVisivel => ({ identidadeId: id, tipo, nomeExibicao: id, nomeUsuario: `u_${id}`, fotoUrl: null });

describe("app: convite e configuração da empresa (paridade com a Web)", () => {
  it("sugestões: só pessoas, sem repetir; vínculo em aberto abre o existente", () => {
    const resposta: RespostaBusca = { contatos: [{ identidade: pessoa("a"), ehContato: true, apelido: null }], externos: [{ identidade: pessoa("a"), ehContato: false, apelido: null }, { identidade: pessoa("loja", "empresarial"), ehContato: false, apelido: null }] };
    assert.deepEqual(candidatosAoConvite(resposta).map((item) => item.identidadeId), ["a"]);
    const vinculo = { id: "v", status: "ativo", profissional: { identidadeId: "a", nomeExibicao: "", nomeUsuario: "" } } as unknown as VinculoProfissional;
    assert.deepEqual(situacaoNaEquipe([vinculo], "a"), { tipo: "ativo", vinculoId: "v" });
    assert.ok(ler("../components/escolher-profissional.tsx").includes("aoAbrirVinculo(situacao.vinculoId)"));
    assert.ok(ler("../components/escolher-profissional.tsx").includes('resposta.dados.tipo !== "pessoal"'));
  });

  it("serviços: o mesmo cadastro da Agenda, relido ao voltar; preço do vínculo ≠ preço padrão", () => {
    assert.ok(ler("../components/servicos-da-empresa.tsx").includes("<ServicosDaAgenda agenda={agenda} aplicar={aplicar} pendente={pendente}"));
    assert.ok(ler("../components/telas-equipe.tsx").includes("void carregarServicos(pessoa.nomeUsuario);"));
    const editor = ler("../components/editor-proposta.tsx");
    assert.ok(editor.includes("preço padrão") && editor.includes("Preço neste vínculo (R$)"));
    assert.ok(editor.includes("o preço padrão da empresa e vínculos já aceitos não mudam"));
  });

  it("empresa criada: link (Link do Jaa), 'Administrar' e próximos passos; recursos conforme o tipo", () => {
    const minhas = ler("../../empresas/components/minhas-empresas.tsx");
    assert.ok(minhas.includes("foi criada") && minhas.includes("<LinkPublico nomeUsuario={criada.nomeUsuario} />"));
    assert.ok(minhas.includes("const trocou = await selecionar(empresa.identidadeId);"));
    assert.ok(!minhas.includes("/loja/"));
    const recursos = ler("../../empresas/components/recursos-da-empresa.tsx");
    assert.ok(recursos.includes("organizarRecursos(empresa.capacidades, segmento)") && recursos.includes("Onde configurar"));
  });
});
