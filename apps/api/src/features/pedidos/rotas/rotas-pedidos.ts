import type { CanalEventosPedidos } from "../lib/eventos-pedidos.js";
import type { Banco } from "@jaa/banco";
import {
  criarPedidoEntradaSchema,
  type AcompanhamentoPedido,
  type ErroApi,
  type FilaDoPedido,
} from "@jaa/contratos";
import type { FastifyInstance, FastifyReply } from "fastify";
import * as z from "zod";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import {
  exigirIdentidadeAtuante,
  obterIdentidadeExigida,
} from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import {
  criarCanalEventosEntregas,
  type CanalEventosEntregas,
} from "../../entregas/lib/eventos-entregas.js";
import { montarAcompanhamento } from "../../entregas/casos-de-uso/rastrear-entrega.js";
import { criarPedido } from "../casos-de-uso/criar-pedido.js";
import { obterPedidoAutorizado } from "../casos-de-uso/obter-pedido.js";
import { calcularFilaDoPedido } from "../../entregas/casos-de-uso/gerir-saidas.js";
import { serializarEmpresaPublica } from "../../catalogo/lib/serializar-catalogo.js";
import { serializarPedido } from "../lib/serializar-pedido.js";

const parametrosPedidoSchema = z.object({ pedidoId: z.uuid() });

function responder(resposta: FastifyReply, status: number, erro: ErroApi) {
  return resposta.code(status).send(erro);
}

/**
 * PEDIDO JAA. O cliente envia produto + quantidade + forma de pagamento NA ENTREGA; preços e total são
 * recalculados no servidor. Criar pedido é ação da identidade PESSOAL (cliente); a empresa do pedido
 * também pode consultá-lo quando operada por quem tem vínculo.
 */
// A leitura do acompanhamento não publica nada: o canal só existe porque o caso de uso o recebe.
const canalSemOuvintes = criarCanalEventosEntregas();

export function registrarRotasPedidos(
  servidor: FastifyInstance,
  dependencias: {
    banco: Banco;
    autenticacao: Autenticacao;
    eventosMensagens: CanalEventosMensagens;
    eventosPedidos: CanalEventosPedidos;
    eventosEntregas?: CanalEventosEntregas;
    // URL pública da foto (do armazenamento de arquivos): usada no acompanhamento do cliente.
    urlPublica?: ((chave: string) => string | null) | undefined;
  },
) {
  const preHandler = exigirIdentidadeAtuante(dependencias);

  servidor.post("/pedidos", { preHandler }, async (requisicao, resposta) => {
    const { identidadeId, tipoIdentidade, usuarioId } =
      obterIdentidadeExigida(requisicao);
    const entrada = criarPedidoEntradaSchema.safeParse(requisicao.body);

    if (tipoIdentidade !== "pessoal") {
      return responder(resposta, 403, {
        codigo: "IDENTIDADE_NAO_AUTORIZADA",
        mensagem: "Pedidos são feitos pela sua identidade pessoal.",
      });
    }
    if (!entrada.success) {
      return responder(resposta, 400, {
        codigo: "DADOS_INVALIDOS",
        mensagem: entrada.error.issues[0]?.message ?? "Dados inválidos.",
      });
    }

    const resultado = await criarPedido(
      dependencias,
      identidadeId,
      usuarioId,
      entrada.data,
    );
    switch (resultado.tipo) {
      case "empresa-nao-encontrada":
        return responder(resposta, 404, {
          codigo: "EMPRESA_NAO_ENCONTRADA",
          mensagem: "Empresa não encontrada.",
        });
      case "conversa-nao-encontrada":
        return responder(resposta, 404, {
          codigo: "CONVERSA_NAO_ENCONTRADA",
          mensagem: "Conversa não encontrada.",
        });
      // Fora do horário: nada foi criado. A mensagem diz quando a empresa volta a receber pedidos.
      case "empresa-fechada":
        return responder(resposta, 409, {
          codigo: "EMPRESA_FECHADA",
          mensagem: resultado.mensagem,
        });
      case "pedidos-desabilitados":
        return responder(resposta, 409, {
          codigo: "RECURSO_NAO_HABILITADO",
          mensagem: "Esta empresa não recebe pedidos pelo Jaaa.",
        });
      // Nada foi criado: a pessoa escolhe a outra forma de receber (ou a empresa voltou a oferecer esta).
      case "modalidade-indisponivel":
        return responder(resposta, 409, {
          codigo: "MODALIDADE_INDISPONIVEL",
          mensagem: resultado.modalidade === "retirada" ? "Esta empresa não oferece retirada no local." : "Esta empresa não faz entregas. Escolha retirar no local.",
        });
      case "endereco-nao-encontrado":
        return responder(resposta, 404, {
          codigo: "ENDERECO_NAO_ENCONTRADO",
          mensagem: "Endereço de entrega não encontrado.",
        });
      case "localizacao-nao-confirmada":
        return responder(resposta, 409, {
          codigo: "LOCALIZACAO_NAO_CONFIRMADA",
          mensagem:
            "Confirme no mapa onde devemos entregar antes de fazer o pedido.",
        });
      case "endereco-fora-area-entrega":
        return responder(resposta, 409, {
          codigo: "ENDERECO_FORA_AREA_ENTREGA",
          mensagem: "Esta empresa ainda não realiza entregas neste endereço.",
        });
      case "itens-invalidos":
        return responder(resposta, 409, {
          codigo: "ITENS_INVALIDOS",
          mensagem:
            "Algum produto do carrinho não está mais disponível nesta empresa.",
        });
      // A recusa nomeia o grupo que ficou incompleto: "faltam escolhas" sem dizer onde não ajuda ninguém.
      case "escolhas-invalidas":
        return responder(resposta, 409, {
          codigo: "ESCOLHAS_INVALIDAS",
          mensagem: resultado.mensagem,
        });
      case "pagamento-invalido":
        return responder(resposta, 400, {
          codigo: "PAGAMENTO_INVALIDO",
          mensagem: "Pagamento na entrega inválido: confira a forma e o troco.",
        });
      case "id-cliente-reutilizado":
        return responder(resposta, 409, {
          codigo: "ID_CLIENTE_REUTILIZADO",
          mensagem:
            "Este identificador de pedido já foi usado para outro pedido.",
        });
      case "criado":
        return resposta
          .code(201)
          .send(
            serializarPedido(
              resultado.pedido,
              serializarEmpresaPublica(resultado.empresa),
            ),
          );
      case "ja-existente":
        return resposta
          .code(200)
          .send(
            serializarPedido(
              resultado.pedido,
              serializarEmpresaPublica(resultado.empresa),
            ),
          );
    }
  });

  /**
   * FILA do próprio pedido: informação DERIVADA da sequência da saída — situação e quantas entregas
   * ativas estão antes da dele. Nunca a rota, os endereços ou os pedidos dos outros clientes.
   * A autorização é a mesma do pedido (cliente dono ou empresa dona).
   */
  servidor.get(
    "/pedidos/:pedidoId/fila",
    { preHandler },
    async (requisicao, resposta) => {
      const { identidadeId } = obterIdentidadeExigida(requisicao);
      const parametros = parametrosPedidoSchema.safeParse(requisicao.params);
      if (!parametros.success)
        return responder(resposta, 400, {
          codigo: "DADOS_INVALIDOS",
          mensagem: "Pedido inválido.",
        });

      const resultado = await obterPedidoAutorizado(
        dependencias.banco,
        identidadeId,
        parametros.data.pedidoId,
      );
      if (resultado.tipo !== "pedido")
        return responder(resposta, 404, {
          codigo: "PEDIDO_NAO_ENCONTRADO",
          mensagem: "Pedido não encontrado.",
        });
      const fila: FilaDoPedido = await calcularFilaDoPedido(
        dependencias.banco,
        parametros.data.pedidoId,
      );
      return fila;
    },
  );

  /**
   * ACOMPANHAMENTO do próprio pedido: a fila de sempre e, SÓ quando a entrega dele é a parada atual,
   * a posição do entregador (um ponto recente, nada mais). É o que sustenta o "Indo até você" no mapa
   * — e a reconexão, porque o estado vem daqui sem depender do último evento realtime.
   */
  servidor.get(
    "/pedidos/:pedidoId/acompanhamento",
    { preHandler },
    async (requisicao, resposta) => {
      const { identidadeId } = obterIdentidadeExigida(requisicao);
      const parametros = parametrosPedidoSchema.safeParse(requisicao.params);
      if (!parametros.success)
        return responder(resposta, 400, {
          codigo: "DADOS_INVALIDOS",
          mensagem: "Pedido inválido.",
        });

      const resultado = await obterPedidoAutorizado(
        dependencias.banco,
        identidadeId,
        parametros.data.pedidoId,
      );
      if (resultado.tipo !== "pedido")
        return responder(resposta, 404, {
          codigo: "PEDIDO_NAO_ENCONTRADO",
          mensagem: "Pedido não encontrado.",
        });

      const acompanhamento: AcompanhamentoPedido = await montarAcompanhamento(
        {
          banco: dependencias.banco,
          eventosEntregas: dependencias.eventosEntregas ?? canalSemOuvintes,
          urlPublica: dependencias.urlPublica,
        },
        parametros.data.pedidoId,
      );
      return acompanhamento;
    },
  );

  servidor.get(
    "/pedidos/:pedidoId",
    { preHandler },
    async (requisicao, resposta) => {
      const { identidadeId } = obterIdentidadeExigida(requisicao);
      const parametros = parametrosPedidoSchema.safeParse(requisicao.params);
      if (!parametros.success)
        return responder(resposta, 400, {
          codigo: "DADOS_INVALIDOS",
          mensagem: "Pedido inválido.",
        });

      const resultado = await obterPedidoAutorizado(
        dependencias.banco,
        identidadeId,
        parametros.data.pedidoId,
      );
      if (resultado.tipo !== "pedido")
        return responder(resposta, 404, {
          codigo: "PEDIDO_NAO_ENCONTRADO",
          mensagem: "Pedido não encontrado.",
        });
      return serializarPedido(
        resultado.pedido,
        serializarEmpresaPublica(resultado.empresa),
      );
    },
  );
}
