import type { Banco } from "@jaa/banco";
import {
  avancarStatusPedidoEntradaSchema,
  cancelarPedidoEntradaSchema,
  consultaPedidosEmpresaSchema,
  type ErroApi,
  type ListaPedidosEmpresa,
} from "@jaa/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import * as z from "zod";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAutenticada, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { serializarEmpresaPublica } from "../../catalogo/lib/serializar-catalogo.js";
import {
  alterarStatusPedidoAutorizado,
  confirmarPagamentoEConcluirAutorizado,
  listarPedidosDaEmpresaAutorizado,
  obterPedidoDaEmpresaAutorizado,
  type IntencaoStatus,
  type ResultadoConfirmarEConcluir,
} from "../casos-de-uso/gerir-pedidos-empresa.js";
import type { CanalEventosEntregas } from "../../entregas/lib/eventos-entregas.js";
import type { CanalEventosPedidos } from "../lib/eventos-pedidos.js";
import type { PixDireto } from "../lib/pix-direto.js";
import { serializarPedido, serializarPedidoDaEmpresa } from "../lib/serializar-pedido.js";

const parametrosEmpresaSchema = z.object({ empresaId: z.uuid() });
const parametrosPedidoSchema = z.object({ empresaId: z.uuid(), pedidoId: z.uuid() });
function responder(resposta: FastifyReply, status: number, erro: ErroApi) {
  return resposta.code(status).send(erro);
}

const NAO_ENCONTRADA: ErroApi = { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." };
const PEDIDO_NAO_ENCONTRADO: ErroApi = { codigo: "PEDIDO_NAO_ENCONTRADO", mensagem: "Pedido não encontrado." };

/**
 * OPERAÇÃO dos pedidos pela empresa (conta com vínculo). Não existe rota genérica que aceite
 * `{ status: qualquerCoisa }`: a empresa declara a intenção (avançar/cancelar) e o status que via.
 * O cliente do pedido não tem acesso a nada daqui — ele só consulta o próprio pedido em /pedidos/:id.
 */
export function registrarRotasPedidosEmpresa(
  servidor: FastifyInstance,
  dependencias: {
    banco: Banco;
    autenticacao: Autenticacao;
    eventosPedidos: CanalEventosPedidos;
    eventosEntregas: CanalEventosEntregas;
    // Recebimento da Compra Rápida: encerra a cobrança externa antes de a empresa cancelar um pedido não pago.
    pixDireto?: PixDireto;
  },
) {
  const preHandler = exigirIdentidadeAutenticada(dependencias);
  const { banco } = dependencias;

  servidor.get("/empresas/:empresaId/pedidos", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    const consulta = consultaPedidosEmpresaSchema.safeParse(requisicao.query);
    if (!parametros.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Empresa inválida." });
    if (!consulta.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: consulta.error.issues[0]?.path[0] === "dataFinal" ? (consulta.error.issues[0]?.message ?? "Consulta inválida.") : "Consulta inválida." });

    const resultado = await listarPedidosDaEmpresaAutorizado(banco, usuarioId, parametros.data.empresaId, consulta.data);
    if (resultado.tipo !== "lista") return responder(resposta, 404, NAO_ENCONTRADA);

    const lista: ListaPedidosEmpresa = {
      pedidos: resultado.pedidos.map(serializarPedidoDaEmpresa),
      // Página cheia ⇒ pode haver mais; o cursor é o pedido mais antigo desta página.
      proximoCursor: resultado.pedidos.length === consulta.data.limite ? (resultado.pedidos.at(-1)?.id ?? null) : null,
      total: resultado.total,
      contagens: resultado.contagens,
    };
    return lista;
  });

  servidor.get("/empresas/:empresaId/pedidos/:pedidoId", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosPedidoSchema.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Pedido inválido." });

    const resultado = await obterPedidoDaEmpresaAutorizado(banco, usuarioId, parametros.data.empresaId, parametros.data.pedidoId);
    if (resultado.tipo === "empresa-nao-encontrada") return responder(resposta, 404, NAO_ENCONTRADA);
    if (resultado.tipo === "pedido-nao-encontrado") return responder(resposta, 404, PEDIDO_NAO_ENCONTRADO);
    return serializarPedido(resultado.pedido, serializarEmpresaPublica(resultado.empresa), { paraEmpresa: true });
  });

  async function alterar(requisicao: FastifyRequest, resposta: FastifyReply, intencaoDe: (corpo: unknown) => IntencaoStatus | null) {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosPedidoSchema.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Pedido inválido." });

    const intencao = intencaoDe(requisicao.body);
    if (!intencao) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Informe o status atual do pedido e, no cancelamento, o motivo." });

    const resultado = await alterarStatusPedidoAutorizado(dependencias, usuarioId, parametros.data.empresaId, parametros.data.pedidoId, intencao);
    return responderAlteracao(resposta, resultado);
  }

  function responderAlteracao(resposta: FastifyReply, resultado: ResultadoConfirmarEConcluir) {
    switch (resultado.tipo) {
      case "nao-confirmavel":
        return responder(resposta, 409, { codigo: "TRANSICAO_PEDIDO_INVALIDA", mensagem: "Só pedidos da Compra Rápida com retirada aguardando pagamento podem ser confirmados assim." });
      case "empresa-nao-encontrada":
        return responder(resposta, 404, NAO_ENCONTRADA);
      case "pedido-nao-encontrado":
        return responder(resposta, 404, PEDIDO_NAO_ENCONTRADO);
      case "entregador-nao-atribuido":
        return responder(resposta, 409, { codigo: "ENTREGADOR_NAO_ATRIBUIDO", mensagem: "Escolha um entregador antes de iniciar a entrega." });
      case "pagamento-nao-confirmado":
        return responder(resposta, 409, { codigo: "PAGAMENTO_NAO_CONFIRMADO", mensagem: "Confirme o pagamento antes de entregar o pedido." });
      case "transicao-invalida":
        return responder(resposta, 409, {
          codigo: "TRANSICAO_PEDIDO_INVALIDA",
          mensagem: "Este pedido não está mais nesse estado. Recarregue para ver a situação atual.",
        });
      case "pagamento-confirmado":
        return responder(resposta, 409, {
          codigo: "PAGAMENTO_JA_CONFIRMADO",
          mensagem: `O Pix do pedido #${String(resultado.pedido.pedido.numero).padStart(4, "0")} já tinha sido pago: o pagamento foi confirmado e o pedido NÃO foi cancelado.`,
        });
      case "cobranca-indefinida":
        return responder(resposta, 503, {
          codigo: "CANCELAMENTO_INDISPONIVEL",
          mensagem: "Não foi possível confirmar a situação do Pix no provedor agora. O pedido não foi cancelado: tente de novo em instantes.",
        });
      case "alterado":
        return serializarPedido(resultado.pedido, serializarEmpresaPublica(resultado.empresa), { paraEmpresa: true });
    }
  }

  servidor.post("/empresas/:empresaId/pedidos/:pedidoId/avancar", { preHandler }, async (requisicao, resposta) =>
    alterar(requisicao, resposta, (corpo) => {
      const entrada = avancarStatusPedidoEntradaSchema.safeParse(corpo);
      return entrada.success ? { tipo: "avancar", statusAtual: entrada.data.statusAtual } : null;
    }),
  );

  // Compra Rápida no balcão: confirma o Pix (conferido pelo operador no banco) e conclui numa chamada só.
  servidor.post("/empresas/:empresaId/pedidos/:pedidoId/confirmar-pagamento-e-concluir", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosPedidoSchema.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Pedido inválido." });
    const resultado = await confirmarPagamentoEConcluirAutorizado(dependencias, usuarioId, parametros.data.empresaId, parametros.data.pedidoId);
    return responderAlteracao(resposta, resultado);
  });

  servidor.post("/empresas/:empresaId/pedidos/:pedidoId/cancelar", { preHandler }, async (requisicao, resposta) =>
    alterar(requisicao, resposta, (corpo) => {
      const entrada = cancelarPedidoEntradaSchema.safeParse(corpo);
      return entrada.success ? { tipo: "cancelar", statusAtual: entrada.data.statusAtual, motivo: entrada.data.motivo } : null;
    }),
  );
}
