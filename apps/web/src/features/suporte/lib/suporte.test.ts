import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IdentidadeOperavel, ItemListaConversas } from "@jaa/contratos";
import { areasDaIdentidade } from "../../../components/navegacao/areas";
import { filtrarConversas } from "../../conversas/lib/lista-conversas";
import { organizarResultados } from "../../contatos/lib/pesquisa-jaa";
import { ehSuporte, seloDaIdentidade } from "./suporte";

const suporte = { identidadeId: "0199b000-0000-7000-8000-00000000a500", nomeExibicao: "Suporte", nomeUsuario: "suporte", fotoUrl: null };
const loja = { tipo: "empresarial" as const, identidadeId: "0199b000-0000-7000-8000-00000000a501" };
const pessoa = { tipo: "pessoal" as const, identidadeId: "0199b000-0000-7000-8000-00000000a502" };

describe("Suporte oficial na interface", () => {
  it("selo: 'Suporte oficial' para ele, 'Empresa' para loja, nada para pessoa (e antes de o servidor responder, nada de Suporte)", () => {
    assert.deepEqual(seloDaIdentidade({ tipo: "empresarial", identidadeId: suporte.identidadeId }, suporte), { texto: "Suporte oficial", tipo: "oficial" });
    assert.deepEqual(seloDaIdentidade(loja, suporte), { texto: "Empresa", tipo: "empresarial" });
    assert.equal(seloDaIdentidade(pessoa, suporte), null);
    assert.equal(ehSuporte(null, suporte.identidadeId), false);
  });

  it("filtro 'Empresas' da lista de conversas não inclui o Suporte", () => {
    const item = (outraIdentidade: { tipo: "pessoal" | "empresarial"; identidadeId: string }) => ({ id: outraIdentidade.identidadeId, outraIdentidade, naoLidas: 0 }) as unknown as ItemListaConversas;
    const itens = [item({ tipo: "empresarial", identidadeId: suporte.identidadeId }), item(loja), item(pessoa)];
    assert.deepEqual(filtrarConversas(itens, "empresas", null, suporte.identidadeId).map((conversa) => conversa.id), [loja.identidadeId]);
    assert.equal(filtrarConversas(itens, "todas", null, suporte.identidadeId).length, 3);
  });

  it("pesquisa: o Suporte fica à parte (Suporte oficial), nunca entre as Empresas", () => {
    const resultado = (identidade: { tipo: "pessoal" | "empresarial"; identidadeId: string }) => ({ identidade: { ...identidade, nomeExibicao: "x", nomeUsuario: "x", fotoUrl: null }, ehContato: false, apelido: null });
    const organizados = organizarResultados({ contatos: [], externos: [resultado({ tipo: "empresarial", identidadeId: suporte.identidadeId }), resultado(loja)] }, [], "tudo", suporte.identidadeId);
    assert.deepEqual([organizados.oficiais.length, organizados.empresas.length], [1, 1]);
    assert.equal(organizarResultados({ contatos: [], externos: [resultado({ tipo: "empresarial", identidadeId: suporte.identidadeId })] }, [], "empresas", suporte.identidadeId).vazio, true);
  });

  it("agindo como Suporte, só Conversas; empresa comum continua com Pedidos, Produtos, Logística e Perfil", () => {
    const empresarial = (oficial?: "suporte"): IdentidadeOperavel => ({ tipo: "empresarial", identidadeId: loja.identidadeId, nomeExibicao: "x", nomeUsuario: "x", fotoUrl: null, empresa: { id: loja.identidadeId, slug: "x", papel: "proprietario", capacidades: ["catalogo", "pedidos", "entrega"], segmento: null }, ...(oficial ? { oficial } : {}) });
    assert.deepEqual(areasDaIdentidade(empresarial("suporte")).map((area) => area.id), ["conversas"]);
    assert.deepEqual(areasDaIdentidade(empresarial()).map((area) => area.id), ["conversas", "pedidos", "produtos", "logistica", "perfil"]);
  });
});
