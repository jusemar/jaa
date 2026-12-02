import type { Banco } from "@jaa/banco";
import { AVISO_ENCAIXE_COM_RISCO, demonstrativoFinanceiroSchema, detalheAgendamentoSchema, financeiroDoAgendamentoSchema, lancamentoFinanceiroSchema, linkDemonstrativoSchema, pendenciasPagaveisSchema, listaLancamentosSchema, listaPedidosCorrecaoSchema, pedidoCorrecaoSchema, type ErroApi } from "@jaa/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import * as z from "zod";
import type { Lado, ResultadoGestao } from "../../agendamentos/casos-de-uso/gerir-agendamento.js";
import { buscarAgendamentoComPartes } from "../../agendamentos/repositorios/repositorio-agendamentos.js";
import { MENSAGEM_SEM_AGENDA } from "../../agendas/rotas/rotas-agenda.js";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAtuante, exigirIdentidadeAutenticada, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { autorizarEmpresa, exigirCapacidadeDaIdentidadeAtuante } from "../../empresas/lib/autorizacao-empresas.js";
import { empresaDaIdentidade, identidadeDaEmpresa } from "../../equipe/repositorios/repositorio-vinculos.js";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import {
  criarLinkDoDemonstrativo,
  demonstrativoFinanceiro,
  listarLancamentosDoLado,
  pendenciasPagaveis,
  listarPedidosDeCorrecao,
  pdfDoDemonstrativo,
  pdfPeloLink,
  registrarAcerto,
  registrarAjuste,
  registrarAjusteDaConta,
  registrarEstorno,
  responderCorrecao,
  snapshotDoAtendimento,
  solicitarCorrecao,
  type ContextoFinanceiro,
  type ErroFinanceiro,
  type ResultadoLancamento,
  type ResultadoPedido,
} from "../casos-de-uso/conta-do-vinculo.js";
import { concederDesconto, responderDesconto, retirarDesconto } from "../casos-de-uso/descontos.js";

const responder = (resposta: FastifyReply, status: number, erro: ErroApi) => resposta.code(status).send(erro);
const NAO_ENCONTRADO: ErroApi = { codigo: "DEMONSTRATIVO_NAO_ENCONTRADO", mensagem: "Não encontrado." };
const AGENDAMENTO_NAO_ENCONTRADO: ErroApi = { codigo: "AGENDAMENTO_NAO_ENCONTRADO", mensagem: "Agendamento não encontrado." };

function erroFinanceiro(resposta: FastifyReply, erro: ErroFinanceiro) {
  switch (erro.tipo) {
    case "nao-encontrado":
      return responder(resposta, 404, NAO_ENCONTRADO);
    case "dados-invalidos":
      return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: erro.mensagem });
    case "recusado":
      return responder(resposta, erro.status, { codigo: erro.codigo, mensagem: erro.mensagem });
  }
}

function concluirLancamento(resposta: FastifyReply, resultado: ResultadoLancamento) {
  if (resultado.tipo !== "ok") return erroFinanceiro(resposta, resultado);
  return resposta.code(resultado.criado ? 201 : 200).send(lancamentoFinanceiroSchema.parse(resultado.lancamento));
}

function concluirPedido(resposta: FastifyReply, resultado: ResultadoPedido) {
  if (resultado.tipo !== "ok") return erroFinanceiro(resposta, resultado);
  return resposta.code(resultado.criado ? 201 : 200).send(pedidoCorrecaoSchema.parse(resultado.pedido));
}

function concluirGestao(resposta: FastifyReply, resultado: ResultadoGestao) {
  switch (resultado.tipo) {
    case "ok":
      return detalheAgendamentoSchema.parse(resultado.detalhe);
    case "nao-encontrado":
      return responder(resposta, 404, AGENDAMENTO_NAO_ENCONTRADO);
    case "dados-invalidos":
      return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    case "recusado":
      return responder(resposta, 409, { codigo: resultado.codigo, mensagem: resultado.mensagem });
    case "risco":
      return responder(resposta, 409, { codigo: "ENCAIXE_COM_RISCO", mensagem: AVISO_ENCAIXE_COM_RISCO });
    default:
      return responder(resposta, 409, { codigo: "TRANSICAO_DE_AGENDAMENTO_INVALIDA", mensagem: "Este atendimento não permite mais essa ação." });
  }
}

function enviarPdf(resposta: FastifyReply, pdf: Buffer, nome: string) {
  return resposta.header("content-type", "application/pdf").header("content-disposition", `attachment; filename="${nome}"`).header("cache-control", "no-store").send(pdf);
}

/**
 * FINANCEIRO. O lado vem da ROTA, a identidade da SESSÃO; nada do corpo escolhe quem age:
 * - `/empresas/:empresaId/financeiro/...`: quem opera a empresa, com `ver-financeiro` / `gerenciar-financeiro`;
 * - `/financeiro/...`: o PROFISSIONAL, sempre a identidade pessoal da sessão (só os vínculos dele), SÓ LEITURA:
 *   pagamentos, ajustes, estornos e correções são registrados pela empresa (os comandos respondem 403);
 * - `/agenda|/equipe/agendamentos/:id/...`: desconto e o financeiro de UM atendimento, por quem o administra.
 * O CLIENTE do atendimento não tem rota nenhuma aqui. Vínculo, lançamento ou empresa de outro = 404.
 */
export function registrarRotasFinanceiro(servidor: FastifyInstance, dependencias: { banco: Banco; autenticacao: Autenticacao; eventosMensagens: CanalEventosMensagens }) {
  const { banco } = dependencias;
  const daPessoa = exigirIdentidadeAutenticada(dependencias);
  const atuante = exigirIdentidadeAtuante(dependencias);
  const comAgenda = [atuante, exigirCapacidadeDaIdentidadeAtuante(banco, "agenda", MENSAGEM_SEM_AGENDA)];
  const comCard = { banco, eventosMensagens: dependencias.eventosMensagens };

  const portas: ReadonlyArray<{ prefixo: string; contexto: (requisicao: FastifyRequest, permissao: "ver-financeiro" | "gerenciar-financeiro") => Promise<ContextoFinanceiro | null> }> = [
    {
      prefixo: "/empresas/:empresaId/financeiro",
      contexto: async (requisicao, permissao) => {
        const empresa = z.object({ empresaId: z.uuid() }).safeParse(requisicao.params);
        if (!empresa.success) return null;
        const { usuarioId } = obterIdentidadeExigida(requisicao);
        if (!(await autorizarEmpresa(banco, usuarioId, empresa.data.empresaId, permissao))) return null;
        const identidade = await identidadeDaEmpresa(banco, empresa.data.empresaId);
        return identidade ? { lado: "empresa", usuarioId, identidadeId: identidade.id, empresaId: empresa.data.empresaId } : null;
      },
    },
    {
      prefixo: "/financeiro",
      contexto: async (requisicao) => {
        const { usuarioId, identidadeId } = obterIdentidadeExigida(requisicao);
        return { lado: "profissional", usuarioId, identidadeId };
      },
    },
  ];

  for (const { prefixo, contexto } of portas) {
    servidor.get(`${prefixo}/demonstrativo`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const quem = await contexto(requisicao, "ver-financeiro");
      if (!quem) return responder(resposta, 404, NAO_ENCONTRADO);
      const resultado = await demonstrativoFinanceiro(banco, quem, requisicao.query);
      if (resultado.tipo !== "ok") return erroFinanceiro(resposta, resultado);
      resposta.header("cache-control", "no-store");
      return demonstrativoFinanceiroSchema.parse(resultado.demonstrativo);
    });

    servidor.get(`${prefixo}/lancamentos`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const quem = await contexto(requisicao, "ver-financeiro");
      if (!quem) return responder(resposta, 404, NAO_ENCONTRADO);
      const resultado = await listarLancamentosDoLado(banco, quem, requisicao.query);
      if (resultado.tipo !== "ok") return erroFinanceiro(resposta, resultado);
      resposta.header("cache-control", "no-store");
      return listaLancamentosSchema.parse(resultado.lista);
    });

    servidor.get(`${prefixo}/demonstrativo.pdf`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const quem = await contexto(requisicao, "ver-financeiro");
      if (!quem) return responder(resposta, 404, NAO_ENCONTRADO);
      const resultado = await pdfDoDemonstrativo(banco, quem, requisicao.query);
      return resultado.tipo === "ok" ? enviarPdf(resposta, resultado.pdf, resultado.nome) : erroFinanceiro(resposta, resultado);
    });

    servidor.post(`${prefixo}/demonstrativo/link`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const quem = await contexto(requisicao, "ver-financeiro");
      if (!quem) return responder(resposta, 404, NAO_ENCONTRADO);
      const resultado = await criarLinkDoDemonstrativo(banco, quem, requisicao.body);
      if (resultado.tipo !== "ok") return erroFinanceiro(resposta, resultado);
      return resposta.code(201).send(linkDemonstrativoSchema.parse(resultado.link));
    });

    servidor.get(`${prefixo}/pedidos-correcao`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const quem = await contexto(requisicao, "ver-financeiro");
      if (!quem) return responder(resposta, 404, NAO_ENCONTRADO);
      resposta.header("cache-control", "no-store");
      return listaPedidosCorrecaoSchema.parse(await listarPedidosDeCorrecao(banco, quem));
    });

    // O que dá para pagar (só atendimentos ainda não pagos; ajuste nunca vira cobrança).
    servidor.get(`${prefixo}/pendencias`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const quem = await contexto(requisicao, "ver-financeiro");
      if (!quem) return responder(resposta, 404, NAO_ENCONTRADO);
      resposta.header("cache-control", "no-store");
      return pendenciasPagaveisSchema.parse(await pendenciasPagaveis(banco, quem));
    });

    const noVinculo = async (requisicao: FastifyRequest) => {
      const vinculo = z.object({ vinculoId: z.uuid() }).safeParse(requisicao.params);
      const quem = vinculo.success ? await contexto(requisicao, "gerenciar-financeiro") : null;
      return vinculo.success && quem ? { quem, vinculoId: vinculo.data.vinculoId } : null;
    };

    servidor.post(`${prefixo}/vinculos/:vinculoId/acertos`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const alvo = await noVinculo(requisicao);
      return alvo ? concluirLancamento(resposta, await registrarAcerto(comCard, alvo.quem, alvo.vinculoId, requisicao.body)) : responder(resposta, 404, NAO_ENCONTRADO);
    });

    servidor.post(`${prefixo}/vinculos/:vinculoId/pedidos-correcao`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const alvo = await noVinculo(requisicao);
      return alvo ? concluirPedido(resposta, await solicitarCorrecao(comCard, alvo.quem, alvo.vinculoId, requisicao.body)) : responder(resposta, 404, NAO_ENCONTRADO);
    });

    for (const acao of ["aceitar", "recusar", "retirar"] as const) {
      servidor.post(`${prefixo}/vinculos/:vinculoId/pedidos-correcao/:pedidoId/${acao}`, { preHandler: daPessoa }, async (requisicao, resposta) => {
        const alvo = await noVinculo(requisicao);
        const pedido = z.object({ pedidoId: z.uuid() }).safeParse(requisicao.params);
        if (!alvo || !pedido.success) return responder(resposta, 404, NAO_ENCONTRADO);
        return concluirPedido(resposta, await responderCorrecao(comCard, alvo.quem, alvo.vinculoId, pedido.data.pedidoId, acao));
      });
    }

    servidor.post(`${prefixo}/vinculos/:vinculoId/ajustes`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const alvo = await noVinculo(requisicao);
      return alvo ? concluirLancamento(resposta, await registrarAjuste(comCard, alvo.quem, alvo.vinculoId, requisicao.body)) : responder(resposta, 404, NAO_ENCONTRADO);
    });

    // Ajuste de remuneração da CONTA (sem escolher atendimento): pagamento ou devolução feito por fora, sem mexer no
    // saldo. Só a empresa registra; pela porta do profissional o caso de uso responde 403.
    servidor.post(`${prefixo}/vinculos/:vinculoId/ajuste-remuneracao`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const alvo = await noVinculo(requisicao);
      return alvo ? concluirLancamento(resposta, await registrarAjusteDaConta(comCard, alvo.quem, alvo.vinculoId, requisicao.body)) : responder(resposta, 404, NAO_ENCONTRADO);
    });

    servidor.post(`${prefixo}/vinculos/:vinculoId/lancamentos/:lancamentoId/estorno`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const alvo = await noVinculo(requisicao);
      const lancamento = z.object({ lancamentoId: z.uuid() }).safeParse(requisicao.params);
      if (!alvo || !lancamento.success) return responder(resposta, 404, NAO_ENCONTRADO);
      return concluirLancamento(resposta, await registrarEstorno(comCard, alvo.quem, alvo.vinculoId, lancamento.data.lancamentoId, requisicao.body));
    });
  }

  // O token É a autorização deste caminho (2 minutos); o servidor ainda confere se a conta continua podendo ver.
  servidor.get("/publico/demonstrativos/:token", async (requisicao, resposta) => {
    const token = z.object({ token: z.string().min(20).max(100) }).safeParse(requisicao.params);
    if (!token.success) return responder(resposta, 404, NAO_ENCONTRADO);
    const resultado = await pdfPeloLink(banco, token.data.token);
    return resultado.tipo === "ok" ? enviarPdf(resposta, resultado.pdf, resultado.nome) : erroFinanceiro(resposta, resultado);
  });

  /* ---------- Um atendimento: desconto e financeiro ---------- */

  async function ladoDaEmpresa(requisicao: FastifyRequest): Promise<Lado | null> {
    const { identidadeId, tipoIdentidade, usuarioId } = obterIdentidadeExigida(requisicao);
    if (tipoIdentidade !== "empresarial") return null;
    const empresaId = await empresaDaIdentidade(banco, identidadeId);
    return empresaId && (await autorizarEmpresa(banco, usuarioId, empresaId, "gerenciar-financeiro")) ? { papel: "empresa", identidadeId } : null;
  }

  for (const porta of [
    { base: "/agenda", preHandler: comAgenda, lado: async (requisicao: FastifyRequest): Promise<Lado | null> => ({ papel: "profissional", identidadeId: obterIdentidadeExigida(requisicao).identidadeId }) },
    { base: "/equipe", preHandler: [atuante], lado: ladoDaEmpresa },
  ]) {
    const noAgendamento = `${porta.base}/agendamentos/:agendamentoId`;
    const alvo = async (requisicao: FastifyRequest) => {
      const id = z.object({ agendamentoId: z.uuid() }).safeParse(requisicao.params);
      const lado = id.success ? await porta.lado(requisicao) : null;
      return id.success && lado ? { lado, id: id.data.agendamentoId, usuarioId: obterIdentidadeExigida(requisicao).usuarioId } : null;
    };

    servidor.get(`${noAgendamento}/financeiro`, { preHandler: porta.preHandler }, async (requisicao, resposta) => {
      const dados = await alvo(requisicao);
      if (!dados || !(await buscarAgendamentoComPartes(banco, dados.id, dados.lado))) return responder(resposta, 404, AGENDAMENTO_NAO_ENCONTRADO);
      resposta.header("cache-control", "no-store");
      return financeiroDoAgendamentoSchema.parse({ snapshot: await snapshotDoAtendimento(banco, dados.id) });
    });

    servidor.post(`${noAgendamento}/desconto`, { preHandler: porta.preHandler }, async (requisicao, resposta) => {
      const dados = await alvo(requisicao);
      return dados ? concluirGestao(resposta, await concederDesconto(comCard, dados.lado, dados.id, requisicao.body, dados.usuarioId)) : responder(resposta, 404, AGENDAMENTO_NAO_ENCONTRADO);
    });

    for (const [acao, executar] of [
      ["aceitar", (dados, descontoId) => responderDesconto(comCard, dados.lado, dados.id, descontoId, true, dados.usuarioId)],
      ["recusar", (dados, descontoId) => responderDesconto(comCard, dados.lado, dados.id, descontoId, false, dados.usuarioId)],
      ["retirar", (dados, descontoId) => retirarDesconto(comCard, dados.lado, dados.id, descontoId, dados.usuarioId)],
    ] as ReadonlyArray<[string, (dados: { lado: Lado; id: string; usuarioId: string }, descontoId: string) => Promise<ResultadoGestao>]>) {
      servidor.post(`${noAgendamento}/desconto/:descontoId/${acao}`, { preHandler: porta.preHandler }, async (requisicao, resposta) => {
        const dados = await alvo(requisicao);
        const desconto = z.object({ descontoId: z.uuid() }).safeParse(requisicao.params);
        if (!dados || !desconto.success) return responder(resposta, 404, AGENDAMENTO_NAO_ENCONTRADO);
        return concluirGestao(resposta, await executar(dados, desconto.data.descontoId));
      });
    }
  }
}
