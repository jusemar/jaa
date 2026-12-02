import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HORARIOS_ATENDIMENTO_PADRAO, type AtividadeDaAgenda, type RespostaAgendaDaIdentidade, type ServicoOferecido } from "@jaa/contratos";
import {
  CATEGORIA_PADRAO,
  motivoParaNaoCriarGrupo,
  motivoParaNaoRemover,
  nomeDeGrupoRepetido,
  quantosServicos,
  cadastrarServico,
  categoriaSugerida,
  destinoDoServico,
  gruposDeServicos,
  mostrarCategorias,
  motivoSemEspaco,
  opcoesDeHorarios,
  periodosDaOrigem,
  situacaoDaCategoria,
  type PortasDaAgenda,
} from "./servicos-da-agenda.ts";

/* Regras da tela de Serviços (o MESMO arquivo no Mobile) e a orquestração do "Novo serviço". */

const servico = (id: string, nome: string, extra: Partial<ServicoOferecido> = {}): ServicoOferecido => ({ id, nome, descricao: null, precoCentavos: 4000, duracaoMinutos: 30, ativo: true, ...extra });
const atividade = (id: string, nome: string, extra: Partial<AtividadeDaAgenda> = {}): AtividadeDaAgenda => ({ id, nome, origem: "livre", periodos: [], permiteAgendamento: true, servicosOferecidos: [], ...extra });
const SEG = [{ diaSemana: 1, inicio: "09:00", fim: "12:00" }];
const CABELO = atividade("a1", "Cabelo", { periodos: SEG, servicosOferecidos: [servico("s1", "Corte masculino"), servico("s2", "Corte infantil", { descricao: "Até 10 anos" })] });
const BARBA = atividade("a2", "Barba", { servicosOferecidos: [servico("s3", "Barba completa")] });

describe("lista e pesquisa", () => {
  it("agrupa por categoria só quando há mais de uma", () => {
    assert.equal(mostrarCategorias({ atividades: [CABELO] }), false);
    assert.equal(mostrarCategorias({ atividades: [CABELO, BARBA] }), true);
  });

  it("pesquisa por nome, descrição ou categoria, sem acento nem maiúscula; categoria sem resultado some", () => {
    const nomes = (pesquisa: string) => gruposDeServicos({ atividades: [CABELO, BARBA] }, pesquisa).map((grupo) => [grupo.atividade.nome, grupo.linhas.map((linha) => linha.servico.nome)]);
    assert.deepEqual(nomes("CÓRTE"), [["Cabelo", ["Corte masculino", "Corte infantil"]]]);
    assert.deepEqual(nomes("10 anos"), [["Cabelo", ["Corte infantil"]]]);
    assert.deepEqual(nomes("barba"), [["Barba", ["Barba completa"]]]);
    assert.deepEqual(nomes("xyz"), []);
    // Sem pesquisa, até a categoria vazia aparece (com o convite para adicionar).
    assert.equal(gruposDeServicos({ atividades: [CABELO, atividade("a3", "Vazia")] }).length, 2);
  });

  it("a posição de cada serviço é a da categoria (a ordem que o cliente vê), mesmo filtrado", () => {
    assert.deepEqual(gruposDeServicos({ atividades: [CABELO] }, "infantil")[0]?.linhas.map((linha) => linha.indice), [1]);
  });

  it("situação: agendamento desligado e sem horários são ditos; com os dois, recebe", () => {
    assert.equal(situacaoDaCategoria({ permiteAgendamento: false, periodos: SEG }), "agendamento-desligado");
    assert.equal(situacaoDaCategoria({ permiteAgendamento: true, periodos: [] }), "sem-horarios");
    assert.equal(situacaoDaCategoria({ permiteAgendamento: true, periodos: SEG }), "recebendo");
  });
});

describe("em qual categoria o serviço novo entra", () => {
  it("nome igual a uma categoria (sem acento/maiúscula) usa a existente; vazio = 'Serviços'; outro = nova", () => {
    assert.deepEqual(destinoDoServico({ atividades: [CABELO] }, "  cabelo "), { tipo: "existente", atividade: CABELO });
    assert.deepEqual(destinoDoServico({ atividades: [] }, ""), { tipo: "nova", nome: CATEGORIA_PADRAO });
    assert.deepEqual(destinoDoServico({ atividades: [CABELO] }, "Unhas  e  pés"), { tipo: "nova", nome: "Unhas e pés" });
  });

  it("sugere a categoria com mais serviços (empate: a primeira); sem nenhuma, vazio", () => {
    assert.equal(categoriaSugerida({ atividades: [BARBA, CABELO] }), "Cabelo");
    assert.equal(categoriaSugerida({ atividades: [atividade("x", "X"), atividade("y", "Y")] }), "X");
    assert.equal(categoriaSugerida({ atividades: [] }), "");
  });

  it("horários de categoria nova: copiar os de uma que já tem, o padrão seg–sex 08–18 ou depois", () => {
    const opcoes = opcoesDeHorarios({ atividades: [CABELO, BARBA] });
    assert.deepEqual(
      opcoes.map((opcao) => opcao.tipo),
      ["copiar", "padrao", "depois"],
      "Barba não tem horários: não é oferecida para copiar",
    );
    assert.deepEqual(periodosDaOrigem(opcoes[0] ?? { tipo: "depois" }), SEG);
    assert.deepEqual(periodosDaOrigem({ tipo: "padrao" }), HORARIOS_ATENDIMENTO_PADRAO);
    assert.deepEqual(periodosDaOrigem({ tipo: "depois" }), []);
  });

  it("limites de sempre: 20 serviços por categoria e 10 categorias próprias", () => {
    const cheia = atividade("a9", "Cheia", { servicosOferecidos: Array.from({ length: 20 }, (_, i) => servico(`x${i}`, `S${i}`)) });
    assert.match(motivoSemEspaco({ atividades: [cheia] }, { tipo: "existente", atividade: cheia }) ?? "", /20 serviços/);
    const dez = Array.from({ length: 10 }, (_, i) => atividade(`l${i}`, `L${i}`));
    assert.match(motivoSemEspaco({ atividades: dez }, { tipo: "nova", nome: "Outra" }) ?? "", /10 grupos/);
    // Do catálogo não conta no limite das próprias.
    assert.equal(motivoSemEspaco({ atividades: [...dez.slice(1), atividade("c", "Cat", { origem: "catalogo" })] }, { tipo: "nova", nome: "Outra" }), null);
  });
});

describe("cadastrar: orquestra as rotas existentes, sem deixar categoria órfã", () => {
  type R = { ok: true; dados: RespostaAgendaDaIdentidade } | { ok: false; status: number; mensagem: string; codigo?: string | null };
  const agendaCom = (atividades: AtividadeDaAgenda[]): R => ({ ok: true, dados: { agenda: { id: "g", identidadeId: "i", ativa: true, fusoHorario: "America/Sao_Paulo", antecedenciaMinimaMinutos: 0, janelaMaximaDias: 30, intervaloMinutos: 0, lembretesMinutos: [], antecedenciaAlteracaoClienteMinutos: 0, passoHorariosMinutos: 15, bloqueios: [], atividades } } });
  const ENTRADA = { nome: "Corte", descricao: null, precoCentavos: 4000, duracaoMinutos: 30 };

  function portas(falharEm: string | null = null) {
    const chamadas: string[] = [];
    const NOVA = atividade("nova", "Serviços");
    const responder = (nome: string): Promise<R> => {
      chamadas.push(nome);
      if (nome.startsWith(falharEm ?? "—")) return Promise.resolve({ ok: false, status: 409, mensagem: "API", codigo: "SERVICO_OFERECIDO_DUPLICADO" });
      return Promise.resolve(agendaCom([CABELO, NOVA]));
    };
    const api: PortasDaAgenda<R> = {
      criarAtividade: (nome) => responder(`criar ${nome}`),
      editarAtividade: (id, entrada) => responder(`agendamento ${id} ${String(entrada.permiteAgendamento)}`),
      removerAtividade: (id) => responder(`remover ${id}`),
      salvarHorarios: (id, entrada) => responder(`horarios ${id} ${entrada.periodos.length}`),
      adicionarServico: (id, entrada) => responder(`servico ${id} ${entrada.nome}`),
    };
    return { api, chamadas };
  }

  it("categoria existente: só adiciona o serviço (horários e agendamento dela não mudam)", async () => {
    const { api, chamadas } = portas();
    const resultado = await cadastrarServico(api, { agenda: { atividades: [CABELO] }, destino: { tipo: "existente", atividade: CABELO }, servico: ENTRADA, periodos: SEG, permitirAgendamento: false });
    assert.equal(resultado.ok, true);
    assert.deepEqual(chamadas, ["servico a1 Corte"]);
  });

  it("categoria nova: cria, grava horários, liga o agendamento e adiciona o serviço — nessa ordem", async () => {
    const { api, chamadas } = portas();
    await cadastrarServico(api, { agenda: { atividades: [CABELO] }, destino: { tipo: "nova", nome: "Serviços" }, servico: ENTRADA, periodos: SEG, permitirAgendamento: true });
    assert.deepEqual(chamadas, ["criar Serviços", "horarios nova 1", "agendamento nova true", "servico nova Corte"]);
  });

  it("'definir depois' e agendamento desligado: nenhum passo a mais", async () => {
    const { api, chamadas } = portas();
    await cadastrarServico(api, { agenda: { atividades: [CABELO] }, destino: { tipo: "nova", nome: "Serviços" }, servico: ENTRADA, periodos: [], permitirAgendamento: false });
    assert.deepEqual(chamadas, ["criar Serviços", "servico nova Corte"]);
  });

  it("falhou depois de criar a categoria: ela é removida e o erro volta na língua da tela", async () => {
    const { api, chamadas } = portas("servico");
    const resultado = await cadastrarServico(api, { agenda: { atividades: [CABELO] }, destino: { tipo: "nova", nome: "Serviços" }, servico: ENTRADA, periodos: SEG, permitirAgendamento: true });
    assert.deepEqual(chamadas, ["criar Serviços", "horarios nova 1", "agendamento nova true", "servico nova Corte", "remover nova"]);
    assert.ok(!resultado.ok && resultado.mensagem === "Já existe um serviço com esse nome neste grupo.");
  });

  it("falhou ao criar a categoria: nada a desfazer", async () => {
    const { api, chamadas } = portas("criar");
    const resultado = await cadastrarServico(api, { agenda: { atividades: [CABELO] }, destino: { tipo: "nova", nome: "Serviços" }, servico: ENTRADA, periodos: SEG, permitirAgendamento: true });
    assert.equal(resultado.ok, false);
    assert.deepEqual(chamadas, ["criar Serviços"]);
  });
});

describe("gerenciar grupos", () => {
  it("remover só o grupo livre e vazio: com serviços ou do Perfil Profissional, diz por quê (nada é apagado junto)", () => {
    assert.equal(motivoParaNaoRemover(atividade("v", "Vazio")), null);
    assert.match(motivoParaNaoRemover(CABELO) ?? "", /2 serviços.*nenhum serviço é apagado junto/);
    assert.match(motivoParaNaoRemover(atividade("c", "Eletricista", { origem: "catalogo" })) ?? "", /Perfil Profissional/);
  });

  it("criar respeita o limite de grupos próprios; nome repetido é detectado sem acento/maiúscula, menos o próprio", () => {
    assert.equal(motivoParaNaoCriarGrupo({ atividades: [CABELO] }), null);
    assert.match(motivoParaNaoCriarGrupo({ atividades: Array.from({ length: 10 }, (_, i) => atividade(`l${i}`, `L${i}`)) }) ?? "", /10 grupos/);
    assert.equal(nomeDeGrupoRepetido({ atividades: [CABELO, BARBA] }, " cabélo "), true);
    assert.equal(nomeDeGrupoRepetido({ atividades: [CABELO, BARBA] }, "Cabelo", "a1"), false);
    assert.equal(quantosServicos(0), "Nenhum serviço");
    assert.equal(quantosServicos(1), "1 serviço");
  });
});
