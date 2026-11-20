import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import {
  ESCADA_RAIOS_BUSCA_KM,
  buscaUnificadaEntradaSchema,
  criarAgendadorDeBusca,
  juntarPaginaDoBloco,
  parametrosDaBusca,
  rotuloDistanciaBusca,
  TITULO_SUGESTOES_ATIVIDADE,
  agendarPelaBusca,
  chaveEscolhaDeLocal,
  gravarEscolhaDeLocal,
  lerEscolhaDeLocal,
  filtrosDaProximaPagina,
  textoBuscaSemLocal,
  blocosComResultado,
  rotuloDoBloco,
  rotuloDoFiltro,
  sugestoesDeAtividade,
  totaisDosFiltros,
  rotuloEntregaBusca,
  rotuloFuncionamentoBusca,
  textoBuscaSemResultados,
  type BlocoBusca,
} from "./busca-unificada.ts";

const pendente = <T,>() => {
  let resolver: (valor: T) => void = () => {};
  const promessa = new Promise<T>((resolve) => {
    resolver = resolve;
  });
  return { promessa, resolver };
};

describe("enquanto digita", () => {
  it("espera a digitação parar: várias teclas viram uma consulta só, a última", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    const consultas: string[] = [];
    const agendador = criarAgendadorDeBusca({ esperaMs: 300, consultar: async (chave) => void consultas.push(chave), aoIniciar: () => {}, aoResponder: () => {} });
    agendador.pedir("zo");
    mock.timers.tick(100);
    agendador.pedir("zor");
    mock.timers.tick(100);
    agendador.pedir("zorr");
    mock.timers.tick(299);
    assert.deepEqual(consultas, []);
    mock.timers.tick(1);
    assert.deepEqual(consultas, ["zorr"]);
    mock.timers.reset();
  });

  it("resposta antiga nunca vence a nova, mesmo chegando depois", async () => {
    const primeira = pendente<string>();
    const segunda = pendente<string>();
    const fila = [primeira, segunda];
    const respostas: string[] = [];
    const sinais: AbortSignal[] = [];
    const agendador = criarAgendadorDeBusca<string>({
      consultar: (_chave, sinal) => {
        sinais.push(sinal);
        return fila.shift()?.promessa ?? Promise.resolve("");
      },
      aoIniciar: () => {},
      aoResponder: (resposta) => {
        respostas.push(resposta);
      },
    });
    agendador.pedir("pi", { imediato: true });
    agendador.pedir("piz", { imediato: true });
    assert.equal(sinais[0]?.aborted, true, "a consulta antiga é cancelada");
    segunda.resolver("nova");
    await segunda.promessa;
    primeira.resolver("antiga");
    await primeira.promessa;
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(respostas, ["nova"]);
  });

  it("a mesma consulta não é repetida; depois de um erro, pode ser refeita", async () => {
    let chamadas = 0;
    let resultado: boolean | void = undefined;
    const agendador = criarAgendadorDeBusca({ consultar: async () => void (chamadas += 1), aoIniciar: () => {}, aoResponder: () => resultado });
    agendador.pedir("pizza", { imediato: true });
    agendador.pedir("pizza", { imediato: true });
    assert.equal(chamadas, 1);
    resultado = false;
    agendador.pedir("outra", { imediato: true });
    await new Promise((resolve) => setImmediate(resolve));
    agendador.pedir("outra", { imediato: true });
    assert.equal(chamadas, 3);
  });
});

describe("entrada e parâmetros", () => {
  it("mínimo de 2 caracteres e filtros só do tipo certo", () => {
    assert.equal(buscaUnificadaEntradaSchema.safeParse({ termo: " a " }).success, false);
    assert.equal(buscaUnificadaEntradaSchema.safeParse({ termo: "ab" }).success, true);
    assert.equal(buscaUnificadaEntradaSchema.safeParse({ termo: "ab", latitude: "1" }).success, false, "latitude sem longitude");
    assert.equal(buscaUnificadaEntradaSchema.safeParse({ termo: "ab", tipo: "produtos", agendavel: "true" }).success, false);
    assert.equal(buscaUnificadaEntradaSchema.safeParse({ termo: "ab", tipo: "servicos", agendavel: "true" }).success, true);
    assert.equal(buscaUnificadaEntradaSchema.safeParse({ termo: "ab", tipo: "empresas", qualquer: "x" }).success, false);
  });

  it("os parâmetros levam só o que o tipo aceita e o que está ligado", () => {
    const texto = parametrosDaBusca({ termo: " pizza ", tipo: "empresas", local: { latitude: -19.9, longitude: -43.9 }, pagina: 2, filtros: { abertoAgora: true, entrega: false, precoMaxCentavos: 100, raioKm: 20 } });
    const lidos = new URLSearchParams(texto);
    assert.equal(lidos.get("termo"), "pizza");
    assert.equal(lidos.get("abertoAgora"), "true");
    assert.equal(lidos.get("entrega"), null);
    assert.equal(lidos.get("precoMaxCentavos"), null);
    assert.equal(lidos.get("raioKm"), "20");
    assert.equal(lidos.get("pagina"), "2");
    assert.equal(buscaUnificadaEntradaSchema.safeParse(Object.fromEntries(lidos)).success, true);
  });

  it("o raio automático só usa os raios que já existem, a partir do padrão", () => {
    assert.deepEqual([...ESCADA_RAIOS_BUSCA_KM], [10, 20, 30, 50]);
  });
});

describe("apresentação", () => {
  it("o número entre parênteses é o total, nunca a quantidade na tela", () => {
    assert.equal(rotuloDoBloco("empresas", 18), "Empresas (18)");
  });

  it("abas: totais REAIS por tipo, Todos = soma; a aba aberta usa o próprio bloco (com filtros)", () => {
    const comum = { pagina: 0, temMais: false, raioKm: null, ampliado: false, precisaDeLocal: false, indisponivel: false, itens: [] };
    const blocos: BlocoBusca[] = [
      { tipo: "pessoas", ...comum, total: 0 },
      { tipo: "empresas", ...comum, total: 1 },
      { tipo: "profissionais", ...comum, total: 0, intencoes: [] },
      { tipo: "servicos", ...comum, total: 0 },
      // 3 cards no máximo em "Todos", mas o total é o real.
      { tipo: "produtos", ...comum, total: 23, temMais: true, itens: [{} as never, {} as never, {} as never] },
    ];
    const totais = totaisDosFiltros({ blocos });
    assert.deepEqual(totais, { pessoas: 0, empresas: 1, profissionais: 0, servicos: 0, produtos: 23, todos: 24 });
    assert.equal(rotuloDoFiltro("todos", totais.todos), "Todos (24)");
    assert.equal(rotuloDoFiltro("produtos", undefined), "Produtos", "sem número enquanto não se sabe");

    const filtrado: BlocoBusca = { tipo: "produtos", ...comum, total: 5 };
    assert.equal(totaisDosFiltros({ blocos }, filtrado).produtos, 5, "o filtro da aba aberta vale para o número dela");
    assert.equal(totaisDosFiltros(null, filtrado).todos, undefined);

    const falhou = blocos.map((bloco) => (bloco.tipo === "servicos" ? { ...bloco, indisponivel: true } : bloco));
    const parciais = totaisDosFiltros({ blocos: falhou });
    assert.equal(parciais.servicos, undefined, "bloco que falhou não vira zero");
    assert.equal(parciais.todos, undefined);
  });

  it("serviço agendável da busca leva o serviço escolhido; não agendável não abre agendar", () => {
    const prestador = { identidadeId: "01a14ae9-0000-7000-8000-000000000001", tipo: "pessoal" as const, nomeExibicao: "Cláudia", nomeUsuario: "claudia", fotoUrl: null };
    const servicoId = "01a14ae9-038f-7bcd-944d-eb3dbaf917ff";
    assert.deepEqual(agendarPelaBusca({ chave: `profissional:${servicoId}`, origem: "profissional", agendavel: true, prestador }), { modo: "agenda", prestador, servicoId });
    assert.equal(agendarPelaBusca({ chave: `empresa:${servicoId}`, origem: "empresa", agendavel: true, prestador })?.modo, "agenda");
    assert.deepEqual(agendarPelaBusca({ chave: `equipe:${servicoId}`, origem: "equipe", agendavel: true, prestador }), { modo: "equipe", prestador, servicoId });
    assert.equal(agendarPelaBusca({ chave: `profissional:${servicoId}`, origem: "profissional", agendavel: false, prestador }), null);
    assert.equal(agendarPelaBusca({ chave: "estranha", origem: "profissional", agendavel: true, prestador })?.servicoId, null, "sem id legível: escolhe no fluxo");
    assert.equal(agendarPelaBusca({ chave: `equipe:${servicoId}`, origem: "profissional", agendavel: true, prestador })?.servicoId, null, "origem e chave precisam bater");
  });

  it("sem local: aba que precisa dele fica sem número e pede o local, em vez de 'nada encontrado'", () => {
    const comum = { pagina: 0, temMais: false, raioKm: null, ampliado: false, indisponivel: false, itens: [] };
    const blocos: BlocoBusca[] = [
      { tipo: "empresas", ...comum, precisaDeLocal: false, total: 1 },
      { tipo: "profissionais", ...comum, precisaDeLocal: true, total: 0, intencoes: [] },
      // Serviços de empresa respondem sem local: com resultado, o número aparece.
      { tipo: "servicos", ...comum, precisaDeLocal: true, total: 2 },
    ];
    const totais = totaisDosFiltros({ blocos });
    assert.equal(totais.profissionais, undefined);
    assert.equal(totais.servicos, 2);
    assert.equal(totais.todos, 3);
    assert.equal(textoBuscaSemLocal(blocos[1]), "Para ver profissionais, escolha onde buscar.");
    assert.equal(textoBuscaSemLocal({ tipo: "servicos", precisaDeLocal: true, total: 0 }), "Para ver os serviços de profissionais, escolha onde buscar.");
    assert.equal(textoBuscaSemLocal(blocos[2]), null);
    assert.equal(textoBuscaSemLocal(blocos[0]), null);
    assert.equal(textoBuscaSemLocal(undefined), null);
  });

  it("Mostrar mais: mesmo raio, salvo Empresas 'pelo nome' no último degrau; raio manual nunca muda", () => {
    assert.deepEqual(filtrosDaProximaPagina({ tipo: "produtos", raioKm: 20, ampliado: true }, { entrega: true }), { entrega: true, raioKm: 20 });
    assert.deepEqual(filtrosDaProximaPagina({ tipo: "empresas", raioKm: 10, ampliado: false }, {}), { raioKm: 10 });
    assert.deepEqual(filtrosDaProximaPagina({ tipo: "empresas", raioKm: 50, ampliado: true }, {}), {}, "a API refaz a decisão da página 1");
    assert.deepEqual(filtrosDaProximaPagina({ tipo: "profissionais", raioKm: 50, ampliado: true }, {}), { raioKm: 50 });
    assert.deepEqual(filtrosDaProximaPagina({ tipo: "empresas", raioKm: 50, ampliado: false }, { raioKm: 50 }), { raioKm: 50 });
    assert.deepEqual(filtrosDaProximaPagina({ tipo: "pessoas", raioKm: null, ampliado: false }, {}), {});
  });

  it("escolha de local guardada (Web e app): endereço com id, cidade/GPS sem id e 'Buscar sem local'", () => {
    const trabalho = { descricao: "Av. Teste, 200 – BH", latitude: -19.9191, longitude: -43.9386, enderecoId: "01a1f85b-6264-7849-9b26-47db46474072" };
    assert.deepEqual(lerEscolhaDeLocal(gravarEscolhaDeLocal(trabalho)), { local: trabalho });
    const cidade = { descricao: "Contagem/MG", latitude: -19.93, longitude: -44.05, enderecoId: null };
    assert.deepEqual(lerEscolhaDeLocal(gravarEscolhaDeLocal(cidade)), { local: cidade });
    assert.deepEqual(lerEscolhaDeLocal(gravarEscolhaDeLocal(null)), { local: null }, "buscar sem local continua escolha");
    assert.equal(lerEscolhaDeLocal(null), null, "nada guardado: vale a sugestão");
    assert.equal(lerEscolhaDeLocal("{quebrado"), null);
    assert.equal(lerEscolhaDeLocal(JSON.stringify({ descricao: "X", latitude: 999, longitude: 0 })), null);
    // Guardado por versões anteriores (sem enderecoId) continua valendo.
    assert.deepEqual(lerEscolhaDeLocal(JSON.stringify({ descricao: "Antigo", latitude: -19.9, longitude: -43.9 })), { local: { descricao: "Antigo", latitude: -19.9, longitude: -43.9, enderecoId: null } });
    assert.equal(chaveEscolhaDeLocal("abc"), "jaa.busca.local.abc", "a mesma chave de antes: nada se perde na atualização");
  });

  it("Todos esconde categoria vazia; sugestões de atividade ficam à parte e não são resultado", () => {
    const comum = { pagina: 0, temMais: false, raioKm: null, ampliado: false, precisaDeLocal: false, indisponivel: false, itens: [] };
    const intencao = { servicoId: "s", especialidadeId: null, opcaoId: null, termoLivre: null, rotulo: "Cabeleireiro", exata: true };
    const blocos: BlocoBusca[] = [
      { tipo: "empresas", ...comum, total: 2 },
      { tipo: "profissionais", ...comum, total: 0, intencoes: [intencao] },
    ];
    assert.deepEqual(blocosComResultado(blocos).map((bloco) => bloco.tipo), ["empresas"]);
    assert.deepEqual(sugestoesDeAtividade(blocos).map((sugestao) => sugestao.rotulo), ["Cabeleireiro"]);
    assert.deepEqual(sugestoesDeAtividade([]), []);
    assert.equal(TITULO_SUGESTOES_ATIVIDADE, "Atividades sugeridas");
  });

  it("textos de distância, entrega e funcionamento", () => {
    assert.equal(rotuloDistanciaBusca(null), null);
    assert.equal(rotuloDistanciaBusca(800), "800 m");
    assert.equal(rotuloDistanciaBusca(2500), "2,5 km");
    assert.equal(rotuloEntregaBusca("indisponivel", false), "Entrega indisponível para sua região");
    assert.equal(rotuloEntregaBusca("indisponivel", true), "Só retirada na sua região");
    assert.equal(rotuloEntregaBusca("disponivel", false), "Entrega disponível na sua região");
    assert.equal(rotuloEntregaBusca("nao_oferece", true), "Somente retirada");
    assert.equal(rotuloEntregaBusca("nao_oferece", false), null);
    assert.equal(rotuloFuncionamentoBusca({ abertoAgora: false, controlado: true }), "Fechado");
    assert.equal(rotuloFuncionamentoBusca({ abertoAgora: true, controlado: false }), null, "sem horário configurado, nada a dizer");
    assert.equal(textoBuscaSemResultados("moto", "empresas"), "Nada encontrado em Empresas para “moto”.");
  });

  it("Mostrar mais não repete e preserva o aviso de ampliação e as intenções", () => {
    const base = { total: 3, pagina: 0, temMais: true, raioKm: 20, ampliado: true, precisaDeLocal: false, indisponivel: false };
    const item = (identidadeId: string) => ({ identidadeId }) as never;
    const atual: BlocoBusca = { tipo: "profissionais", ...base, itens: [item("a"), item("b")], intencoes: [{ rotulo: "x" } as never] };
    const nova: BlocoBusca = { tipo: "profissionais", ...base, pagina: 1, temMais: false, ampliado: false, itens: [item("b"), item("c")], intencoes: [] };
    const junto = juntarPaginaDoBloco(atual, nova);
    assert.equal(junto.itens.length, 3);
    assert.equal(junto.temMais, false);
    assert.equal(junto.ampliado, true);
    assert.equal(junto.tipo === "profissionais" && junto.intencoes.length, 1);
  });
});
