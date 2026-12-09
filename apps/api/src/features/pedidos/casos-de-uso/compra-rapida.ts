import type { Banco } from "@jaa/banco";
import {
  LAYOUT_COMPRA_RAPIDA_PADRAO,
  type LayoutCompraRapida,
  diaOperacionalDaEmpresa,
  JANELA_COMPRAS_RAPIDAS_AGUARDANDO_MINUTOS,
  LIMITE_PEDIDOS_COMPRA_RAPIDA_LISTA,
  MAXIMO_COMPRAS_RAPIDAS_AGUARDANDO,
  MOTIVO_CANCELAMENTO_PELO_CLIENTE,
  calcularFuncionamento,
  podeVer,
  type CobrancaPix,
  type FuncionamentoPublico,
} from "@jaa/contratos";
import { buscarEmpresaPublicaPorId, buscarEmpresaPublicaPorIdentidade, type EmpresaPublicaRegistro } from "../../catalogo/repositorios/repositorio-empresas-publicas.js";
import { consultarFuncionamentoPublico } from "../../empresas/casos-de-uso/funcionamento.js";
import { autorizarEmpresa } from "../../empresas/lib/autorizacao-empresas.js";
import { buscarFuncionamentoDaEmpresa } from "../../empresas/repositorios/repositorio-funcionamento.js";
import { capacidadesDaEmpresa } from "../../empresas/repositorios/repositorio-tipos-empresa.js";
import { buscarPerfil } from "../../perfil/repositorios/repositorio-perfil.js";
import { listarProdutosCompraRapida, listarProdutosCompraRapidaPorIds, type ProdutoCompraRapidaRegistro, type ProdutoRegistro } from "../../produtos/repositorios/repositorio-produtos.js";
import { calcularItens } from "../lib/calcular-pedido.js";
import { lerLayoutCompraRapida } from "../repositorios/repositorio-aparencia-compra-rapida.js";
import type { CanalEventosPedidos } from "../lib/eventos-pedidos.js";
import type { PixDireto } from "../lib/pix-direto.js";
import { montarResumoPedido } from "../lib/resumo-pedido.js";
import {
  buscarCompraRapidaDoCliente,
  cancelarCompraRapidaPeloCliente,
  confirmarPagamentoCompraRapida,
  contarComprasRapidasAguardando,
  listarComprasRapidasDoCliente,
  type CompraRapidaRegistro,
} from "../repositorios/repositorio-compra-rapida.js";
import { buscarPedidoDaEmpresa, buscarPedidoPorTentativa, ErroPedidoDuplicado, inserirPedidoComItens, type PedidoComItensRegistro } from "../repositorios/repositorio-pedidos.js";

/*
 * COMPRA RÁPIDA — RETIRADA NO LOCAL. O MESMO domínio Pedido (origem `compra_rapida`, modalidade
 * `retirada`, forma `pix`), sem conversa, sem carrinho no servidor, sem endereço nem frete.
 *
 * Disponível ao público = a empresa tem a capacidade `compra_rapida` (que traz pedidos → catálogo; NÃO
 * depende da retirada tradicional) E o Pix direto está pronto para ela (`PixDireto.empresaRecebe`). Enquanto o módulo de Pix
 * direto não existir, isso é sempre falso fora da prévia local — a funcionalidade fica fechada.
 */

export async function compraRapidaDisponivel(banco: Banco, pixDireto: PixDireto, empresaId: string): Promise<boolean> {
  const capacidades = await capacidadesDaEmpresa(banco, empresaId);
  if (!capacidades.includes("compra_rapida") || !capacidades.includes("pedidos")) return false;
  return pixDireto.empresaRecebe(empresaId);
}

/* ---------- Página pública ---------- */

export type ResultadoCompraRapidaPublica =
  | {
      tipo: "compra-rapida";
      empresa: EmpresaPublicaRegistro;
      fotoChave: string | null;
      funcionamento: FuncionamentoPublico;
      produtos: ProdutoCompraRapidaRegistro[];
      layout: LayoutCompraRapida;
    }
  // Empresa inexistente, sem a modalidade, sem Pix direto ou sem produto oferecido: indistinguíveis.
  | { tipo: "indisponivel" };

export async function consultarCompraRapidaPublica(
  { banco, pixDireto }: { banco: Banco; pixDireto: PixDireto },
  empresaIdentidadeId: string,
  agora: Date = new Date(),
): Promise<ResultadoCompraRapidaPublica> {
  const empresa = await buscarEmpresaPublicaPorIdentidade(banco, empresaIdentidadeId);
  if (!empresa || !(await compraRapidaDisponivel(banco, pixDireto, empresa.empresaId))) return { tipo: "indisponivel" };

  const [produtos, funcionamento, perfil, layout] = await Promise.all([
    // Disponibilidade semanal: o dia operacional da EMPRESA, no fuso dela.
    listarProdutosCompraRapida(banco, empresa.empresaId, diaOperacionalDaEmpresa(agora, empresa.fusoHorario)),
    consultarFuncionamentoPublico(banco, empresa.empresaId, agora),
    buscarPerfil(banco, empresa.identidadeId),
    lerLayoutCompraRapida(banco, empresa.empresaId),
  ]);
  // Sem produto oferecido não há o que comprar: o link segue o caminho de sempre (conversa/cardápio).
  if (produtos.length === 0 || !funcionamento) return { tipo: "indisponivel" };

  // Quem abre o link é um DESCONHECIDO: a foto só sai se a empresa a deixou visível para todos.
  const fotoVisivel = perfil?.fotoChave && podeVer({ visibilidade: perfil.preferencias.visibilidadeFoto, ehContato: false, excecao: null });
  return { tipo: "compra-rapida", empresa, fotoChave: fotoVisivel ? (perfil?.fotoChave ?? null) : null, funcionamento, produtos, layout: layout ?? LAYOUT_COMPRA_RAPIDA_PADRAO };
}

/* ---------- Criação ---------- */

export interface EntradaCompraRapida {
  idCliente: string;
  empresaIdentidadeId: string;
  itens: Array<{ produtoId: string; quantidade: number }>;
}

export type ResultadoCriarCompraRapida =
  | { tipo: "criado" | "ja-existente"; registro: CompraRapidaRegistro; empresa: EmpresaPublicaRegistro }
  | { tipo: "indisponivel" }
  | { tipo: "empresa-fechada"; mensagem: string }
  | { tipo: "limite-aguardando" }
  | { tipo: "itens-invalidos" }
  | { tipo: "id-cliente-reutilizado" };

/**
 * Cria o pedido da Compra Rápida. O cliente manda só produto e quantidade; preço, subtotal e total vêm
 * do banco (mesma conta do pedido da conversa, `calcularItens`). Sequência: tentativa já gravada (retry)
 * → empresa pública com a Compra Rápida disponível → aberta agora → limite de pedidos aguardando
 * pagamento → produtos vendáveis na Compra Rápida → transação (pedido + itens + histórico) → evento.
 */
export async function criarCompraRapida(
  { banco, eventosPedidos, pixDireto, agora = () => new Date() }: { banco: Banco; eventosPedidos: CanalEventosPedidos; pixDireto: PixDireto; agora?: () => Date },
  clienteIdentidadeId: string,
  operadorUsuarioId: string,
  entrada: EntradaCompraRapida,
): Promise<ResultadoCriarCompraRapida> {
  // Repetição da MESMA tentativa (rede caiu depois do commit): devolve o pedido, mesmo que a empresa
  // tenha fechado ou desligado a Compra Rápida nesse meio-tempo.
  const repetida = await tentativaRepetida(banco, clienteIdentidadeId, entrada);
  if (repetida) return repetida;

  const empresa = await buscarEmpresaPublicaPorIdentidade(banco, entrada.empresaIdentidadeId);
  if (!empresa || !(await compraRapidaDisponivel(banco, pixDireto, empresa.empresaId))) return { tipo: "indisponivel" };

  // Horário de funcionamento decidido AGORA, com o relógio do servidor e o fuso da empresa.
  const configuracao = await buscarFuncionamentoDaEmpresa(banco, empresa.empresaId);
  const funcionamento = configuracao ? calcularFuncionamento(configuracao, agora(), configuracao.fusoHorario).estado : null;
  if (funcionamento && !funcionamento.abertoAgora) return { tipo: "empresa-fechada", mensagem: funcionamento.aviso ?? "Este estabelecimento está fechado agora." };

  // Anti-abuso: pedidos demais aguardando pagamento, criados há pouco, pela mesma identidade.
  const desde = new Date(agora().getTime() - JANELA_COMPRAS_RAPIDAS_AGUARDANDO_MINUTOS * 60_000);
  if ((await contarComprasRapidasAguardando(banco, clienteIdentidadeId, desde)) >= MAXIMO_COMPRAS_RAPIDAS_AGUARDANDO) return { tipo: "limite-aguardando" };

  // Página aberta ontem (ou id enviado à mão): o prato que não é de HOJE é recusado aqui, no servidor.
  const produtos = await listarProdutosCompraRapidaPorIds(
    banco,
    empresa.empresaId,
    entrada.itens.map((item) => item.produtoId),
    diaOperacionalDaEmpresa(agora(), empresa.fusoHorario),
  );
  // Sem montagem: o produto da Compra Rápida não tem grupo de opções e sai como cadastrado.
  const calculo = calcularItens(entrada.itens, produtos);
  if (calculo.tipo !== "itens") return { tipo: "itens-invalidos" };

  try {
    const { pedidoId } = await inserirPedidoComItens(banco, {
      empresaId: empresa.empresaId,
      clienteIdentidadeId,
      origem: "compra_rapida",
      conversaId: null,
      modalidade: "retirada",
      formaPagamentoNaEntrega: "pix",
      trocoParaCentavos: null,
      subtotalCentavos: calculo.totalCentavos,
      freteOriginalCentavos: 0,
      descontoFreteCentavos: 0,
      freteFinalCentavos: 0,
      zonaEntregaId: null,
      zonaEntregaNome: null,
      totalCentavos: calculo.totalCentavos,
      idCliente: entrada.idCliente,
      itens: calculo.itens,
      destino: null,
      operadorUsuarioId,
    });
    const registro = await buscarCompraRapidaDoCliente(banco, clienteIdentidadeId, pedidoId);
    if (!registro) throw new Error("Pedido da Compra Rápida criado não encontrado.");

    // Depois do commit: só a EMPRESA é avisada (área de Pedidos, contador e som de pedido novo).
    eventosPedidos.publicar({ tipo: "pedido-criado", empresaIdentidadeId: empresa.identidadeId, pedidoId });
    return { tipo: "criado", registro, empresa };
  } catch (erro) {
    if (!(erro instanceof ErroPedidoDuplicado)) throw erro;
    // Duas tentativas iguais ao mesmo tempo: a segunda encontra a primeira.
    return (await tentativaRepetida(banco, clienteIdentidadeId, entrada)) ?? { tipo: "id-cliente-reutilizado" };
  }
}

/*
 * Retry legítimo = mesma empresa e mesmos produtos com as mesmas quantidades. A mesma chave com outro
 * conteúdo é recusada; o pedido existente é devolvido como está (o retry nunca regrava valores).
 */
async function tentativaRepetida(banco: Banco, clienteIdentidadeId: string, entrada: EntradaCompraRapida): Promise<ResultadoCriarCompraRapida | null> {
  const existente = await buscarPedidoPorTentativa(banco, clienteIdentidadeId, entrada.idCliente);
  if (!existente) return null;
  const empresa = await buscarEmpresaPublicaPorId(banco, existente.pedido.empresaId);
  const assinatura = (itens: Array<{ produtoId: string | null; quantidade: number }>) =>
    itens
      .map((item) => `${item.produtoId ?? ""}:${item.quantidade}`)
      .sort()
      .join("|");
  const mesma =
    existente.pedido.origem === "compra_rapida" &&
    empresa?.identidadeId === entrada.empresaIdentidadeId &&
    assinatura(existente.itens) === assinatura(entrada.itens);
  if (!mesma || !empresa) return { tipo: "id-cliente-reutilizado" };
  const registro = await buscarCompraRapidaDoCliente(banco, clienteIdentidadeId, existente.pedido.id);
  return registro ? { tipo: "ja-existente", registro, empresa } : { tipo: "id-cliente-reutilizado" };
}

/* ---------- Leitura pelo cliente ---------- */

export interface CompraRapidaDoCliente {
  registro: CompraRapidaRegistro;
  empresa: EmpresaPublicaRegistro;
  cobrancaPix: CobrancaPix | null;
}

/*
 * O Pix só interessa enquanto o pedido aguarda pagamento: confirmado, entregue ou cancelado não cobra.
 * Pedido SIMULADO (antiga demonstração) nunca ganha cobrança, nem depois que a empresa cadastra a chave.
 */
export async function cobrancaSeAguardando(
  pixDireto: PixDireto,
  { pedido }: CompraRapidaRegistro,
  escolha: { emailPagador?: string | undefined } = {},
): Promise<CobrancaPix | null> {
  if (pedido.status !== "recebido" || pedido.pagamentoConfirmadoEm || pedido.simulado) return null;
  return pixDireto.cobranca({ empresaId: pedido.empresaId, pedidoId: pedido.id, numero: pedido.numero, totalCentavos: pedido.totalCentavos, ...escolha });
}

export async function obterCompraRapidaDoCliente(
  { banco, pixDireto }: { banco: Banco; pixDireto: PixDireto },
  clienteIdentidadeId: string,
  pedidoId: string,
): Promise<CompraRapidaDoCliente | null> {
  const registro = await buscarCompraRapidaDoCliente(banco, clienteIdentidadeId, pedidoId);
  if (!registro) return null;
  const empresa = await buscarEmpresaPublicaPorId(banco, registro.pedido.empresaId);
  if (!empresa) return null;
  return { registro, empresa, cobrancaPix: await cobrancaSeAguardando(pixDireto, registro) };
}

export async function listarComprasRapidasDoClienteNaEmpresa(
  { banco, pixDireto }: { banco: Banco; pixDireto: PixDireto },
  clienteIdentidadeId: string,
  empresaIdentidadeId: string,
): Promise<CompraRapidaDoCliente[] | null> {
  const empresa = await buscarEmpresaPublicaPorIdentidade(banco, empresaIdentidadeId);
  if (!empresa) return null;
  const registros = await listarComprasRapidasDoCliente(banco, clienteIdentidadeId, empresa.empresaId, LIMITE_PEDIDOS_COMPRA_RAPIDA_LISTA);
  return Promise.all(registros.map(async (registro) => ({ registro, empresa, cobrancaPix: await cobrancaSeAguardando(pixDireto, registro) })));
}

/* ---------- Confirmação do pagamento pela empresa ---------- */

export type ResultadoConfirmarPagamento =
  | { tipo: "confirmado"; pedido: PedidoComItensRegistro; empresa: EmpresaPublicaRegistro }
  | { tipo: "empresa-nao-encontrada" }
  | { tipo: "pedido-nao-encontrado" }
  // Não é Compra Rápida, ou já foi entregue/cancelado sem confirmação.
  | { tipo: "nao-confirmavel" };

/**
 * A EMPRESA confirma que o Pix chegou na conta dela (conferido no banco dela — o Jaa não vê o extrato).
 * Idempotente: confirmar de novo devolve o pedido como está, sem mudar quem nem quando. O cliente e a
 * própria empresa recebem a atualização em tempo real, depois do commit.
 */
export async function confirmarPagamentoAutorizado(
  { banco, eventosPedidos }: { banco: Banco; eventosPedidos: CanalEventosPedidos },
  usuarioId: string,
  empresaId: string,
  pedidoId: string,
): Promise<ResultadoConfirmarPagamento> {
  // A permissão de conduzir pedidos (sem exigir a capacidade: pedidos já feitos continuam operáveis
  // mesmo se a empresa desligar a Compra Rápida, como na retirada).
  if (!(await autorizarEmpresa(banco, usuarioId, empresaId, "gerenciar-pedidos"))) return { tipo: "empresa-nao-encontrada" };

  const resultado = await confirmarPagamentoCompraRapida(banco, { empresaId, pedidoId, usuarioId });
  if (resultado.tipo === "nao-confirmavel") return resultado.pedido ? { tipo: "nao-confirmavel" } : { tipo: "pedido-nao-encontrado" };

  const pedido = await buscarPedidoDaEmpresa(banco, empresaId, pedidoId);
  const empresa = await buscarEmpresaPublicaPorId(banco, empresaId);
  if (!pedido || !empresa) return { tipo: "pedido-nao-encontrado" };

  if (resultado.tipo === "confirmado") {
    eventosPedidos.publicar({
      tipo: "pedido-status-atualizado",
      destinatariosIdentidadeIds: [pedido.pedido.clienteIdentidadeId, empresa.identidadeId],
      conversaId: null,
      pedido: montarResumoPedido(pedido),
      motivoCancelamento: null,
      ocorridoEm: pedido.pedido.atualizadoEm,
    });
  }
  return { tipo: "confirmado", pedido, empresa };
}

/**
 * CONFIRMAÇÃO AUTOMÁTICA (Central de Pagamentos): o provedor externo comprovou o pagamento — consultado na
 * API dele, nunca só pelo conteúdo do webhook. Mesmo caminho da confirmação manual (uma vez só, trigger
 * imutável), sem conta de operador. Depois do commit, o cliente e a empresa recebem a atualização na hora.
 * `nao-aberto`: o pedido já não esperava este pagamento (cancelado, concluído ou pago por outro caminho).
 */
export async function confirmarPagamentoAutomatico(
  { banco, eventosPedidos }: { banco: Banco; eventosPedidos: CanalEventosPedidos },
  empresaId: string,
  pedidoId: string,
): Promise<"confirmado" | "ja-confirmado" | "nao-aberto"> {
  const resultado = await confirmarPagamentoCompraRapida(banco, { empresaId, pedidoId, usuarioId: null });
  if (resultado.tipo === "nao-confirmavel") return "nao-aberto";
  if (resultado.tipo === "ja-confirmado") return "ja-confirmado";
  const pedido = await buscarPedidoDaEmpresa(banco, empresaId, pedidoId);
  const empresa = await buscarEmpresaPublicaPorId(banco, empresaId);
  if (pedido && empresa) {
    eventosPedidos.publicar({
      tipo: "pedido-status-atualizado",
      destinatariosIdentidadeIds: [pedido.pedido.clienteIdentidadeId, empresa.identidadeId],
      conversaId: null,
      pedido: montarResumoPedido(pedido),
      motivoCancelamento: null,
      ocorridoEm: pedido.pedido.atualizadoEm,
    });
  }
  return "confirmado";
}

/* ---------- Cancelamento pelo próprio cliente ---------- */

export type ResultadoCancelarPeloCliente =
  | { tipo: "cancelado"; pedido: CompraRapidaDoCliente }
  | { tipo: "nao-encontrado" }
  // Pago (confirmado agora ou antes): só o balcão cancela — o Jaaa não faz estorno automático.
  | { tipo: "pago"; pedido: CompraRapidaDoCliente }
  // Já entregue, já em outra etapa: não é do cliente cancelar.
  | { tipo: "nao-cancelavel"; pedido: CompraRapidaDoCliente }
  // A cobrança não pôde ser encerrada ou verificada agora: nada mudou.
  | { tipo: "aguarde" };

/**
 * O CLIENTE cancela o PRÓPRIO pedido que ainda AGUARDA PAGAMENTO. Antes de tocar no pedido, a cobrança
 * externa é encerrada no provedor (`PixDireto.encerrarCobranca`): se o pagamento entrou nesse meio tempo, o
 * pedido é confirmado e NÃO cancelado. O cancelamento em si é um UPDATE condicional (corrida com a
 * confirmação: um vence). Idempotente: cancelar de novo devolve o pedido cancelado. Empresa e cliente veem
 * na hora (realtime depois do commit).
 */
export async function cancelarCompraRapidaDoCliente(
  dependencias: { banco: Banco; pixDireto: PixDireto; eventosPedidos: CanalEventosPedidos },
  clienteIdentidadeId: string,
  pedidoId: string,
): Promise<ResultadoCancelarPeloCliente> {
  const { banco, pixDireto, eventosPedidos } = dependencias;
  const ler = () => obterCompraRapidaDoCliente({ banco, pixDireto }, clienteIdentidadeId, pedidoId);
  const registro = await buscarCompraRapidaDoCliente(banco, clienteIdentidadeId, pedidoId);
  if (!registro) return { tipo: "nao-encontrado" };

  const classificar = async (): Promise<ResultadoCancelarPeloCliente> => {
    const atual = await ler();
    if (!atual) return { tipo: "nao-encontrado" };
    const { pedido } = atual.registro;
    if (pedido.status === "cancelado") return { tipo: "cancelado", pedido: atual };
    if (pedido.pagamentoConfirmadoEm) return { tipo: "pago", pedido: atual };
    if (pedido.status !== "recebido") return { tipo: "nao-cancelavel", pedido: atual };
    return { tipo: "aguarde" };
  };

  const { pedido } = registro;
  if (pedido.status !== "recebido" || pedido.pagamentoConfirmadoEm) return classificar();

  const cobranca = pixDireto.encerrarCobranca ? await pixDireto.encerrarCobranca({ empresaId: pedido.empresaId, pedidoId }).catch(() => "aguarde" as const) : "livre";
  if (cobranca !== "livre") return classificar();

  const resultado = await cancelarCompraRapidaPeloCliente(banco, { clienteIdentidadeId, pedidoId, motivo: MOTIVO_CANCELAMENTO_PELO_CLIENTE });
  if (resultado.tipo !== "cancelado") return classificar();

  const completo = await buscarPedidoDaEmpresa(banco, pedido.empresaId, pedidoId);
  const empresa = await buscarEmpresaPublicaPorId(banco, pedido.empresaId);
  if (completo && empresa) {
    eventosPedidos.publicar({
      tipo: "pedido-status-atualizado",
      destinatariosIdentidadeIds: [completo.pedido.clienteIdentidadeId, empresa.identidadeId],
      conversaId: null,
      pedido: montarResumoPedido(completo),
      motivoCancelamento: MOTIVO_CANCELAMENTO_PELO_CLIENTE,
      ocorridoEm: completo.pedido.atualizadoEm,
    });
  }
  const atual = await ler();
  return atual ? { tipo: "cancelado", pedido: atual } : { tipo: "nao-encontrado" };
}
