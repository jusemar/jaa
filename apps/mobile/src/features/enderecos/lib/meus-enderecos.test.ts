import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { EnderecoCliente } from "@jaa/contratos";
import { comoLocalCadastrado, localEfetivo, locaisDaPessoa } from "../../busca/lib/apresentacao-busca.ts";
import { TEXTO_SITUACAO_PONTO, ordenarParaExibir, precisaConfirmarNoMapa, situacaoDoPonto } from "./meus-enderecos.ts";

/*
 * Perfil → Meus endereços no app e o endereço principal no carrinho e na busca. Regras puras aqui;
 * o que depende de tela é conferido pelo código-fonte (o app não roda no Node).
 */
const fonte = (arquivo: string) => readFileSync(new URL(arquivo, import.meta.url), "utf8");
const TELA = fonte("../components/meus-enderecos.tsx");
const MAPA = fonte("../components/confirmar-ponto-do-endereco.tsx");
const PERFIL = fonte("../../perfil/components/tela-perfil.tsx");
const CONVERSA = fonte("../../conversas/components/tela-conversa.tsx");
const HOOK = fonte("../hooks/use-endereco-principal-no-pedido.ts");
const BUSCA = fonte("../../busca/components/tela-busca.tsx");
const ARMAZENAMENTO = fonte("../../busca/lib/local-da-busca.ts");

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

describe("Meus endereços no app", () => {
  it("regras de tela (cópia da Web)", () => {
    assert.equal(TEXTO_SITUACAO_PONTO[situacaoDoPonto(endereco("a"))], "Ponto confirmado");
    const pendente = endereco("b", { latitude: null, longitude: null, localizacaoConfirmadaEm: null });
    assert.equal(TEXTO_SITUACAO_PONTO[situacaoDoPonto(pendente)], "Confirmar localização");
    assert.equal(precisaConfirmarNoMapa(pendente), true);
    assert.deepEqual(ordenarParaExibir([endereco("a"), endereco("b", { principal: true })]).map((item) => item.id), ["b", "a"]);
  });

  it("só no Perfil da pessoa, em tela própria, pelos endpoints pessoais", () => {
    assert.ok(PERFIL.includes("{!ehEmpresa && <EntradaMeusEnderecos />}"));
    assert.ok(TELA.includes('presentationStyle="fullScreen"') && TELA.includes("onRequestClose={voltar}"));
    for (const chamada of ["listarEnderecos()", "criarEndereco(dados)", "atualizarEndereco(etapa.endereco.id, dados)", "confirmarLocalizacao(etapa.endereco.id, coordenadas)", "definirEnderecoPrincipal(endereco.id)", "arquivarEndereco(endereco.id)", "obterSugestaoLocalizacao(endereco.id)"]) {
      assert.ok(TELA.includes(chamada), chamada);
    }
    assert.equal(TELA.includes("ParaEmpresa"), false, "nada das rotas do checkout");
    assert.ok(TELA.includes("Alert.alert("), "excluir pede confirmação");
    assert.ok(TELA.includes("<Carregando") && TELA.includes("<EstadoVazio") && TELA.includes('<Aviso tom="erro">'));
  });

  it("mapa do Perfil: Mapbox (ou blocos), sem cobertura e sem ponto inventado", () => {
    assert.ok(MAPA.includes("MapaPontoMapbox") && MAPA.includes("useMapboxDoMapaDePonto()"));
    assert.equal(MAPA.includes("validarCoberturaEntrega"), false);
    assert.ok(MAPA.includes("useState<Coordenadas | null>(sugestao)"), "CENTRO_PADRAO só abre o mapa");
    assert.ok(MAPA.includes("disabled={!ponto}"));
  });

  it("carrinho: principal com ponto confirmado e cobertura do servidor, uma tentativa por empresa", () => {
    assert.ok(CONVERSA.includes("useEnderecoPrincipalNoPedido({"));
    assert.ok(HOOK.includes("enderecoPrincipalConfirmado(") && HOOK.includes("validarCoberturaEntrega("));
    assert.ok(HOOK.includes("tentadoPara.current === empresaIdentidadeId"));
  });

  it("busca: principal primeiro, ponto atual do endereço salvo e escolha por identidade", () => {
    const base = { logradouro: "Rua B", numero: "2", complemento: null, cidade: "BH", coordenadas: { latitude: -20, longitude: -44 } };
    const locais = locaisDaPessoa([endereco("a"), endereco("b", { principal: true })], base as never);
    assert.deepEqual(locais.map((local) => local.enderecoId), ["b", null, "a"]);

    const antigo = { ...locais[2]!, latitude: -1 };
    assert.equal(localEfetivo({ local: antigo }, locais)?.latitude, -19.9, "ponto corrigido");
    assert.equal(localEfetivo({ local: antigo }, [locais[1]!]), locais[1], "excluído: volta a sugestão");
    assert.equal(localEfetivo({ local: null }, locais), null, "Buscar sem local");
    assert.equal(comoLocalCadastrado({ descricao: "GPS", latitude: 1, longitude: 2 }).enderecoId, null);
    assert.ok(BUSCA.includes("escolha.dono === identidadeId"));
    // Formato guardado (com o enderecoId e o "Buscar sem local") é o de @jaa/contratos, igual ao da Web.
    assert.ok(ARMAZENAMENTO.includes("gravarEscolhaDeLocal(local)") && ARMAZENAMENTO.includes("chaveEscolhaDeLocal(identidadeId)"));
  });
});
