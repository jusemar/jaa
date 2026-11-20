import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { BaseEmpresa, BaseProfissionalDoDono, EnderecoCliente, ItemServicoBusca } from "@jaa/contratos";
import { MAXIMO_SELECIONADOS, alternarSelecionado, destinoDoServico, localDaEmpresa, locaisDaPessoa } from "./apresentacao-busca.ts";

const TELA = readFileSync(new URL("../components/tela-busca.tsx", import.meta.url), "utf8");
const PORTA = readFileSync(new URL("../../contatos/components/pesquisa-jaa.tsx", import.meta.url), "utf8");

describe("busca no app", () => {
  it("destino do serviço: agendável vai para o fluxo certo; os outros, para a conversa", () => {
    const servico = (origem: ItemServicoBusca["origem"], agendavel: boolean) => ({ origem, agendavel, prestador: { nomeUsuario: "joao" } }) as ItemServicoBusca;
    assert.deepEqual(destinoDoServico(servico("equipe", true)), { tipo: "agendar", nomeUsuario: "joao", modo: "equipe" });
    assert.deepEqual(destinoDoServico(servico("profissional", true)), { tipo: "agendar", nomeUsuario: "joao", modo: "agenda" });
    assert.deepEqual(destinoDoServico(servico("empresa", false)), { tipo: "conversa", nomeUsuario: "joao" });
  });

  it("locais: só com ponto confirmado; empresa usa a base dela", () => {
    const comPonto = { apelido: "Casa", logradouro: "Rua A", numero: "1", complemento: null, cidade: "BH", latitude: -19, longitude: -43 } as unknown as EnderecoCliente;
    const semPonto = { ...comPonto, latitude: null, longitude: null } as EnderecoCliente;
    assert.equal(locaisDaPessoa([semPonto], null).length, 0);
    assert.equal(locaisDaPessoa([comPonto], null).length, 1);
    assert.equal(locaisDaPessoa([], { logradouro: "Rua B", numero: "2", complemento: null, cidade: "BH", coordenadas: { latitude: -1, longitude: -2 } } as unknown as BaseProfissionalDoDono).length, 1);
    assert.deepEqual(localDaEmpresa(null), []);
    assert.equal(localDaEmpresa({ latitude: null, longitude: null, localizacaoConfirmadaEm: null } as unknown as BaseEmpresa).length, 0);
  });

  it("seleção respeita o teto de destinatários", () => {
    const cheios = Array.from({ length: MAXIMO_SELECIONADOS }, (_, indice) => String(indice));
    assert.equal(alternarSelecionado(cheios, "novo").length, MAXIMO_SELECIONADOS);
    assert.equal(alternarSelecionado(cheios, "0").length, MAXIMO_SELECIONADOS - 1);
  });

  it("paridade com a Web: mesma rota, mesmos blocos, profissionais e local trocável, sem GPS sem pedir", () => {
    assert.ok(PORTA.includes(`router.push("/busca"`));
    assert.ok(TELA.includes("FILTROS_TIPO_BUSCA"));
    assert.ok(TELA.includes("rotuloDoBloco(bloco.tipo, bloco.total)"));
    assert.ok(TELA.includes("Buscando em:"));
    assert.ok(TELA.includes("intencoesDe"));
    assert.ok(!/useEffect\([^)]*getCurrentPositionAsync/.test(TELA), "nada de localização ao abrir a tela");
  });
});

describe("busca no app: abas e categorias (paridade com a Web)", () => {
  const GANCHO = readFileSync(new URL("../hooks/use-busca-unificada.ts", import.meta.url), "utf8");

  it("abas com os totais reais; resumo só do mesmo termo e local", () => {
    assert.ok(TELA.includes("rotuloDoFiltro(opcao, totais[opcao])"));
    assert.ok(GANCHO.includes("totaisDosFiltros(resumoAtual, blocoDaAba)"));
    assert.ok(GANCHO.includes("resumo.chave === chaveDoResumo"));
  });

  it("Todos esconde categoria vazia e separa as atividades sugeridas", () => {
    assert.ok(TELA.includes("blocosComResultado(blocos)"));
    assert.ok(TELA.includes("{TITULO_SUGESTOES_ATIVIDADE}"));
    assert.ok(!TELA.includes('bloco.tipo === "profissionais" && bloco.intencoes.length > 0'));
  });
});
