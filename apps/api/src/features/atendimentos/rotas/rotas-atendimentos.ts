import type { Banco } from "@jaa/banco";
import {
  AVISO_ENCAIXE_COM_RISCO,
  agendamentoSchema,
  analiseEncaixeSchema,
  detalheAgendamentoSchema,
  historicoClienteSchema,
  listaObservacoesSchema,
  minhasFilasSchema,
  painelFilaSchema,
  resultadoBloqueioExtraordinarioSchema,
  type ErroApi,
} from "@jaa/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import * as z from "zod";
import type { Lado, ResultadoGestao } from "../../agendamentos/casos-de-uso/gerir-agendamento.js";
import { MENSAGEM_SEM_AGENDA } from "../../agendas/rotas/rotas-agenda.js";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAtuante, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { autorizarEmpresa, exigirCapacidadeDaIdentidadeAtuante } from "../../empresas/lib/autorizacao-empresas.js";
import { empresaDaIdentidade } from "../../equipe/repositorios/repositorio-vinculos.js";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import {
  adicionarNaFila,
  analisarEncaixe,
  atenderDaFila,
  chamarProximo,
  entrarNaFila,
  minhasFilas,
  painelDaFila,
  pularDaFila,
  registrarEncaixe,
  sairDaFila,
  trocarNaFila,
  type ResultadoEncaixe,
} from "../casos-de-uso/encaixes-e-fila.js";
import {
  adicionarObservacaoInterna,
  adicionarServicoExtra,
  anteciparAtendimento,
  avisarAtraso,
  historicoDoCliente,
  iniciarAtendimento,
  listarObservacoesInternas,
  registrarBloqueioExtraordinario,
  registrarChegada,
  responderOfertaDoAtendimento,
  responderServicoExtra,
  trocarProfissional,
} from "../casos-de-uso/operar-atendimento.js";

const responder = (resposta: FastifyReply, status: number, erro: ErroApi) => resposta.code(status).send(erro);
const parametrosAgendamento = z.object({ agendamentoId: z.uuid() });
const parametrosEntrada = z.object({ entradaId: z.uuid() });
const AGENDAMENTO_NAO_ENCONTRADO: ErroApi = { codigo: "AGENDAMENTO_NAO_ENCONTRADO", mensagem: "Agendamento não encontrado." };
const ENTRADA_NAO_ENCONTRADA: ErroApi = { codigo: "ENTRADA_FILA_NAO_ENCONTRADA", mensagem: "Esta entrada não está mais na fila." };

function concluirGestao(resposta: FastifyReply, resultado: ResultadoGestao) {
  switch (resultado.tipo) {
    case "ok":
      return detalheAgendamentoSchema.parse(resultado.detalhe);
    case "nao-encontrado":
      return responder(resposta, 404, AGENDAMENTO_NAO_ENCONTRADO);
    case "transicao-invalida":
      return responder(resposta, 409, { codigo: "TRANSICAO_DE_AGENDAMENTO_INVALIDA", mensagem: "Este atendimento não permite mais essa ação." });
    case "prazo-encerrado":
      return responder(resposta, 409, { codigo: "PRAZO_ALTERACAO_AGENDAMENTO_ENCERRADO", mensagem: "O prazo para esta alteração já terminou." });
    case "ainda-nao-comecou":
      return responder(resposta, 409, { codigo: "AGENDAMENTO_AINDA_NAO_COMECOU", mensagem: "Só depois do horário marcado." });
    case "horario-indisponivel":
      return responder(resposta, 409, { codigo: "HORARIO_INDISPONIVEL", mensagem: resultado.mensagem ?? "Esse horário não está mais disponível." });
    case "dados-invalidos":
      return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    case "fora-da-janela":
      return responder(resposta, 409, { codigo: "FORA_DA_JANELA_DE_CHEGADA", mensagem: "Avise que chegou perto do horário do atendimento." });
    case "risco":
      return responder(resposta, 409, { codigo: "ENCAIXE_COM_RISCO", mensagem: AVISO_ENCAIXE_COM_RISCO });
    case "recusado":
      return responder(resposta, 409, { codigo: resultado.codigo, mensagem: resultado.mensagem });
  }
}

function concluirEncaixe(resposta: FastifyReply, resultado: ResultadoEncaixe) {
  switch (resultado.tipo) {
    case "criado":
      return resposta.code(201).send(agendamentoSchema.parse(resultado.agendamento));
    case "ja-existente":
      return agendamentoSchema.parse(resultado.agendamento);
    case "dados-invalidos":
      return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    case "servico-nao-encontrado":
      return responder(resposta, 404, { codigo: "OFERTA_NAO_ENCONTRADA", mensagem: "Este serviço não está disponível." });
    case "cliente-nao-encontrado":
      return responder(resposta, 404, { codigo: "IDENTIDADE_NAO_ENCONTRADA", mensagem: "Cliente não encontrado. Ele precisa ter conta no Jaaa." });
    case "conflito":
      return responder(resposta, 409, { codigo: "HORARIO_INDISPONIVEL", mensagem: "O profissional está ocupado neste horário." });
    case "risco":
      return responder(resposta, 409, { codigo: "ENCAIXE_COM_RISCO", mensagem: AVISO_ENCAIXE_COM_RISCO });
    case "comunicacao-bloqueada":
      return responder(resposta, 403, { codigo: "COMUNICACAO_BLOQUEADA", mensagem: "Não é possível agendar com esta pessoa." });
  }
}

type ErroDaFila = { tipo: "dados-invalidos"; mensagem: string } | { tipo: "nao-encontrada" } | { tipo: "servico-nao-encontrado" } | { tipo: "ja-esta-na-fila" } | { tipo: "fila-vazia" } | { tipo: "transicao-invalida" };

function erroDaFila(resposta: FastifyReply, erro: ErroDaFila) {
  switch (erro.tipo) {
    case "dados-invalidos":
      return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: erro.mensagem });
    case "nao-encontrada":
      return responder(resposta, 404, ENTRADA_NAO_ENCONTRADA);
    case "servico-nao-encontrado":
      return responder(resposta, 404, { codigo: "OFERTA_NAO_ENCONTRADA", mensagem: "Este serviço não está disponível com este profissional." });
    case "ja-esta-na-fila":
      return responder(resposta, 409, { codigo: "JA_ESTA_NA_FILA", mensagem: "Já está na fila de espera." });
    case "fila-vazia":
      return responder(resposta, 409, { codigo: "FILA_VAZIA", mensagem: "Ninguém esperando por este atendimento." });
    case "transicao-invalida":
      return responder(resposta, 409, { codigo: "TRANSICAO_DE_AGENDAMENTO_INVALIDA", mensagem: "Esta entrada não está mais em aberto." });
  }
}

/**
 * OPERAÇÃO DO ATENDIMENTO. O lado vem da ROTA, a identidade da SESSÃO:
 * - `/agendamentos/...`: o CLIENTE (Cheguei, responder ofertas e extras); `/fila/...`: a fila dele;
 * - `/agenda/...`: o DONO da agenda (profissional, ou a empresa nos serviços da própria agenda);
 * - `/equipe/...`: a EMPRESA, nos atendimentos marcados por ela (`gerenciar-equipe` + capacidade `equipe`).
 * Atendimento de outro lado = 404, indistinguível de inexistente. Trocar profissional é só da empresa.
 */
export function registrarRotasAtendimentos(servidor: FastifyInstance, dependencias: { banco: Banco; autenticacao: Autenticacao; eventosMensagens: CanalEventosMensagens }) {
  const { banco } = dependencias;
  const atuante = exigirIdentidadeAtuante(dependencias);
  const comAgenda = [atuante, exigirCapacidadeDaIdentidadeAtuante(banco, "agenda", MENSAGEM_SEM_AGENDA)];
  const comCard = { banco, eventosMensagens: dependencias.eventosMensagens };

  async function ladoDoDono(requisicao: FastifyRequest): Promise<Lado | null> {
    return { papel: "profissional", identidadeId: obterIdentidadeExigida(requisicao).identidadeId };
  }

  async function ladoDaEmpresa(requisicao: FastifyRequest): Promise<Lado | null> {
    const { identidadeId, tipoIdentidade, usuarioId } = obterIdentidadeExigida(requisicao);
    if (tipoIdentidade !== "empresarial") return null;
    const empresaId = await empresaDaIdentidade(banco, identidadeId);
    return empresaId && (await autorizarEmpresa(banco, usuarioId, empresaId, "gerenciar-equipe")) ? { papel: "empresa", identidadeId } : null;
  }

  /* ---------- Quem administra: as mesmas ações pelas duas portas ---------- */

  for (const porta of [
    { base: "/agenda", preHandler: comAgenda, lado: ladoDoDono },
    { base: "/equipe", preHandler: [atuante], lado: ladoDaEmpresa },
  ]) {
    const { preHandler, lado: resolver, base } = porta;
    const noAgendamento = `${base}/agendamentos/:agendamentoId`;
    const alvo = async (requisicao: FastifyRequest) => {
      const id = parametrosAgendamento.safeParse(requisicao.params);
      const lado = id.success ? await resolver(requisicao) : null;
      return id.success && lado ? { lado, id: id.data.agendamentoId, usuarioId: obterIdentidadeExigida(requisicao).usuarioId } : null;
    };

    const acoes: ReadonlyArray<[string, (dados: NonNullable<Awaited<ReturnType<typeof alvo>>>, corpo: unknown) => Promise<ResultadoGestao>]> = [
      ["chegou", ({ lado, id }) => registrarChegada(comCard, lado, id)],
      ["iniciar", ({ lado, id }) => iniciarAtendimento(comCard, lado, id)],
      ["extras", ({ lado, id, usuarioId }, corpo) => adicionarServicoExtra(comCard, lado, id, corpo, usuarioId)],
      ["antecipar", ({ lado, id, usuarioId }, corpo) => anteciparAtendimento(comCard, lado, id, corpo, usuarioId)],
      ["avisar-atraso", ({ lado, id }) => avisarAtraso(comCard, lado, id)],
    ];
    for (const [caminho, executar] of acoes) {
      servidor.post(`${noAgendamento}/${caminho}`, { preHandler }, async (requisicao, resposta) => {
        const dados = await alvo(requisicao);
        return dados ? concluirGestao(resposta, await executar(dados, requisicao.body)) : responder(resposta, 404, AGENDAMENTO_NAO_ENCONTRADO);
      });
    }

    servidor.get(`${noAgendamento}/observacoes`, { preHandler }, async (requisicao, resposta) => {
      const dados = await alvo(requisicao);
      const itens = dados ? await listarObservacoesInternas(banco, dados.lado, dados.id) : null;
      return itens ? listaObservacoesSchema.parse({ itens }) : responder(resposta, 404, AGENDAMENTO_NAO_ENCONTRADO);
    });

    servidor.post(`${noAgendamento}/observacoes`, { preHandler }, async (requisicao, resposta) => {
      const dados = await alvo(requisicao);
      const resultado = dados ? await adicionarObservacaoInterna(banco, dados.lado, dados.id, requisicao.body, dados.usuarioId) : null;
      if (!resultado) return responder(resposta, 404, AGENDAMENTO_NAO_ENCONTRADO);
      if ("tipo" in resultado) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
      return resposta.code(201).send(listaObservacoesSchema.parse({ itens: resultado }));
    });

    const semLado = (resposta: FastifyReply) => responder(resposta, 404, { codigo: "AGENDA_NAO_ENCONTRADA", mensagem: "Agenda não encontrada." });

    servidor.get(`${base}/encaixes/analise`, { preHandler }, async (requisicao, resposta) => {
      const lado = await resolver(requisicao);
      if (!lado) return semLado(resposta);
      const resultado = await analisarEncaixe(banco, lado, requisicao.query);
      if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
      if (resultado.tipo === "servico-nao-encontrado") return responder(resposta, 404, { codigo: "OFERTA_NAO_ENCONTRADA", mensagem: "Este serviço não está disponível." });
      resposta.header("cache-control", "no-store");
      return analiseEncaixeSchema.parse(resultado.analise);
    });

    servidor.post(`${base}/encaixes`, { preHandler }, async (requisicao, resposta) => {
      const lado = await resolver(requisicao);
      if (!lado) return semLado(resposta);
      return concluirEncaixe(resposta, await registrarEncaixe(comCard, lado, requisicao.body, obterIdentidadeExigida(requisicao).usuarioId));
    });

    servidor.post(`${base}/bloqueios-extraordinarios`, { preHandler }, async (requisicao, resposta) => {
      const lado = await resolver(requisicao);
      if (!lado) return semLado(resposta);
      const resultado = await registrarBloqueioExtraordinario(banco, lado, requisicao.body);
      if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
      if (resultado.tipo === "sem-agenda") return semLado(resposta);
      if (resultado.tipo === "vinculo-nao-encontrado") return responder(resposta, 404, { codigo: "VINCULO_NAO_ENCONTRADO", mensagem: "Vínculo não encontrado." });
      return resposta.code(201).send(resultadoBloqueioExtraordinarioSchema.parse(resultado.resultado));
    });

    servidor.get(`${base}/clientes/:clienteId/historico`, { preHandler }, async (requisicao, resposta) => {
      const lado = await resolver(requisicao);
      const cliente = z.object({ clienteId: z.uuid() }).safeParse(requisicao.params);
      if (!lado || !cliente.success) return semLado(resposta);
      const resultado = await historicoDoCliente(banco, lado, cliente.data.clienteId, requisicao.query);
      if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
      return historicoClienteSchema.parse(resultado.historico);
    });

    /* Fila */
    servidor.get(`${base}/fila`, { preHandler }, async (requisicao, resposta) => {
      const lado = await resolver(requisicao);
      return lado ? painelFilaSchema.parse({ itens: await painelDaFila(banco, lado) }) : semLado(resposta);
    });

    servidor.post(`${base}/fila`, { preHandler }, async (requisicao, resposta) => {
      const lado = await resolver(requisicao);
      if (!lado) return semLado(resposta);
      const resultado = await adicionarNaFila(banco, lado, requisicao.body, obterIdentidadeExigida(requisicao).usuarioId);
      if (resultado.tipo !== "ok") return erroDaFila(resposta, resultado);
      return resposta.code(201).send(painelFilaSchema.parse({ itens: await painelDaFila(banco, lado) }));
    });

    servidor.post(`${base}/fila/chamar`, { preHandler }, async (requisicao, resposta) => {
      const lado = await resolver(requisicao);
      if (!lado) return semLado(resposta);
      const resultado = await chamarProximo(comCard, lado, requisicao.body, obterIdentidadeExigida(requisicao).usuarioId);
      return resultado.tipo === "ok" ? painelFilaSchema.parse({ itens: resultado.entradas }) : erroDaFila(resposta, resultado);
    });

    servidor.post(`${base}/fila/:entradaId/pular`, { preHandler }, async (requisicao, resposta) => {
      const lado = await resolver(requisicao);
      const id = parametrosEntrada.safeParse(requisicao.params);
      if (!lado || !id.success) return responder(resposta, 404, ENTRADA_NAO_ENCONTRADA);
      const resultado = await pularDaFila(banco, lado, id.data.entradaId, obterIdentidadeExigida(requisicao).usuarioId);
      return resultado.tipo === "ok" ? painelFilaSchema.parse({ itens: resultado.entradas }) : erroDaFila(resposta, resultado);
    });

    servidor.post(`${base}/fila/:entradaId/trocar`, { preHandler }, async (requisicao, resposta) => {
      const lado = await resolver(requisicao);
      const id = parametrosEntrada.safeParse(requisicao.params);
      if (!lado || !id.success) return responder(resposta, 404, ENTRADA_NAO_ENCONTRADA);
      const resultado = await trocarNaFila(banco, lado, id.data.entradaId, requisicao.body, obterIdentidadeExigida(requisicao).usuarioId);
      return resultado.tipo === "ok" ? painelFilaSchema.parse({ itens: await painelDaFila(banco, lado) }) : erroDaFila(resposta, resultado);
    });

    servidor.post(`${base}/fila/:entradaId/atender`, { preHandler }, async (requisicao, resposta) => {
      const lado = await resolver(requisicao);
      const id = parametrosEntrada.safeParse(requisicao.params);
      if (!lado || !id.success) return responder(resposta, 404, ENTRADA_NAO_ENCONTRADA);
      const resultado = await atenderDaFila(comCard, lado, id.data.entradaId, requisicao.body, obterIdentidadeExigida(requisicao).usuarioId);
      if (resultado.tipo === "nao-encontrada" || resultado.tipo === "ja-esta-na-fila" || resultado.tipo === "fila-vazia" || resultado.tipo === "transicao-invalida") return erroDaFila(resposta, resultado);
      return concluirEncaixe(resposta, resultado);
    });
  }

  // Trocar o profissional: só pela empresa (é ela que tem a equipe).
  servidor.post("/equipe/agendamentos/:agendamentoId/trocar-profissional", { preHandler: atuante }, async (requisicao, resposta) => {
    const id = parametrosAgendamento.safeParse(requisicao.params);
    const lado = id.success ? await ladoDaEmpresa(requisicao) : null;
    if (!id.success || !lado) return responder(resposta, 404, AGENDAMENTO_NAO_ENCONTRADO);
    return concluirGestao(resposta, await trocarProfissional(comCard, lado, id.data.agendamentoId, requisicao.body, obterIdentidadeExigida(requisicao).usuarioId));
  });

  /* ---------- O cliente ---------- */

  const ladoDoCliente = (requisicao: FastifyRequest): Lado => ({ papel: "cliente", identidadeId: obterIdentidadeExigida(requisicao).identidadeId });

  servidor.post("/agendamentos/:agendamentoId/cheguei", { preHandler: atuante }, async (requisicao, resposta) => {
    const id = parametrosAgendamento.safeParse(requisicao.params);
    if (!id.success) return responder(resposta, 404, AGENDAMENTO_NAO_ENCONTRADO);
    return concluirGestao(resposta, await registrarChegada(comCard, ladoDoCliente(requisicao), id.data.agendamentoId));
  });

  for (const [acao, aceitar] of [
    ["aceitar", true],
    ["recusar", false],
  ] as const) {
    servidor.post(`/agendamentos/:agendamentoId/ofertas/:ofertaId/${acao}`, { preHandler: atuante }, async (requisicao, resposta) => {
      const ids = z.object({ agendamentoId: z.uuid(), ofertaId: z.uuid() }).safeParse(requisicao.params);
      if (!ids.success) return responder(resposta, 404, AGENDAMENTO_NAO_ENCONTRADO);
      return concluirGestao(resposta, await responderOfertaDoAtendimento(comCard, ladoDoCliente(requisicao), ids.data.agendamentoId, ids.data.ofertaId, aceitar));
    });
  }

  for (const [acao, autorizar] of [
    ["autorizar", true],
    ["recusar", false],
  ] as const) {
    servidor.post(`/agendamentos/:agendamentoId/extras/:extraId/${acao}`, { preHandler: atuante }, async (requisicao, resposta) => {
      const ids = z.object({ agendamentoId: z.uuid(), extraId: z.uuid() }).safeParse(requisicao.params);
      if (!ids.success) return responder(resposta, 404, AGENDAMENTO_NAO_ENCONTRADO);
      return concluirGestao(resposta, await responderServicoExtra(comCard, ladoDoCliente(requisicao), ids.data.agendamentoId, ids.data.extraId, autorizar));
    });
  }

  /* Fila do cliente: só agindo como PESSOA (empresa não é cliente). */
  servidor.post("/fila", { preHandler: atuante }, async (requisicao, resposta) => {
    const { identidadeId, usuarioId, tipoIdentidade } = obterIdentidadeExigida(requisicao);
    if (tipoIdentidade !== "pessoal") return responder(resposta, 403, { codigo: "IDENTIDADE_NAO_AUTORIZADA", mensagem: "Para entrar na fila, use sua conta pessoal." });
    const resultado = await entrarNaFila(banco, identidadeId, requisicao.body, usuarioId);
    if (resultado.tipo !== "ok") return erroDaFila(resposta, resultado);
    return resposta.code(201).send(minhasFilasSchema.parse({ itens: await minhasFilas(banco, identidadeId) }));
  });

  servidor.get("/fila/minhas", { preHandler: atuante }, async (requisicao) => {
    return minhasFilasSchema.parse({ itens: await minhasFilas(banco, obterIdentidadeExigida(requisicao).identidadeId) });
  });

  servidor.post("/fila/:entradaId/sair", { preHandler: atuante }, async (requisicao, resposta) => {
    const id = parametrosEntrada.safeParse(requisicao.params);
    const { identidadeId, usuarioId } = obterIdentidadeExigida(requisicao);
    if (!id.success) return responder(resposta, 404, ENTRADA_NAO_ENCONTRADA);
    const resultado = await sairDaFila(banco, identidadeId, id.data.entradaId, usuarioId);
    return resultado.tipo === "ok" ? minhasFilasSchema.parse({ itens: await minhasFilas(banco, identidadeId) }) : erroDaFila(resposta, resultado);
  });

  servidor.post("/fila/:entradaId/trocar", { preHandler: atuante }, async (requisicao, resposta) => {
    const id = parametrosEntrada.safeParse(requisicao.params);
    const { identidadeId, usuarioId } = obterIdentidadeExigida(requisicao);
    if (!id.success) return responder(resposta, 404, ENTRADA_NAO_ENCONTRADA);
    const resultado = await trocarNaFila(banco, { papel: "cliente", identidadeId }, id.data.entradaId, requisicao.body, usuarioId);
    return resultado.tipo === "ok" ? minhasFilasSchema.parse({ itens: await minhasFilas(banco, identidadeId) }) : erroDaFila(resposta, resultado);
  });
}
