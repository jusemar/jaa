import type { Banco } from "@jaa/banco";
import {
  LIMITE_MAXIMO_PEDIDOS_EMPRESA,
  SEM_INTERVALO,
  contagensPorFiltro,
  entregadorPodeOperar,
  intervaloDoPeriodo,
  STATUS_POR_FILTRO_PEDIDOS,
  proximoStatusPedido,
  statusPedidoTerminal,
  type ConsultaPedidosEmpresa,
  type ContagensPedidosEmpresa,
  type StatusPedido,
} from "@jaa/contratos";
import { buscarEmpresaPublicaPorId, type EmpresaPublicaRegistro } from "../../catalogo/repositorios/repositorio-empresas-publicas.js";
import { autorizarEmpresa } from "../../empresas/lib/autorizacao-empresas.js";
import { encerrarEntregaDoPedido, publicarEntrega } from "../../entregas/casos-de-uso/atribuir-entrega.js";
import { aoPedidoFicarPronto } from "../../entregas/casos-de-uso/despacho-automatico.js";
import { encerrarParadaDoPedidoConcluido } from "../../entregas/casos-de-uso/gerir-saidas.js";
import { reavaliarFila } from "../../entregas/casos-de-uso/presenca-e-fila.js";
import { MOTIVO_ENCERRAMENTO_PEDIDO_ENTREGUE } from "../../entregas/lib/motivos-encerramento.js";
import { publicarOperacao } from "../../entregas/lib/publicar-operacao.js";
import { publicarSaidaPorId } from "../../entregas/lib/publicar-saida.js";
import { buscarSaidaAtivaDoPedido } from "../../entregas/repositorios/repositorio-saidas.js";
import type { CanalEventosEntregas } from "../../entregas/lib/eventos-entregas.js";
import { buscarAtribuicaoAtual } from "../../entregas/repositorios/repositorio-atribuicoes.js";
import { montarResumoPedido } from "../lib/resumo-pedido.js";
import { confirmarPagamentoCompraRapida } from "../repositorios/repositorio-compra-rapida.js";
import type { CanalEventosPedidos } from "../lib/eventos-pedidos.js";
import type { PixDireto } from "../lib/pix-direto.js";
import {
  alterarStatusPedido,
  buscarPedidoDaEmpresa,
  buscarFusoDaEmpresa,
  contarPedidosDaEmpresaPorStatus,
  listarPedidosDaEmpresa,
  type PedidoComItensRegistro,
  type PedidoDaEmpresaRegistro,
} from "../repositorios/repositorio-pedidos.js";

/*
 * Operação dos pedidos PELA EMPRESA. Toda entrada passa pela autorização central (`autorizarEmpresa`):
 * não existe autorização própria deste módulo, e empresa inexistente ou sem acesso são indistinguíveis.
 * A empresa nunca envia um status arbitrário: declara a INTENÇÃO (avançar/cancelar) e o status que
 * estava vendo; a máquina de estados decide, o banco confirma.
 */

type SemAcesso = { tipo: "empresa-nao-encontrada" };
type SemPedido = { tipo: "pedido-nao-encontrado" };

export async function listarPedidosDaEmpresaAutorizado(
  banco: Banco,
  usuarioId: string,
  empresaId: string,
  consulta: Pick<ConsultaPedidosEmpresa, "filtro" | "limite" | "antesDe"> & Partial<Pick<ConsultaPedidosEmpresa, "periodo" | "dataInicial" | "dataFinal" | "compraRapida">>,
  // Relógio do SERVIDOR: é ele (no fuso da empresa) que diz que dia é hoje. Injetável para os testes.
  agora: () => Date = () => new Date(),
): Promise<{ tipo: "lista"; pedidos: PedidoDaEmpresaRegistro[]; total: number; contagens: ContagensPedidosEmpresa } | SemAcesso> {
  const acesso = await autorizarEmpresa(banco, usuarioId, empresaId, "ver-pedidos");
  if (!acesso) return { tipo: "empresa-nao-encontrada" };

  const limite = Math.min(Math.max(Math.trunc(consulta.limite), 1), LIMITE_MAXIMO_PEDIDOS_EMPRESA);
  const status = STATUS_POR_FILTRO_PEDIDOS[consulta.filtro];
  const periodo = consulta.periodo ?? "todos";
  // Sem período não há o que converter: nem consulta o fuso.
  const fuso = periodo === "todos" ? null : await buscarFusoDaEmpresa(banco, empresaId);
  const intervalo = fuso ? intervaloDoPeriodo(periodo, { agora: agora(), fuso, dataInicial: consulta.dataInicial, dataFinal: consulta.dataFinal }) : SEM_INTERVALO;

  // O PERÍODO vale para a lista e para as contagens; o filtro de status e a página, só para a lista.
  // A Compra Rápida só entra para quem a pede (clientes que conhecem a origem e a forma `pix`).
  const incluirCompraRapida = consulta.compraRapida === "sim";
  const [pedidos, porStatus] = await Promise.all([
    listarPedidosDaEmpresa(banco, empresaId, { status, limite, antesDe: consulta.antesDe, intervalo, incluirCompraRapida }),
    contarPedidosDaEmpresaPorStatus(banco, empresaId, intervalo, incluirCompraRapida),
  ]);
  const contagens = contagensPorFiltro(porStatus);
  // O total do filtro marcado é a própria contagem dele: lista e chips nunca discordam.
  return { tipo: "lista", pedidos, total: contagens[consulta.filtro], contagens };
}

export async function obterPedidoDaEmpresaAutorizado(
  banco: Banco,
  usuarioId: string,
  empresaId: string,
  pedidoId: string,
): Promise<{ tipo: "pedido"; pedido: PedidoComItensRegistro; empresa: EmpresaPublicaRegistro } | SemAcesso | SemPedido> {
  const acesso = await autorizarEmpresa(banco, usuarioId, empresaId, "ver-pedidos");
  if (!acesso) return { tipo: "empresa-nao-encontrada" };

  const pedido = await buscarPedidoDaEmpresa(banco, empresaId, pedidoId);
  if (!pedido) return { tipo: "pedido-nao-encontrado" };

  const empresa = await buscarEmpresaPublicaPorId(banco, empresaId);
  if (!empresa) return { tipo: "pedido-nao-encontrado" };
  return { tipo: "pedido", pedido, empresa };
}

export type IntencaoStatus = { tipo: "avancar"; statusAtual: StatusPedido } | { tipo: "cancelar"; statusAtual: StatusPedido; motivo: string };

type ResultadoAlterar =
  | { tipo: "alterado"; pedido: PedidoComItensRegistro; empresa: EmpresaPublicaRegistro }
  | SemAcesso
  | SemPedido
  // Transição impossível pela máquina de estados (salto, regressão, terminal) ou estado já mudou.
  | { tipo: "transicao-invalida"; statusAtual: StatusPedido | null }
  // "Saiu para entrega" sem entregador atribuído e ativo.
  | { tipo: "entregador-nao-atribuido" }
  // Compra Rápida: entregar antes de a empresa confirmar o pagamento.
  | { tipo: "pagamento-nao-confirmado" }
  // Cancelar Compra Rápida não paga: o pagamento entrou no provedor antes — o pedido foi CONFIRMADO, não cancelado.
  | { tipo: "pagamento-confirmado"; pedido: PedidoComItensRegistro; empresa: EmpresaPublicaRegistro }
  // Cancelar Compra Rápida não paga: a cobrança do provedor não pôde ser encerrada nem verificada agora. Nada mudou.
  | { tipo: "cobranca-indefinida" };

// `pixDireto` (a fronteira de recebimento da Compra Rápida) encerra a cobrança externa antes do cancelamento.
type DependenciasAlteracao = { banco: Banco; eventosPedidos: CanalEventosPedidos; eventosEntregas: CanalEventosEntregas; pixDireto?: PixDireto | undefined };

/**
 * Avança um passo ou cancela, sempre em UMA transação (status atual + histórico). O `statusAtual`
 * informado pela empresa é conferido no próprio UPDATE: se outro operador já mudou o pedido, nada é
 * gravado e a operação é recusada, em vez de produzir um histórico impossível.
 */
export async function alterarStatusPedidoAutorizado(
  dependencias: DependenciasAlteracao,
  usuarioId: string,
  empresaId: string,
  pedidoId: string,
  intencao: IntencaoStatus,
): Promise<ResultadoAlterar> {
  const { banco } = dependencias;
  const acesso = await autorizarEmpresa(banco, usuarioId, empresaId, "gerenciar-pedidos");
  if (!acesso) return { tipo: "empresa-nao-encontrada" };
  /*
   * ENTREGA: pedido PRONTO só sai fisicamente quando o entregador inicia uma rota já liberada (a
   * transição interna continua disponível abaixo para o caso de uso da saída). RETIRADA: é a própria
   * empresa que marca "retirado" quando o cliente busca — não há entregador nem rota.
   */
  if (intencao.tipo === "avancar" && intencao.statusAtual === "pronto") {
    const pedido = await buscarPedidoDaEmpresa(banco, empresaId, pedidoId);
    if (pedido?.pedido.modalidade !== "retirada") return { tipo: "transicao-invalida", statusAtual: "pronto" };
  }
  return executarAlteracaoStatusPedido(dependencias, usuarioId, empresaId, pedidoId, intencao);
}

/**
 * A TRANSIÇÃO em si, com todas as regras da máquina de estados, histórico e realtime — sem decidir
 * QUEM pode pedi-la. Existe separada para que a saída iniciada pelo próprio ENTREGADOR avance os
 * pedidos pelo MESMO caminho (nunca por atalho), com a autorização feita antes pelo caso de uso da
 * saída (ele é o entregador atual dela). Quem chama é sempre um caso de uso que já autorizou.
 */
export async function executarAlteracaoStatusPedido(
  { banco, eventosPedidos, eventosEntregas, pixDireto }: DependenciasAlteracao,
  usuarioId: string,
  empresaId: string,
  pedidoId: string,
  intencao: IntencaoStatus,
): Promise<ResultadoAlterar> {
  const atual = await buscarPedidoDaEmpresa(banco, empresaId, pedidoId);
  if (!atual) return { tipo: "pedido-nao-encontrado" };

  // O próximo passo depende da MODALIDADE (retirada: pronto → entregue, sem as etapas de rua) e da
  // ORIGEM (Compra Rápida: recebido → entregue, sem preparação).
  const novoStatus =
    intencao.tipo === "cancelar" ? ("cancelado" as const) : proximoStatusPedido(intencao.statusAtual, atual.pedido.modalidade, atual.pedido.origem);
  // Terminal não avança nem cancela; e a intenção precisa partir do estado realmente atual.
  if (!novoStatus || statusPedidoTerminal(intencao.statusAtual) || intencao.statusAtual !== atual.pedido.status) {
    return { tipo: "transicao-invalida", statusAtual: atual.pedido.status };
  }

  /*
   * Sair para entrega exige ALGUÉM levando: entregador atribuído e com vínculo ativo. A regra vive no
   * servidor (a interface só ajuda); sem isso não existe entrega em rua sem responsável.
   */
  if (novoStatus === "saiu_para_entrega") {
    const atribuicao = await buscarAtribuicaoAtual(banco, pedidoId);
    if (!atribuicao || !entregadorPodeOperar(atribuicao.status)) return { tipo: "entregador-nao-atribuido" };
  }

  /*
   * COMPRA RÁPIDA: o produto só é entregue com o pagamento confirmado pela empresa — pago e não pago
   * nunca se confundem. Conferido aqui (mensagem clara) e no próprio UPDATE (sem janela de corrida).
   */
  const exigirPagamentoConfirmado = atual.pedido.origem === "compra_rapida" && novoStatus === "entregue";
  if (exigirPagamentoConfirmado && !atual.pedido.pagamentoConfirmadoEm) return { tipo: "pagamento-nao-confirmado" };

  /*
   * CANCELAR COMPRA RÁPIDA AINDA NÃO PAGA: o mesmo caminho seguro do cancelamento pelo cliente. Antes de
   * tocar no pedido, a cobrança externa é ENCERRADA no provedor (`encerrarCobranca`: consulta o estado real;
   * paga → o pedido é confirmado e NÃO cancelado; pendente → cancelada lá; falha ou dúvida → nada muda). O
   * UPDATE confere de novo, no banco, que não há pagamento nem cobrança viva. O Pix direto (estático) não
   * tem cobrança externa a encerrar. Pedido JÁ PAGO segue o cancelamento de sempre (devolução manual).
   */
  const cancelarSemPagamento = intencao.tipo === "cancelar" && atual.pedido.origem === "compra_rapida" && !atual.pedido.pagamentoConfirmadoEm;
  const desfechoNoProvedor = async (): Promise<ResultadoAlterar> => {
    const relido = await buscarPedidoDaEmpresa(banco, empresaId, pedidoId);
    const empresa = await buscarEmpresaPublicaPorId(banco, empresaId);
    if (!relido || !empresa) return { tipo: "pedido-nao-encontrado" };
    if (relido.pedido.pagamentoConfirmadoEm) return { tipo: "pagamento-confirmado", pedido: relido, empresa };
    if (relido.pedido.status !== intencao.statusAtual) return { tipo: "transicao-invalida", statusAtual: relido.pedido.status };
    return { tipo: "cobranca-indefinida" };
  };
  if (cancelarSemPagamento && pixDireto?.encerrarCobranca) {
    const cobranca = await pixDireto.encerrarCobranca({ empresaId, pedidoId }).catch(() => "aguarde" as const);
    if (cobranca !== "livre") return desfechoNoProvedor();
  }

  const alteracao = await alterarStatusPedido(banco, {
    pedidoId,
    empresaId,
    statusEsperado: intencao.statusAtual,
    novoStatus,
    motivo: intencao.tipo === "cancelar" ? intencao.motivo : null,
    operadorUsuarioId: usuarioId,
    exigirPagamentoConfirmado,
    exigirSemPagamentoNemCobrancaViva: cancelarSemPagamento,
  });
  if (alteracao.tipo !== "alterado") {
    // Recusado pela guarda do pagamento/cobrança (o status ainda é o esperado): diz o que de fato aconteceu.
    if (cancelarSemPagamento && alteracao.statusAtual === intencao.statusAtual) return desfechoNoProvedor();
    return { tipo: "transicao-invalida", statusAtual: alteracao.statusAtual };
  }

  const pedido = await buscarPedidoDaEmpresa(banco, empresaId, pedidoId);
  if (!pedido) throw new Error("Pedido alterado não encontrado.");
  const empresa = await buscarEmpresaPublicaPorId(banco, empresaId);
  if (!empresa) throw new Error("Empresa do pedido não encontrada.");

  /*
   * Depois do commit, o entregador atual acompanha a entrega: mudança de status atualiza a lista dele
   * e pedido encerrado (entregue/cancelado) sai da lista, com a atribuição encerrada e histórico intacto.
   */
  const saidaDoPedido = await buscarSaidaAtivaDoPedido(banco, pedidoId);
  if (novoStatus === "entregue" || novoStatus === "cancelado") {
    const motivo = novoStatus === "entregue" ? MOTIVO_ENCERRAMENTO_PEDIDO_ENTREGUE : "Pedido cancelado";
    await encerrarEntregaDoPedido({ banco, eventosEntregas }, pedidoId, motivo);
    // A parada sai da sequência ativa (e a saída se conclui quando foi a última); histórico intacto.
    const parada = await encerrarParadaDoPedidoConcluido(banco, pedidoId, motivo);
    // Saída concluída com o entregador ainda na base e aceitando: ele volta ao final da fila.
    if (parada?.entregadorId) {
      const apos = await reavaliarFila(banco, parada.entregadorId, "Saída concluída");
      if (apos) await publicarOperacao({ banco, eventosEntregas }, apos.registro);
    }
  } else {
    await publicarEntrega({ banco, eventosEntregas }, pedidoId);
  }

  /*
   * PRONTO é o gatilho da automação: o pedido entra na formação da zona dele (quando a empresa tem
   * zonas). Fora das zonas ou sem automação, nada muda — continua valendo a montagem manual.
   */
  if (novoStatus === "pronto") await aoPedidoFicarPronto({ banco, eventosEntregas }, empresaId, pedidoId);
  // Empresa e entregador recebem a saída atualizada; cada cliente, só a própria posição na fila.
  if (saidaDoPedido) await publicarSaidaPorId({ banco, eventosEntregas }, saidaDoPedido.saidaId);

  // Depois do commit: só o cliente dono e a identidade da empresa recebem a atualização.
  eventosPedidos.publicar({
    tipo: "pedido-status-atualizado",
    destinatariosIdentidadeIds: [pedido.pedido.clienteIdentidadeId, empresa.identidadeId],
    conversaId: pedido.pedido.conversaId,
    pedido: montarResumoPedido(pedido),
    motivoCancelamento: pedido.pedido.motivoCancelamento,
    ocorridoEm: pedido.pedido.atualizadoEm,
  });

  return { tipo: "alterado", pedido, empresa };
}

/* ---------- Compra Rápida no balcão: confirmar o pagamento e concluir num toque ---------- */

export type ResultadoConfirmarEConcluir = ResultadoAlterar | { tipo: "nao-confirmavel" };

/**
 * CONFIRMAR PAGAMENTO E CONCLUIR (Compra Rápida com retirada, aguardando pagamento): o operador já
 * conferiu o Pix no banco dele. Reaproveita os DOIS caminhos do domínio, sem atalho:
 * 1. a confirmação de sempre (`confirmarPagamentoCompraRapida`): grava quem e quando, uma vez só;
 * 2. a transição de sempre (`executarAlteracaoStatusPedido`, recebido → entregue): histórico, realtime e
 *    a exigência do pagamento confirmado conferida no próprio UPDATE.
 * Nunca há pedido concluído sem pagamento. Se a 2ª etapa não acontecer, o pedido fica "pago, ainda não
 * concluído" — estado válido, resolvido pelo "Concluir" (avançar). Repetição (toque duplo, outro
 * operador) devolve o pedido como está, sem gravar nada de novo.
 */
export async function confirmarPagamentoEConcluirAutorizado(
  dependencias: { banco: Banco; eventosPedidos: CanalEventosPedidos; eventosEntregas: CanalEventosEntregas },
  usuarioId: string,
  empresaId: string,
  pedidoId: string,
): Promise<ResultadoConfirmarEConcluir> {
  const { banco, eventosPedidos } = dependencias;
  if (!(await autorizarEmpresa(banco, usuarioId, empresaId, "gerenciar-pedidos"))) return { tipo: "empresa-nao-encontrada" };

  const comoEsta = async (): Promise<ResultadoConfirmarEConcluir> => {
    const pedido = await buscarPedidoDaEmpresa(banco, empresaId, pedidoId);
    const empresa = await buscarEmpresaPublicaPorId(banco, empresaId);
    if (!pedido || !empresa) return { tipo: "pedido-nao-encontrado" };
    if (pedido.pedido.status === "entregue" && pedido.pedido.pagamentoConfirmadoEm) return { tipo: "alterado", pedido, empresa };
    return { tipo: "transicao-invalida", statusAtual: pedido.pedido.status };
  };

  const atual = await buscarPedidoDaEmpresa(banco, empresaId, pedidoId);
  if (!atual) return { tipo: "pedido-nao-encontrado" };
  if (atual.pedido.origem !== "compra_rapida" || atual.pedido.modalidade !== "retirada") return { tipo: "nao-confirmavel" };
  if (atual.pedido.status !== "recebido") return comoEsta();

  const confirmacao = await confirmarPagamentoCompraRapida(banco, { empresaId, pedidoId, usuarioId });
  if (confirmacao.tipo === "nao-confirmavel") return comoEsta();

  const conclusao = await executarAlteracaoStatusPedido(dependencias, usuarioId, empresaId, pedidoId, { tipo: "avancar", statusAtual: "recebido" });
  if (conclusao.tipo === "alterado") return conclusao;
  if (conclusao.tipo === "transicao-invalida") {
    const resultado = await comoEsta();
    if (resultado.tipo === "alterado") return resultado;
  }
  // Pago e não concluído: o cliente e a empresa ainda precisam saber do pagamento confirmado.
  if (confirmacao.tipo === "confirmado") {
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
  }
  return conclusao;
}
