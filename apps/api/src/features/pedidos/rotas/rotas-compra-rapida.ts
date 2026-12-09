import type { Banco } from "@jaa/banco";
import { aparenciaCompraRapidaSchema, criarCompraRapidaEntradaSchema, type AparenciaCompraRapida, type CompraRapidaPublica, type ErroApi, type ListaPedidosCompraRapida } from "@jaa/contratos";
import type { FastifyInstance, FastifyReply } from "fastify";
import * as z from "zod";
import { consumirLimiteDeUso } from "../../../lib/limite-de-uso.js";
import type { ArmazenamentoDeArquivos } from "../../../lib/armazenamento/armazenamento-arquivos.js";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAtuante, exigirIdentidadeAutenticada, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { serializarEmpresaPublica } from "../../catalogo/lib/serializar-catalogo.js";
import { buscarEmpresaPublicaPorIdentidade } from "../../catalogo/repositorios/repositorio-empresas-publicas.js";
import { autorizarEmpresa } from "../../empresas/lib/autorizacao-empresas.js";
import {
  cancelarCompraRapidaDoCliente,
  confirmarPagamentoAutorizado,
  consultarCompraRapidaPublica,
  cobrancaSeAguardando,
  criarCompraRapida,
  listarComprasRapidasDoClienteNaEmpresa,
  obterCompraRapidaDoCliente,
} from "../casos-de-uso/compra-rapida.js";
import { categoriasOferecidas } from "../lib/categorias-compra-rapida.js";
import type { CanalEventosPedidos } from "../lib/eventos-pedidos.js";
import type { PixDireto } from "../lib/pix-direto.js";
import { serializarCompraRapida, serializarPedido } from "../lib/serializar-pedido.js";
import { definirLayoutCompraRapida, lerLayoutCompraRapida } from "../repositorios/repositorio-aparencia-compra-rapida.js";

const parametrosEmpresaPublicaSchema = z.object({ identidadeId: z.uuid() });
const parametrosPedidoSchema = z.object({ pedidoId: z.uuid() });
const parametrosPedidoEmpresaSchema = z.object({ empresaId: z.uuid(), pedidoId: z.uuid() });
const parametrosEmpresaSchema = z.object({ empresaId: z.uuid() });
const consultaListaSchema = z.object({ empresaIdentidadeId: z.uuid() });

/*
 * Criações por identidade numa hora. Folgado para quem compra de verdade (algumas vezes por dia), curto
 * para quem tenta encher o painel da empresa; o limite de pedidos AGUARDANDO pagamento vem antes disso.
 */
const LIMITE_CRIACOES_POR_IDENTIDADE = { janelaSegundos: 3600, maximo: 20 };
/*
 * Qualquer visitante compra: além do limite por identidade, um teto por IP e empresa contra criação em
 * massa (visitantes novos a cada pedido). Folgado para o Wi-Fi da loja cheio (mesmo teto da criação de
 * visitantes da Compra Rápida).
 */
const LIMITE_POR_IP_E_EMPRESA = { janelaSegundos: 3600, maximo: 120 };
const LIMITE_CANCELAMENTOS_POR_IDENTIDADE = { janelaSegundos: 3600, maximo: 30 };

const INDISPONIVEL: ErroApi = { codigo: "COMPRA_RAPIDA_INDISPONIVEL", mensagem: "A compra rápida deste estabelecimento não está disponível agora." };
const PEDIDO_NAO_ENCONTRADO: ErroApi = { codigo: "PEDIDO_NAO_ENCONTRADO", mensagem: "Pedido não encontrado." };

function responder(resposta: FastifyReply, status: number, erro: ErroApi) {
  return resposta.code(status).send(erro);
}

/**
 * COMPRA RÁPIDA — RETIRADA NO LOCAL.
 *
 * - `GET /publico/empresas/:identidadeId/compra-rapida`: sem sessão; o que o link público precisa para
 *   abrir direto na compra. 404 quando a empresa não oferece a modalidade agora (inclusive sem Pix direto).
 * - `POST /pedidos/compra-rapida` e as leituras do cliente: a ÚNICA exceção que deixa o VISITANTE criar
 *   pedido. O pedido da conversa (`POST /pedidos`) continua exigindo conta.
 * - `POST /pedidos/compra-rapida/:pedidoId/cancelar`: o cliente cancela o próprio pedido aguardando pagamento.
 * - `POST /empresas/:empresaId/pedidos/:pedidoId/confirmar-pagamento`: a empresa confirma o Pix recebido.
 * - `GET|PUT /empresas/:empresaId/compra-rapida/aparencia`: o gestor lê e escolhe o layout dos produtos
 *   (`ver-empresa` / `editar-empresa`, com a capacidade `compra_rapida`; sem ela, 404).
 */
export function registrarRotasCompraRapida(
  servidor: FastifyInstance,
  dependencias: { banco: Banco; autenticacao: Autenticacao; eventosPedidos: CanalEventosPedidos; pixDireto: PixDireto; armazenamento: ArmazenamentoDeArquivos },
) {
  const { banco, pixDireto, armazenamento } = dependencias;
  const serializar = serializarCompraRapida;
  const urlPublica = (chave: string) => armazenamento.urlPublica(chave);
  // Visitante aceito SÓ nestas rotas; o resto do Jaa continua respondendo CONTA_NECESSARIA a ele.
  const preHandlerCliente = exigirIdentidadeAtuante(dependencias, { permitirVisitante: true });

  servidor.get("/publico/empresas/:identidadeId/compra-rapida", async (requisicao, resposta) => {
    const parametros = parametrosEmpresaPublicaSchema.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Dados inválidos." });

    const resultado = await consultarCompraRapidaPublica({ banco, pixDireto }, parametros.data.identidadeId);
    if (resultado.tipo !== "compra-rapida") return responder(resposta, 404, INDISPONIVEL);
    const publica: CompraRapidaPublica = {
      empresa: {
        identidadeId: resultado.empresa.identidadeId,
        nome: resultado.empresa.nome,
        nomeUsuario: resultado.empresa.nomeUsuario,
        fotoUrl: resultado.fotoChave ? urlPublica(resultado.fotoChave) : null,
      },
      funcionamento: resultado.funcionamento,
      layout: resultado.layout,
      categorias: categoriasOferecidas(resultado.produtos),
      produtos: resultado.produtos.map((produto) => ({
        id: produto.id,
        nome: produto.nome,
        descricao: produto.descricao,
        precoCentavos: produto.precoCentavos,
        imagemUrl: produto.imagemChave ? urlPublica(produto.imagemChave) : null,
        categoriaId: produto.categoria?.id ?? null,
      })),
    };
    return publica;
  });

  servidor.post("/pedidos/compra-rapida", { preHandler: preHandlerCliente }, async (requisicao, resposta) => {
    const { identidadeId, tipoIdentidade, usuarioId } = obterIdentidadeExigida(requisicao);
    // Quem compra é a PESSOA (ou o visitante); agindo como empresa não se compra de ninguém.
    if (tipoIdentidade !== "pessoal") return responder(resposta, 403, { codigo: "IDENTIDADE_NAO_AUTORIZADA", mensagem: "A compra é feita pela sua identidade pessoal." });

    const entrada = criarCompraRapidaEntradaSchema.safeParse(requisicao.body);
    if (!entrada.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: entrada.error.issues[0]?.message ?? "Dados inválidos." });

    const limite = await consumirLimiteDeUso(banco, `compra-rapida-identidade:${identidadeId}`, LIMITE_CRIACOES_POR_IDENTIDADE);
    if (!limite.permitido) {
      return resposta
        .header("retry-after", String(limite.tenteNovamenteEmSegundos))
        .code(429)
        .send({ codigo: "LIMITE_DE_TENTATIVAS_ATINGIDO", mensagem: "Muitos pedidos em pouco tempo. Aguarde um pouco." } satisfies ErroApi);
    }

    const empresaDaCompra = await buscarEmpresaPublicaPorIdentidade(banco, entrada.data.empresaIdentidadeId);
    // Pix do Mercado Pago sem e-mail verdadeiro do comprador: pede ANTES de criar o pedido (nada fica sem como pagar).
    if (
      empresaDaCompra &&
      pixDireto.exigeEmailPagador &&
      (await pixDireto.exigeEmailPagador({ empresaId: empresaDaCompra.empresaId, usuarioId, emailPagador: entrada.data.emailPagador }))
    ) {
      return responder(resposta, 422, { codigo: "EMAIL_PAGADOR_NECESSARIO", mensagem: "Informe seu e-mail para gerar o Pix." });
    }
    if (empresaDaCompra) {
      const limiteIp = await consumirLimiteDeUso(banco, `compra-rapida-ip:${empresaDaCompra.empresaId}:${requisicao.ip}`, LIMITE_POR_IP_E_EMPRESA);
      if (!limiteIp.permitido) {
        return resposta
          .header("retry-after", String(limiteIp.tenteNovamenteEmSegundos))
          .code(429)
          .send({ codigo: "LIMITE_DE_TENTATIVAS_ATINGIDO", mensagem: "Muitos pedidos em pouco tempo. Aguarde um pouco." } satisfies ErroApi);
      }
    }

    const resultado = await criarCompraRapida(dependencias, identidadeId, usuarioId, entrada.data);
    switch (resultado.tipo) {
      case "indisponivel":
        return responder(resposta, 409, INDISPONIVEL);
      case "empresa-fechada":
        return responder(resposta, 409, { codigo: "EMPRESA_FECHADA", mensagem: resultado.mensagem });
      case "limite-aguardando":
        return responder(resposta, 409, {
          codigo: "LIMITE_DE_PEDIDOS_ATINGIDO",
          mensagem: "Você já tem pedidos aguardando pagamento. Pague ou fale com o balcão antes de fazer outro.",
        });
      case "itens-invalidos":
        return responder(resposta, 409, { codigo: "ITENS_INVALIDOS", mensagem: "Algum produto mudou ou não está mais disponível. Atualize a página e escolha de novo." });
      case "id-cliente-reutilizado":
        return responder(resposta, 409, { codigo: "ID_CLIENTE_REUTILIZADO", mensagem: "Este identificador de pedido já foi usado para outro pedido." });
      case "criado":
      case "ja-existente": {
        const { pedido } = resultado.registro;
        // O Pix só existe enquanto o pedido aguarda pagamento (a repetição de um já pago não cobra de novo).
        const cobrancaPix = await cobrancaSeAguardando(pixDireto, resultado.registro, { emailPagador: entrada.data.emailPagador });
        const corpo = serializar({ registro: resultado.registro, empresa: resultado.empresa, cobrancaPix });
        return resposta.code(resultado.tipo === "criado" ? 201 : 200).send(corpo);
      }
    }
  });

  servidor.get("/pedidos/compra-rapida", { preHandler: preHandlerCliente }, async (requisicao, resposta) => {
    const { identidadeId } = obterIdentidadeExigida(requisicao);
    const consulta = consultaListaSchema.safeParse(requisicao.query);
    if (!consulta.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Estabelecimento inválido." });

    const pedidos = await listarComprasRapidasDoClienteNaEmpresa({ banco, pixDireto }, identidadeId, consulta.data.empresaIdentidadeId);
    if (!pedidos) return responder(resposta, 404, { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." });
    const lista: ListaPedidosCompraRapida = { pedidos: pedidos.map(serializar) };
    return lista;
  });

  // Só o CLIENTE dono vê o pedido aqui (outra pessoa, outro visitante ou outra origem = 404).
  servidor.get("/pedidos/compra-rapida/:pedidoId", { preHandler: preHandlerCliente }, async (requisicao, resposta) => {
    const { identidadeId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosPedidoSchema.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Pedido inválido." });

    const pedido = await obterCompraRapidaDoCliente({ banco, pixDireto }, identidadeId, parametros.data.pedidoId);
    if (!pedido) return responder(resposta, 404, PEDIDO_NAO_ENCONTRADO);
    return serializar(pedido);
  });

  /*
   * O CLIENTE cancela o próprio pedido (conta ou visitante; outro cliente = 404). Só aguardando pagamento: a
   * cobrança em aberto é encerrada no provedor antes. Pago = 409 (só o balcão cancela; sem estorno automático).
   */
  servidor.post("/pedidos/compra-rapida/:pedidoId/cancelar", { preHandler: preHandlerCliente }, async (requisicao, resposta) => {
    const { identidadeId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosPedidoSchema.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Pedido inválido." });

    // Cada tentativa pode consultar o provedor: teto folgado por identidade contra repetição em massa.
    const limite = await consumirLimiteDeUso(banco, `compra-rapida-cancelar:${identidadeId}`, LIMITE_CANCELAMENTOS_POR_IDENTIDADE);
    if (!limite.permitido) {
      return resposta
        .header("retry-after", String(limite.tenteNovamenteEmSegundos))
        .code(429)
        .send({ codigo: "LIMITE_DE_TENTATIVAS_ATINGIDO", mensagem: "Muitas tentativas em pouco tempo. Aguarde um pouco." } satisfies ErroApi);
    }

    const resultado = await cancelarCompraRapidaDoCliente(dependencias, identidadeId, parametros.data.pedidoId);
    switch (resultado.tipo) {
      case "nao-encontrado":
        return responder(resposta, 404, PEDIDO_NAO_ENCONTRADO);
      case "cancelado":
        return serializar(resultado.pedido);
      case "pago":
        return responder(resposta, 409, { codigo: "PAGAMENTO_JA_CONFIRMADO", mensagem: "O pagamento deste pedido já foi confirmado. Para cancelar, fale com o balcão." });
      case "nao-cancelavel":
        return responder(resposta, 409, { codigo: "TRANSICAO_PEDIDO_INVALIDA", mensagem: "Este pedido não pode mais ser cancelado por aqui. Fale com o balcão." });
      case "aguarde":
        return responder(resposta, 503, { codigo: "CANCELAMENTO_INDISPONIVEL", mensagem: "Não conseguimos confirmar a situação do pagamento agora. Nada foi cancelado. Tente de novo em instantes." });
    }
  });

  const EMPRESA_NAO_ENCONTRADA: ErroApi = { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." };

  servidor.get("/empresas/:empresaId/compra-rapida/aparencia", { preHandler: exigirIdentidadeAutenticada(dependencias) }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Empresa inválida." });
    if (!(await autorizarEmpresa(banco, usuarioId, parametros.data.empresaId, "ver-empresa", "compra_rapida"))) return responder(resposta, 404, EMPRESA_NAO_ENCONTRADA);
    const layout = await lerLayoutCompraRapida(banco, parametros.data.empresaId);
    if (!layout) return responder(resposta, 404, EMPRESA_NAO_ENCONTRADA);
    return { layout } satisfies AparenciaCompraRapida;
  });

  servidor.put("/empresas/:empresaId/compra-rapida/aparencia", { preHandler: exigirIdentidadeAutenticada(dependencias) }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Empresa inválida." });
    if (!(await autorizarEmpresa(banco, usuarioId, parametros.data.empresaId, "editar-empresa", "compra_rapida"))) return responder(resposta, 404, EMPRESA_NAO_ENCONTRADA);
    const entrada = aparenciaCompraRapidaSchema.safeParse(requisicao.body);
    if (!entrada.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Escolha lista ou grade." });
    const layout = await definirLayoutCompraRapida(banco, parametros.data.empresaId, entrada.data.layout);
    if (!layout) return responder(resposta, 404, EMPRESA_NAO_ENCONTRADA);
    return { layout } satisfies AparenciaCompraRapida;
  });

  servidor.post("/empresas/:empresaId/pedidos/:pedidoId/confirmar-pagamento", { preHandler: exigirIdentidadeAutenticada(dependencias) }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosPedidoEmpresaSchema.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Pedido inválido." });

    const resultado = await confirmarPagamentoAutorizado(dependencias, usuarioId, parametros.data.empresaId, parametros.data.pedidoId);
    switch (resultado.tipo) {
      case "empresa-nao-encontrada":
        return responder(resposta, 404, { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." });
      case "pedido-nao-encontrado":
        return responder(resposta, 404, PEDIDO_NAO_ENCONTRADO);
      case "nao-confirmavel":
        return responder(resposta, 409, { codigo: "TRANSICAO_PEDIDO_INVALIDA", mensagem: "Este pedido não aceita confirmação de pagamento. Recarregue para ver a situação atual." });
      case "confirmado":
        return serializarPedido(resultado.pedido, serializarEmpresaPublica(resultado.empresa), { paraEmpresa: true });
    }
  });
}
