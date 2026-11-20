import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { guardarEscolhaDoLocal, lerEscolhaDoLocal } from "./local-da-busca";

/*
 * ESCOLHA DE LOCAL guardada no navegador, por identidade. Regressão: a leitura estendia um schema dos contratos
 * (Zod 4) com o `zod` que a Web recebia da raiz (Zod 3); o erro era engolido e, ao recarregar, a escolha
 * explícita ("Trabalho") voltava a ser a sugestão (o principal). "Buscar sem local" também se perdia.
 */
const guardados = new Map<string, string>();
Object.assign(globalThis, {
  window: {
    localStorage: {
      getItem: (chave: string) => guardados.get(chave) ?? null,
      setItem: (chave: string, valor: string) => void guardados.set(chave, valor),
      removeItem: (chave: string) => void guardados.delete(chave),
    },
  },
});

const ANA = "aaaaaaaa-0000-4000-8000-000000000001";
const BETO = "bbbbbbbb-0000-4000-8000-000000000002";
const trabalho = { descricao: "Avenida Teste, 200 – Belo Horizonte", latitude: -19.9191, longitude: -43.9386, enderecoId: "01a1f85b-6264-7849-9b26-47db46474072" };

describe("escolha de local da busca (navegador)", () => {
  it("endereço escolhido volta igual ao recarregar, com o id do endereço", () => {
    guardarEscolhaDoLocal(ANA, trabalho);
    assert.deepEqual(lerEscolhaDoLocal(ANA), { local: trabalho });
  });

  it("cidade/GPS (sem endereço) volta sem id", () => {
    guardarEscolhaDoLocal(ANA, { descricao: "Contagem/MG", latitude: -19.93, longitude: -44.05, enderecoId: null });
    assert.deepEqual(lerEscolhaDoLocal(ANA), { local: { descricao: "Contagem/MG", latitude: -19.93, longitude: -44.05, enderecoId: null } });
  });

  it("'Buscar sem local' é uma escolha guardada (não vira a sugestão ao recarregar)", () => {
    guardarEscolhaDoLocal(ANA, null);
    assert.deepEqual(lerEscolhaDoLocal(ANA), { local: null });
  });

  it("nada guardado ou guardado estragado = sem escolha (vale a sugestão); outra identidade não herda", () => {
    assert.equal(lerEscolhaDoLocal(BETO), null);
    guardados.set(`jaa.busca.local.${BETO}`, "{quebrado");
    assert.equal(lerEscolhaDoLocal(BETO), null);
    guardados.set(`jaa.busca.local.${BETO}`, JSON.stringify({ descricao: "X", latitude: 999, longitude: 0 }));
    assert.equal(lerEscolhaDoLocal(BETO), null, "coordenada inválida");
  });

  it("a Web não estende schema dos contratos com outro zod", () => {
    const fonte = readFileSync(new URL("./local-da-busca.ts", import.meta.url), "utf8");
    assert.ok(!/from "zod"/.test(fonte));
    assert.ok(!fonte.includes(".extend("));
  });
});

describe("voltar à pesquisa depois de abrir um resultado", () => {
  const MENSAGEIRO = readFileSync(new URL("../../conversas/components/mensageiro-tecnico.tsx", import.meta.url), "utf8");

  it("abrir um resultado guarda a pesquisa; a busca continua montada (aba, filtros, páginas) e escondida", () => {
    const abrir = MENSAGEIRO.slice(MENSAGEIRO.indexOf("function abrirDaBusca"));
    assert.ok(abrir.indexOf("setBuscaGuardada({ termo, nomeUsuario: destino.nomeUsuario })") > abrir.indexOf("fecharBusca()"));
    assert.ok(MENSAGEIRO.includes("buscaAtiva || buscaGuardada !== null ?"));
    assert.ok(MENSAGEIRO.includes('className={buscaAtiva ? "flex min-h-0 min-w-0 flex-1 flex-col" : "hidden"}'));
    assert.ok(MENSAGEIRO.includes("termo={buscaAtiva ? termoBusca : (buscaGuardada?.termo ?? \"\")}"), "escondida, continua com o mesmo termo (nada é refeito)");
  });

  it("a volta existe só na conversa aberta DALI: seta no celular, 'Pesquisa' no desktop", () => {
    assert.ok(MENSAGEIRO.includes("conversaAberta?.outraIdentidade.nomeUsuario === buscaGuardada.nomeUsuario"));
    assert.ok(MENSAGEIRO.includes("data-voltar-pesquisa"));
    assert.ok(MENSAGEIRO.includes('{...(voltaParaBusca ? { rotuloVoltar: "Voltar à pesquisa" } : {})}'));
  });

  it("pesquisa nova ou fechar a busca descartam a guardada", () => {
    const fechar = MENSAGEIRO.slice(MENSAGEIRO.indexOf("function fecharBusca"), MENSAGEIRO.indexOf("function voltarParaBusca"));
    assert.ok(fechar.includes("setBuscaGuardada(null)"));
    assert.ok(MENSAGEIRO.includes("<PesquisaJaa termo={termoBusca} aoMudar={mudarTermoBusca}"));
  });
});
