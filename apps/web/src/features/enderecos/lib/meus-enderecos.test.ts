import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { EnderecoCliente } from "@jaa/contratos";
import { abasDoPerfil } from "../../perfil/components/area-perfil.tsx";
import { TEXTO_SITUACAO_PONTO, ordenarParaExibir, precisaConfirmarNoMapa, situacaoDoPonto } from "./meus-enderecos.ts";

const TELA = readFileSync(new URL("../components/meus-enderecos.tsx", import.meta.url), "utf8");
const MAPA = readFileSync(new URL("../components/confirmar-ponto-entrega.tsx", import.meta.url), "utf8");
const CARRINHO = readFileSync(new URL("../hooks/use-endereco-principal-no-pedido.ts", import.meta.url), "utf8");
const LISTA_CARRINHO = readFileSync(new URL("../components/lista-enderecos.tsx", import.meta.url), "utf8");

const endereco = (id: string, extra: Partial<EnderecoCliente> = {}): EnderecoCliente => ({
  id,
  apelido: id,
  cep: "30130010",
  logradouro: "Rua A",
  numero: "1",
  complemento: null,
  bairro: "Centro",
  cidade: "Belo Horizonte",
  uf: "MG",
  pontoReferencia: null,
  latitude: -19.9,
  longitude: -43.9,
  localizacaoConfirmadaEm: "2026-11-19T00:00:00.000Z",
  principal: false,
  criadoEm: "2026-11-19T00:00:00.000Z",
  atualizadoEm: "2026-11-19T00:00:00.000Z",
  ...extra,
});

describe("Perfil → Meus endereços (Web)", () => {
  it("é uma aba da PESSOA; a empresa não tem agenda de endereços", () => {
    assert.ok(abasDoPerfil(false, { empresas: false, horarios: false }).includes("enderecos"));
    assert.ok(!abasDoPerfil(true, { empresas: false, horarios: true, recursos: true, agenda: true }).includes("enderecos"));
  });

  it("situação do ponto, principal primeiro e quando o mapa reabre", () => {
    assert.equal(TEXTO_SITUACAO_PONTO[situacaoDoPonto(endereco("a"))], "Ponto confirmado");
    const pendente = endereco("b", { latitude: null, longitude: null, localizacaoConfirmadaEm: null });
    assert.equal(TEXTO_SITUACAO_PONTO[situacaoDoPonto(pendente)], "Confirmar localização");
    assert.deepEqual(ordenarParaExibir([endereco("a"), endereco("b", { principal: true })]).map((item) => item.id), ["b", "a"]);
    assert.equal(precisaConfirmarNoMapa(pendente), true, "novo ou com campo estrutural alterado: vai ao mapa");
    assert.equal(precisaConfirmarNoMapa(endereco("a")), false, "só apelido mudou: o ponto continua valendo");
  });

  it("usa os endpoints pessoais, sem empresa: o mapa não valida cobertura fora do checkout", () => {
    for (const chamada of ["listarEnderecos()", "criarEndereco(dados)", "atualizarEndereco(etapa.endereco.id, dados)", "confirmarLocalizacao(etapa.endereco.id, coordenadas)", "definirEnderecoPrincipal(endereco.id)", "arquivarEndereco(excluindo.endereco.id)", "obterSugestaoLocalizacao(endereco.id)"]) {
      assert.ok(TELA.includes(chamada), chamada);
    }
    assert.ok(TELA.includes("empresaIdentidadeId={null}"));
    assert.equal(TELA.includes("ParaEmpresa"), false, "nada das rotas de checkout");
    assert.ok(MAPA.includes("if (!ponto || empresaIdentidadeId === null) return;"));
    assert.ok(MAPA.includes('(empresaIdentidadeId !== null && cobertura !== "atendida")'), "no checkout a cobertura segue obrigatória");
  });

  it("excluir pede confirmação e mostra o erro no diálogo; estados de carregamento, vazio e erro", () => {
    assert.ok(TELA.includes("<DialogoConfirmacao"));
    assert.ok(TELA.includes("erro={excluindo.erro}"));
    assert.ok(TELA.includes("<Carregando"));
    assert.ok(TELA.includes("<EstadoVazio"));
    assert.ok(TELA.includes('<Aviso tom="erro">'));
  });

  it("carrinho: principal só com ponto confirmado e cobertura do servidor, sem sobrepor escolha; selo na lista", () => {
    assert.ok(CARRINHO.includes("enderecoPrincipalConfirmado("));
    assert.ok(CARRINHO.includes("validarCoberturaEntrega("));
    assert.ok(CARRINHO.includes("tentadoPara.current === empresaIdentidadeId"), "uma tentativa por empresa");
    assert.ok(CARRINHO.includes("if (vivo && cobertura.ok && cobertura.dados.atendida)"));
    assert.ok(LISTA_CARRINHO.includes("data-endereco-principal"));
  });
});
