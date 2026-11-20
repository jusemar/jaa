import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { BaseEmpresa, BaseProfissionalDoDono, EnderecoCliente, ItemServicoBusca } from "@jaa/contratos";
import { MAXIMO_SELECIONADOS, alternarSelecionado, aoTocarServico, semOEndereco, localDaEmpresa, locaisDaPessoa } from "./apresentacao-busca.ts";

const TELA = readFileSync(new URL("../components/tela-busca.tsx", import.meta.url), "utf8");
const PORTA = readFileSync(new URL("../../contatos/components/pesquisa-jaa.tsx", import.meta.url), "utf8");

describe("busca no app", () => {
  it("serviço agendável abre o agendar JÁ no serviço tocado; sem poder agendar, a conversa", () => {
    const prestador = { identidadeId: "01a14ae9-0000-7000-8000-000000000001", tipo: "pessoal" as const, nomeExibicao: "Cláudia", nomeUsuario: "claudia", fotoUrl: null };
    const id = "01a14ae9-038f-7bcd-944d-eb3dbaf917ff";
    const servico = (origem: ItemServicoBusca["origem"], agendavel: boolean) => ({ chave: `${origem}:${id}`, origem, agendavel, prestador });
    assert.deepEqual(aoTocarServico(servico("profissional", true), true), { tipo: "agendar", agendar: { modo: "agenda", prestador, servicoId: id } });
    assert.deepEqual(aoTocarServico(servico("equipe", true), true), { tipo: "agendar", agendar: { modo: "equipe", prestador, servicoId: id } });
    assert.deepEqual(aoTocarServico(servico("empresa", false), true), { tipo: "conversa", nomeUsuario: "claudia" });
    assert.deepEqual(aoTocarServico(servico("profissional", true), false), { tipo: "conversa", nomeUsuario: "claudia" }, "agindo como empresa");
  });

  it("navegação: o agendar abre SOBRE a busca (texto preservado) e o perfil continua pedindo o serviço", () => {
    assert.ok(TELA.includes("servicoInicialId={agendando.servicoId}"));
    assert.ok(TELA.includes("ofertaInicialId={agendando.servicoId}"));
    assert.ok(TELA.includes("aoFechar={() => setAgendando(null)}"), "fechar só tira o agendar; termo, aba e lista ficam");
    assert.ok(!TELA.includes("agendar: destino"), "não passa mais pela conversa");
    const CONVERSA = readFileSync(new URL("../../conversas/components/tela-conversa.tsx", import.meta.url), "utf8");
    assert.ok(!/<FluxoAgendar[^>]*servicoInicialId/.test(CONVERSA), "pela conversa/perfil, o fluxo começa escolhendo o serviço");
    const FLUXO = readFileSync(new URL("../../agendar/components/fluxo-agendar.tsx", import.meta.url), "utf8");
    assert.ok(FLUXO.includes("retorno?.servicoId ?? servicoInicialId"));
    assert.ok(FLUXO.includes('setEtapa("dia")'), "com o serviço escolhido, vai direto para dia e horário");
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

describe("busca no app: paridade com a Web (local, volta à busca, aba sem local, excluir local)", () => {
  const ARMAZENAMENTO = readFileSync(new URL("./local-da-busca.ts", import.meta.url), "utf8");
  const CONVERSA = readFileSync(new URL("../../conversas/components/tela-conversa.tsx", import.meta.url), "utf8");

  it("'Buscar sem local' fica guardado (formato comum dos contratos), por identidade", () => {
    assert.ok(ARMAZENAMENTO.includes("gravarEscolhaDeLocal(local)"), "null vira { semLocal: true }, não apaga a escolha");
    assert.ok(!ARMAZENAMENTO.includes("deleteItemAsync"));
    assert.ok(TELA.includes("valor: guardada"), "a escolha lida (inclusive sem local) vale como escolha");
    assert.ok(TELA.includes("escolha && escolha.dono === identidadeId"));
  });

  it("abrir um resultado EMPILHA a conversa: a busca continua montada (termo, aba, páginas, rolagem) e o voltar volta a ela", () => {
    assert.ok(TELA.includes("router.push(rotaDaConversa("));
    assert.ok(!TELA.includes("router.replace(rotaDaConversa("));
    assert.ok(CONVERSA.includes("aoVoltar={() => router.back()}"));
  });

  it("sem local, a aba Profissionais pede o local (com botão), em vez de 'nada encontrado'", () => {
    assert.ok(TELA.includes("const semLocalNaAba = !local ? textoBuscaSemLocal(blocoUnico) : null;"));
    assert.ok(TELA.includes('rotulo="Escolher onde buscar"'));
  });

  it("'Onde buscar': X só em endereço, confirmação, exclusão pelo servidor e lista atualizada só depois", () => {
    assert.ok(TELA.includes("{local.enderecoId && ("), "bases não têm X");
    assert.ok(TELA.includes('Alert.alert("Excluir este local?"'));
    assert.ok(TELA.includes('style: "destructive"'));
    const remover = TELA.slice(TELA.indexOf("async function removerEndereco"), TELA.indexOf("function trocarTipo"));
    assert.ok(remover.indexOf("await arquivarEndereco(enderecoId)") < remover.indexOf("setCadastrados("), "erro não mexe na lista");
    assert.ok(remover.includes("atuais.dono === identidadeId"), "só a lista da identidade que excluiu");
    assert.ok(TELA.includes('rotulo="Buscar sem local"'), "tirar a seleção continua separado de excluir");
    const locais = [
      { descricao: "Base", latitude: -19.9, longitude: -43.9, enderecoId: null },
      { descricao: "Casa", latitude: -19.9, longitude: -43.9, enderecoId: "a" },
    ];
    assert.deepEqual(semOEndereco(locais, "a").map((local) => local.descricao), ["Base"]);
    assert.deepEqual(semOEndereco(locais, "x"), locais);
  });
});

