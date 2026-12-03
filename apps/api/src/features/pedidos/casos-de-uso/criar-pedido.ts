import type { Banco } from "@jaa/banco";
import {
  calcularFuncionamento,
  diaOperacionalDaEmpresa,
  enderecoTemLocalizacaoConfirmada,
  modalidadesDaEmpresa,
  type FormaPagamentoEntrega,
  type ModalidadePedido,
} from "@jaa/contratos";
import { garantirContato } from "../../contatos/repositorios/repositorio-contatos.js";
import { buscarEndereco } from "../../enderecos/repositorios/repositorio-enderecos.js";
import {
  buscarEmpresaPublicaPorIdentidade,
  type EmpresaPublicaRegistro,
} from "../../catalogo/repositorios/repositorio-empresas-publicas.js";
import { buscarFuncionamentoDaEmpresa } from "../../empresas/repositorios/repositorio-funcionamento.js";
import { listarIdsParticipantesDaConversa } from "../../conversas/repositorios/repositorio-conversas.js";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import type { CanalEventosPedidos } from "../lib/eventos-pedidos.js";
import { buscarMensagemNaConversa } from "../../mensagens/repositorios/repositorio-mensagens.js";
import { listarProdutosDisponiveisPorIds } from "../../produtos/repositorios/repositorio-produtos.js";
import { listarGruposDisponiveisPorProdutos } from "../../produtos/repositorios/repositorio-personalizacao.js";
import { serializarGruposPublicos } from "../../produtos/lib/serializar-personalizacao.js";
import { calcularItens, resolverFrete, resolverPagamento, totalizarPedido } from "../lib/calcular-pedido.js";
import { resolverZonaDeEntrega } from "../../entregas/casos-de-uso/gerir-zonas.js";
import {
  buscarPedido,
  buscarPedidoPorTentativa,
  ErroPedidoDuplicado,
  inserirPedidoComItens,
  type PedidoComItensRegistro,
} from "../repositorios/repositorio-pedidos.js";
import { capacidadesDaEmpresa } from "../../empresas/repositorios/repositorio-tipos-empresa.js";

type ResultadoCriarPedido =
  | {
      tipo: "criado" | "ja-existente";
      pedido: PedidoComItensRegistro;
      empresa: EmpresaPublicaRegistro;
    }
  | { tipo: "empresa-nao-encontrada" }
  | { tipo: "conversa-nao-encontrada" }
  // Fora do horário de funcionamento. `mensagem` já diz quando a empresa volta a receber pedidos.
  | { tipo: "empresa-fechada"; mensagem: string }
  // A empresa não tem a capacidade `pedidos` (só vitrine, ou desligou os pedidos).
  | { tipo: "pedidos-desabilitados" }
  // A empresa não oferece a modalidade pedida (ex.: retirada numa empresa que só entrega).
  | { tipo: "modalidade-indisponivel"; modalidade: ModalidadePedido }
  | { tipo: "itens-invalidos" }
  | { tipo: "escolhas-invalidas"; mensagem: string }
  | { tipo: "endereco-nao-encontrado" }
  | { tipo: "localizacao-nao-confirmada" }
  | { tipo: "endereco-fora-area-entrega" }
  | { tipo: "pagamento-invalido" }
  | { tipo: "id-cliente-reutilizado" };

interface ComumDoPedido {
  idCliente: string;
  empresaIdentidadeId: string;
  conversaId: string;
  itens: Array<{ produtoId: string; quantidade: number; opcaoIds?: readonly string[] | undefined; observacao?: string | null | undefined }>;
  pagamento: {
    forma: FormaPagamentoEntrega;
    trocoParaCentavos?: number | null | undefined;
  };
}

// ENTREGA leva o endereço escolhido; RETIRADA não tem destino nenhum (o contrato nem aceita endereço).
type EntradaPedido = (ComumDoPedido & { modalidade: "entrega"; enderecoId: string }) | (ComumDoPedido & { modalidade: "retirada" });

/**
 * Cria o PEDIDO JAA a partir do carrinho do cliente. O cliente manda produto e quantidade; TUDO o que
 * é dinheiro (preço unitário, subtotal, frete, total) vem do banco aqui, nunca do navegador.
 * Sequência: empresa pública ativa → capacidade e MODALIDADE → conversa com cliente E empresa →
 * (só na entrega) ENDEREÇO do próprio cliente com ponto confirmado → ZONA do ponto (cobertura + frete) → produtos disponíveis DESTA empresa → cálculo
 * (subtotal + frete = total) → regra de pagamento na entrega sobre o TOTAL →
 * transação (pedido + itens + destino, todos snapshot + histórico inicial + card) → evento.
 * Retry com o mesmo `idCliente` devolve o MESMO pedido; conteúdo diferente é conflito.
 */
export async function criarPedido(
  {
    banco,
    eventosMensagens,
    eventosPedidos,
    agora = () => new Date(),
  }: {
    banco: Banco;
    eventosMensagens: CanalEventosMensagens;
    eventosPedidos: CanalEventosPedidos;
    // Relógio do SERVIDOR. Parâmetro só para o teste fixar o dia; nunca vem do cliente.
    agora?: () => Date;
  },
  clienteIdentidadeId: string,
  operadorUsuarioId: string,
  entrada: EntradaPedido,
): Promise<ResultadoCriarPedido> {
  const empresa = await buscarEmpresaPublicaPorIdentidade(
    banco,
    entrada.empresaIdentidadeId,
  );
  if (!empresa) return { tipo: "empresa-nao-encontrada" };
  // Capacidade da EMPRESA, conferida aqui (esconder "Adicionar" na tela não basta).
  // A modalidade pedida precisa estar entre as que a empresa oferece AGORA (cliente antigo = entrega).
  // Como no horário de funcionamento, a repetição de uma tentativa que JÁ virou pedido segue valendo.
  const capacidades = await capacidadesDaEmpresa(banco, empresa.empresaId);
  const recusa = !capacidades.includes("pedidos")
    ? ({ tipo: "pedidos-desabilitados" } as const)
    : !modalidadesDaEmpresa(capacidades).includes(entrada.modalidade)
      ? ({ tipo: "modalidade-indisponivel", modalidade: entrada.modalidade } as const)
      : null;
  if (recusa && !(await buscarPedidoPorTentativa(banco, clienteIdentidadeId, entrada.idCliente))) return recusa;

  // A conversa precisa ser destes dois: o cliente e a empresa do pedido (não uma conversa qualquer).
  const participantes = await listarIdsParticipantesDaConversa(
    banco,
    entrada.conversaId,
  );
  if (
    !participantes.includes(clienteIdentidadeId) ||
    !participantes.includes(empresa.identidadeId)
  ) {
    return { tipo: "conversa-nao-encontrada" };
  }

  /*
   * HORÁRIO DE FUNCIONAMENTO: decidido AQUI, no instante da confirmação, com o relógio do servidor e
   * o fuso da empresa — não importa quando o carrinho foi montado nem o que a tela mostrava. Fechada,
   * nada é criado (o carrinho continua com o cliente). É a mesma regra que o cardápio exibe.
   *
   * Exceção: a repetição de uma tentativa que JÁ virou pedido (rede caiu depois do commit) continua
   * devolvendo aquele pedido, mesmo que a empresa tenha fechado nesse meio-tempo.
   */
  const configuracao = await buscarFuncionamentoDaEmpresa(banco, empresa.empresaId);
  const funcionamento = configuracao ? calcularFuncionamento(configuracao, agora(), configuracao.fusoHorario).estado : null;
  if (funcionamento && !funcionamento.abertoAgora && !(await buscarPedidoPorTentativa(banco, clienteIdentidadeId, entrada.idCliente))) {
    return { tipo: "empresa-fechada", mensagem: funcionamento.aviso ?? "Esta empresa está fechada agora." };
  }

  /*
   * ENTREGA: endereço do próprio cliente com ponto confirmado → zona → frete. RETIRADA: nada disso —
   * sem destino, sem zona, frete zero (não é "frete grátis": não existe entrega). Ver `resolverEntrega`.
   */
  const entrega = await resolverEntrega(banco, empresa.empresaId, clienteIdentidadeId, entrada);
  if (entrega.tipo !== "ok") return entrega;
  const { frete, destino } = entrega;

  const produtoIds = entrada.itens.map((item) => item.produtoId);
  // O dia operacional da EMPRESA no instante da confirmação: vale para o produto (disponibilidade
  // semanal) e para as opções (programação semanal) — ver abaixo.
  const dia = diaOperacionalDaEmpresa(agora(), empresa.fusoHorario);
  const produtos = await listarProdutosDisponiveisPorIds(banco, empresa.empresaId, produtoIds, dia);
  /*
   * Grupos lidos do BANCO (só opções oferecidas HOJE) e passados pela MESMA serialização da consulta
   * de cliente: a regra de mínimo/máximo e o acréscimo de cada opção valem exatamente como a pessoa viu.
   *
   * O dia é o dia operacional da EMPRESA no instante da confirmação. Opção de grupo com programação
   * semanal que não é de hoje — carrinho montado ontem, ou id enviado à mão — não está entre os
   * grupos e é recusada como qualquer opção desconhecida.
   */
  const gruposPorProduto = new Map(
    [...(await listarGruposDisponiveisPorProdutos(banco, empresa.empresaId, produtoIds, dia))].map(([produtoId, grupos]) => [
      produtoId,
      serializarGruposPublicos(grupos),
    ]),
  );

  const calculo = calcularItens(entrada.itens, produtos, gruposPorProduto);
  if (calculo.tipo === "escolhas-invalidas") return { tipo: "escolhas-invalidas", mensagem: mensagemEscolhasInvalidas(calculo) };
  if (calculo.tipo !== "itens") return { tipo: "itens-invalidos" };

  // Os itens somam o SUBTOTAL; o total do pedido é subtotal + frete.
  const subtotalCentavos = calculo.totalCentavos;
  const total = totalizarPedido(subtotalCentavos, frete);
  if (total.tipo !== "total") return { tipo: "itens-invalidos" };
  const { tipo: _tipoFrete, ...valoresFrete } = frete;

  // Troco é comparado com o TOTAL (com frete): "troco para R$ 32" num pedido de R$ 35 é recusado.
  const pagamento = resolverPagamento(entrada.pagamento, total.totalCentavos);
  if (pagamento.tipo !== "pagamento") return { tipo: "pagamento-invalido" };

  try {
    const { pedidoId, mensagemId } = await inserirPedidoComItens(banco, {
      empresaId: empresa.empresaId,
      clienteIdentidadeId,
      conversaId: entrada.conversaId,
      formaPagamentoNaEntrega: entrada.pagamento.forma,
      trocoParaCentavos: pagamento.trocoParaCentavos,
      modalidade: entrada.modalidade,
      subtotalCentavos,
      ...valoresFrete,
      totalCentavos: total.totalCentavos,
      idCliente: entrada.idCliente,
      itens: calculo.itens,
      destino,
      operadorUsuarioId,
    });

    const pedido = await buscarPedido(banco, pedidoId);
    if (!pedido) throw new Error("Pedido criado não encontrado.");

    await registrarClienteNaAgendaDaEmpresa(banco, empresa.identidadeId, clienteIdentidadeId);

    /*
     * Depois do commit, dois avisos diferentes:
     * - CLIENTE: o card entra na conversa DELE (só dele — para a empresa pedido não é mensagem, então
     *   ela não recebe mensagem nova, notificação nem não lida por causa de um pedido);
     * - EMPRESA: "pedido novo", que alimenta a área de Pedidos, o contador dela e o som de pedido.
     */
    eventosPedidos.publicar({ tipo: "pedido-criado", empresaIdentidadeId: empresa.identidadeId, pedidoId });
    // O pedido da conversa sempre tem card (a inserção o cria na mesma transação).
    const card = mensagemId ? await buscarMensagemNaConversa(banco, entrada.conversaId, mensagemId) : null;
    if (card)
      eventosMensagens.publicar({
        tipo: "mensagem-criada",
        mensagem: card,
        destinatariosIdentidadeIds: [clienteIdentidadeId],
      });

    return { tipo: "criado", pedido, empresa };
  } catch (erro) {
    if (!(erro instanceof ErroPedidoDuplicado)) throw erro;

    const existente = await buscarPedidoPorTentativa(
      banco,
      clienteIdentidadeId,
      entrada.idCliente,
    );
    if (!existente) return { tipo: "id-cliente-reutilizado" };

    /*
     * Retry legítimo = mesma empresa, mesma conversa, mesmo pagamento e mesmos itens/frete/total. A
     * comparação inclui a MONTAGEM: dois itens do mesmo produto podem existir com escolhas
     * diferentes, então a assinatura leva produto, quantidade, subtotal e as escolhas gravadas.
     * O pedido existente é devolvido como está: o retry nunca regrava o snapshot financeiro.
     */
    const mesmosItens = mesmaColecao(existente.itens.map(assinaturaItem), calculo.itens.map(assinaturaItem));
    const mesmaTentativa =
      existente.pedido.empresaId === empresa.empresaId &&
      existente.pedido.conversaId === entrada.conversaId &&
      existente.pedido.modalidade === entrada.modalidade &&
      existente.pedido.formaPagamentoNaEntrega === entrada.pagamento.forma &&
      existente.pedido.trocoParaCentavos === pagamento.trocoParaCentavos &&
      existente.pedido.subtotalCentavos === subtotalCentavos &&
      existente.pedido.freteFinalCentavos === frete.freteFinalCentavos &&
      existente.pedido.totalCentavos === total.totalCentavos &&
      mesmosItens;

    // Repetição da mesma tentativa: se o contato não chegou a ser gravado na primeira vez, é agora.
    if (mesmaTentativa) await registrarClienteNaAgendaDaEmpresa(banco, empresa.identidadeId, clienteIdentidadeId);
    return mesmaTentativa
      ? { tipo: "ja-existente", pedido: existente, empresa }
      : { tipo: "id-cliente-reutilizado" };
  }
}

type DestinoParaGravar = Parameters<typeof inserirPedidoComItens>[1]["destino"];
type FreteResolvido = Extract<ReturnType<typeof resolverFrete>, { tipo: "frete" }>;

// Retirada: ninguém leva o pedido, então não há zona nem frete (o banco também exige frete zero).
const SEM_FRETE: FreteResolvido = { tipo: "frete", freteOriginalCentavos: 0, descontoFreteCentavos: 0, freteFinalCentavos: 0, zonaEntregaId: null, zonaEntregaNome: null };

/*
 * O que a MODALIDADE decide antes dos itens. ENTREGA: o cliente só informa QUAL endereço salvo
 * escolheu; o servidor confere que é dele (alheio = inexistente), que o ponto foi confirmado no mapa,
 * classifica a zona AGORA a partir desse ponto e copia o snapshot do banco — nenhum campo de frete ou
 * coordenada vem do cliente. RETIRADA: sem destino e sem frete, sem consultar endereço nem zona.
 */
async function resolverEntrega(
  banco: Banco,
  empresaId: string,
  clienteIdentidadeId: string,
  entrada: EntradaPedido,
): Promise<
  | { tipo: "ok"; frete: FreteResolvido; destino: DestinoParaGravar }
  | { tipo: "endereco-nao-encontrado" }
  | { tipo: "localizacao-nao-confirmada" }
  | { tipo: "endereco-fora-area-entrega" }
> {
  if (entrada.modalidade === "retirada") return { tipo: "ok", frete: SEM_FRETE, destino: null };
  const endereco = await buscarEndereco(banco, clienteIdentidadeId, entrada.enderecoId);
  if (!endereco) return { tipo: "endereco-nao-encontrado" };
  if (
    !enderecoTemLocalizacaoConfirmada({
      latitude: endereco.latitude,
      longitude: endereco.longitude,
      localizacaoConfirmadaEm: endereco.localizacaoConfirmadaEm?.toISOString() ?? null,
    })
  ) {
    return { tipo: "localizacao-nao-confirmada" };
  }
  const frete = resolverFrete(await resolverZonaDeEntrega(banco, empresaId, { latitude: endereco.latitude as number, longitude: endereco.longitude as number }));
  if (frete.tipo !== "frete") return { tipo: "endereco-fora-area-entrega" };
  return {
    tipo: "ok",
    frete,
    destino: {
      enderecoId: endereco.id,
      cep: endereco.cep,
      logradouro: endereco.logradouro,
      numero: endereco.numero,
      complemento: endereco.complemento,
      bairro: endereco.bairro,
      cidade: endereco.cidade,
      uf: endereco.uf,
      pontoReferencia: endereco.pontoReferencia,
      latitude: endereco.latitude as number,
      longitude: endereco.longitude as number,
      localizacaoConfirmadaEm: endereco.localizacaoConfirmadaEm as Date,
    },
  };
}

/*
 * QUEM PEDE VIRA CONTATO DA EMPRESA — da identidade EMPRESARIAL que recebeu o pedido, nunca da pessoa
 * que a opera. Acontece DEPOIS do commit do pedido e fora da transação dele: é um efeito secundário,
 * e uma falha aqui não pode desfazer nem recusar um pedido já criado. Idempotente (não duplica nem
 * altera apelido/favorito de um contato que já existia); o próximo pedido do mesmo cliente repara
 * uma eventual falha.
 */
async function registrarClienteNaAgendaDaEmpresa(banco: Banco, empresaIdentidadeId: string, clienteIdentidadeId: string): Promise<void> {
  try {
    await garantirContato(banco, empresaIdentidadeId, clienteIdentidadeId);
  } catch {
    // O pedido já existe; a agenda é reparada no próximo pedido.
  }
}

function mensagemEscolhasInvalidas(recusa: { motivo: "opcao-desconhecida" | "faltam-escolhas" | "escolhas-demais"; grupoNome?: string | undefined }): string {
  const grupo = recusa.grupoNome ? `“${recusa.grupoNome}”` : "de opções";
  if (recusa.motivo === "faltam-escolhas") return `Faltam escolhas no grupo ${grupo}.`;
  if (recusa.motivo === "escolhas-demais") return `Você escolheu opções além do limite no grupo ${grupo}.`;
  return "Alguma opção escolhida não está mais disponível. Monte o item de novo.";
}

const assinaturaEscolhas = (escolhas: ReadonlyArray<{ grupoNome: string; opcaoNome: string; precoAdicionalCentavos: number }>) =>
  [...escolhas].map((escolha) => `${escolha.grupoNome}=${escolha.opcaoNome}@${escolha.precoAdicionalCentavos}`).sort().join("+");

type ItemComparavel = {
  produtoId: string | null;
  quantidade: number;
  subtotalCentavos: number;
  escolhas: ReadonlyArray<{ grupoNome: string; opcaoNome: string; precoAdicionalCentavos: number }>;
  observacao: string | null;
};

const assinaturaItem = (item: ItemComparavel) =>
  `${item.produtoId}|${item.quantidade}|${item.subtotalCentavos}|${assinaturaEscolhas(item.escolhas)}|${item.observacao ?? ""}`;

// Mesmas assinaturas, mesma quantidade de cada uma (a ordem dos itens não importa).
function mesmaColecao(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const contagem = new Map<string, number>();
  for (const chave of a) contagem.set(chave, (contagem.get(chave) ?? 0) + 1);
  for (const chave of b) {
    const restante = contagem.get(chave);
    if (!restante) return false;
    contagem.set(chave, restante - 1);
  }
  return true;
}
