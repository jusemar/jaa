import { randomUUID } from "node:crypto";
import type { Banco } from "@jaa/banco";
import { cobrancasPix, cobrancasProvedorPagamento, destinosPedido, empresas, escolhasItemPedido, historicoStatusPedido, identidades, itensPedido, mensagens, pedidos } from "@jaa/banco/schema";
import type { DestinoPedido, EscolhaItemPedido, EventoStatusPedido, FormaPagamentoEntrega, IdProvedorPagamento, PagamentoExcedente, IntervaloDePedidos, ModalidadePedido, ItemPedido, OrigemPedido, StatusPedido, Uf } from "@jaa/contratos";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";

export type PedidoRegistro = typeof pedidos.$inferSelect;

export type ClientePublico = { identidadeId: string; tipo: "pessoal" | "empresarial"; nomeExibicao: string; nomeUsuario: string };

export type DestinoRegistro = typeof destinosPedido.$inferSelect;

export interface PedidoComItensRegistro {
  pedido: PedidoRegistro;
  itens: ItemPedido[];
  cliente: ClientePublico;
  // null em pedidos legados (criados antes do ponto de entrega confirmado).
  destino: DestinoPedido | null;
  // Append-only, em ordem cronológica (o primeiro evento é sempre "recebido").
  historico: EventoStatusPedido[];
  // Cobrado por provedor com confirmação automática (Central de Pagamentos): o balcão não confirma à mão.
  confirmacaoAutomatica: boolean;
  provedorPagamento: IdProvedorPagamento | null;
  // Pagamentos a DEVOLVER (`pagamento_excedente`), só da Compra Rápida; vazio = nenhum.
  pagamentosExcedentes: PagamentoExcedente[];
}

/*
 * O pedido tem cobrança VIVA num provedor externo (Mercado Pago): o pagamento só é confirmado por ele.
 * Mesma condição usada para recusar a confirmação manual (`repositorio-compra-rapida.ts`).
 */
// `"pedidos"."id"` qualificado à mão: num select de tabela única o Drizzle escreve só `"id"`, que dentro do
// subselect seria o id da COBRANÇA.
export const temCobrancaAutomaticaViva = sql<boolean>`exists (select 1 from ${cobrancasProvedorPagamento} where ${cobrancasProvedorPagamento.pedidoId} = ${sql.identifier("pedidos")}.${sql.identifier("id")} and ${cobrancasProvedorPagamento.situacao} in ('criando', 'pendente', 'paga'))`;

/*
 * O provedor que COBROU o pedido, lido das cobranças (a forma gravada no pedido é só "pix"): o Pix direto
 * emitido prende o pedido a ele; senão, a última cobrança de provedor que de fato existiu (recusada na
 * criação não conta: nada foi criado lá). Sem cobrança = null. Nunca escrito no pedido: não há o que
 * migrar nem corrigir nos pedidos antigos.
 */
const pedidoId = sql`${sql.identifier("pedidos")}.${sql.identifier("id")}`;
export const provedorQueCobrou = sql<IdProvedorPagamento | null>`case when exists (select 1 from ${cobrancasPix} where ${cobrancasPix.pedidoId} = ${pedidoId}) then 'pix_direto' else (select ${cobrancasProvedorPagamento.provedor}::text from ${cobrancasProvedorPagamento} where ${cobrancasProvedorPagamento.pedidoId} = ${pedidoId} and not (${cobrancasProvedorPagamento.situacao} = 'falhou' and ${cobrancasProvedorPagamento.detalheExterno} is not distinct from 'recusada_na_criacao') order by ${cobrancasProvedorPagamento.criadoEm} desc, ${cobrancasProvedorPagamento.id} desc limit 1) end`;

/*
 * Cobranças marcadas como EXCEDENTE (o pedido já não esperava o dinheiro: cancelado ou pago por outra).
 * Só a Compra Rápida tem cobrança de provedor; nos outros pedidos nem consulta. Data em ISO UTC ("Z").
 */
export const pagamentosExcedentesDoPedido = sql<PagamentoExcedente[]>`case when ${sql.identifier("pedidos")}.${sql.identifier("origem")} = 'compra_rapida' then coalesce((select json_agg(json_build_object('provedor', ${cobrancasProvedorPagamento.provedor}::text, 'valorCentavos', ${cobrancasProvedorPagamento.valorCentavos}, 'recebidoEm', to_char(${cobrancasProvedorPagamento.pagaEm} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) order by ${cobrancasProvedorPagamento.criadoEm}, ${cobrancasProvedorPagamento.id}) from ${cobrancasProvedorPagamento} where ${cobrancasProvedorPagamento.pedidoId} = ${pedidoId} and ${cobrancasProvedorPagamento.pagamentoExcedente}), '[]'::json) else '[]'::json end`;

/** Escolha a gravar em SNAPSHOT (nome do grupo, nome da opção e acréscimo do momento da compra). */
export interface EscolhaParaGravar {
  // Referência auxiliar: se a opção for apagada depois, o snapshot continua legível.
  opcaoId: string;
  grupoNome: string;
  opcaoNome: string;
  precoAdicionalCentavos: number;
  posicao: number;
}

export interface ItemParaGravar {
  produtoId: string;
  nomeProduto: string;
  // Já inclui os acréscimos das opções escolhidas (calculado pelo servidor, nunca pelo cliente).
  precoUnitarioCentavos: number;
  quantidade: number;
  subtotalCentavos: number;
  // Vazio = produto comum, sem personalização.
  escolhas: EscolhaParaGravar[];
  // Instrução de preparo desta linha; null = sem observação.
  observacao: string | null;
}

export class ErroPedidoDuplicado extends Error {
  constructor() {
    super("Já existe pedido para esta tentativa (idCliente).");
  }
}

function ehViolacaoIdempotencia(erro: unknown): boolean {
  for (const candidato of [erro, erro instanceof Error ? erro.cause : undefined]) {
    if (
      typeof candidato === "object" &&
      candidato !== null &&
      "code" in candidato &&
      candidato.code === "23505" &&
      "constraint" in candidato &&
      candidato.constraint === "pedidos_id_cliente_por_identidade_unico"
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Criação ATÔMICA: pedido + itens (com snapshot) + mensagem de card na conversa, tudo numa transação.
 * COMPRA RÁPIDA (`origem: "compra_rapida"`): sem conversa e, portanto, sem card — o resto é igual
 * (número na empresa, snapshot, histórico inicial e idempotência).
 * Falhou qualquer parte, nada existe. Preços, subtotais e total vêm de quem chama, já recalculados a
 * partir do banco; o próprio PostgreSQL ainda confere subtotal, troco por forma de pagamento e empresa
 * do item. `idCliente` é único por identidade cliente: confirmar duas vezes não cria dois pedidos.
 */
export async function inserirPedidoComItens(
  banco: Banco,
  dados: {
    empresaId: string;
    clienteIdentidadeId: string;
    // Ausente = "conversa" (o pedido de sempre, que exige a conversa).
    origem?: OrigemPedido;
    conversaId: string | null;
    formaPagamentoNaEntrega: FormaPagamentoEntrega;
    trocoParaCentavos: number | null;
    // Valores já resolvidos pelo servidor (itens e zona lidos do banco): total = subtotal + frete final.
    subtotalCentavos: number;
    freteOriginalCentavos: number;
    descontoFreteCentavos: number;
    freteFinalCentavos: number;
    zonaEntregaId: string | null;
    zonaEntregaNome: string | null;
    totalCentavos: number;
    idCliente: string;
    itens: ItemParaGravar[];
    // ENTREGA: snapshot do endereço + ponto confirmado, já lido do banco por quem chama. RETIRADA: null
    // (não há destino; o banco recusa destino em pedido de retirada).
    modalidade: ModalidadePedido;
    destino: Omit<DestinoRegistro, "pedidoId"> | null;
    operadorUsuarioId: string;
  },
): Promise<{ pedidoId: string; mensagemId: string | null }> {
  try {
    return await banco.transaction(async (transacao) => {
      /*
       * NÚMERO DO PEDIDO NA EMPRESA. A trava é por EMPRESA e dura só esta transação: dois pedidos
       * simultâneos da mesma empresa são serializados aqui (um espera o outro), enquanto empresas
       * diferentes seguem em paralelo. Sem ela, dois `max+1` concorrentes leriam o mesmo valor.
       * O índice único (empresa_id, numero) é a garantia final, caso alguém insira por fora daqui.
       */
      await transacao.execute(sql`select pg_advisory_xact_lock(hashtextextended(${dados.empresaId}, 0))`);
      const [ultimo] = await transacao
        .select({ numero: sql<number>`coalesce(max(${pedidos.numero}), 0)` })
        .from(pedidos)
        .where(eq(pedidos.empresaId, dados.empresaId));

      const [pedido] = await transacao
        .insert(pedidos)
        .values({
          numero: (ultimo?.numero ?? 0) + 1,
          empresaId: dados.empresaId,
          clienteIdentidadeId: dados.clienteIdentidadeId,
          origem: dados.origem ?? "conversa",
          modalidade: dados.modalidade,
          conversaId: dados.conversaId,
          formaPagamentoNaEntrega: dados.formaPagamentoNaEntrega,
          trocoParaCentavos: dados.trocoParaCentavos,
          // Snapshot financeiro: mudar o frete da zona (ou apagá-la) depois não altera este pedido.
          subtotalCentavos: dados.subtotalCentavos,
          freteOriginalCentavos: dados.freteOriginalCentavos,
          descontoFreteCentavos: dados.descontoFreteCentavos,
          freteFinalCentavos: dados.freteFinalCentavos,
          zonaEntregaId: dados.zonaEntregaId,
          zonaEntregaNome: dados.zonaEntregaNome,
          totalCentavos: dados.totalCentavos,
          idCliente: dados.idCliente,
        })
        .returning({ id: pedidos.id });
      if (!pedido) throw new Error("Inserção de pedido não retornou registro.");

      /*
       * Itens + escolhas na MESMA transação do pedido: um item personalizado nunca existe sem a
       * montagem que o cliente escolheu. O id de cada item é gerado AQUI, para ligar item e escolhas
       * sem depender da ordem em que o INSERT devolve as linhas.
       */
      const itens = dados.itens.map(({ escolhas, ...item }) => ({
        linha: { ...item, id: randomUUID(), pedidoId: pedido.id, empresaId: dados.empresaId },
        escolhas,
      }));
      await transacao.insert(itensPedido).values(itens.map(({ linha }) => linha));

      const escolhas = itens.flatMap(({ linha, escolhas: doItem }) => doItem.map((escolha) => ({ ...escolha, itemPedidoId: linha.id })));
      if (escolhas.length > 0) await transacao.insert(escolhasItemPedido).values(escolhas);

      // Destino: snapshot do endereço e do ponto confirmado (não depende do endereço salvo depois).
      if (dados.destino) await transacao.insert(destinosPedido).values({ ...dados.destino, pedidoId: pedido.id });

      // Primeiro evento do histórico: o pedido nasce "recebido". Sem operador — quem criou foi o cliente.
      await transacao.insert(historicoStatusPedido).values({ pedidoId: pedido.id, status: "recebido" });

      // Sem conversa (Compra Rápida) não há card: o pedido existe para o cliente pela própria página.
      if (!dados.conversaId) return { pedidoId: pedido.id, mensagemId: null };

      // Card do pedido na conversa: mensagem normal (tipo "pedido") que REFERENCIA o pedido.
      const [mensagem] = await transacao
        .insert(mensagens)
        .values({
          conversaId: dados.conversaId,
          remetenteIdentidadeId: dados.clienteIdentidadeId,
          idCliente: dados.idCliente,
          tipo: "pedido",
          conteudo: "",
          pedidoId: pedido.id,
          operadorUsuarioId: dados.operadorUsuarioId,
        })
        .returning({ id: mensagens.id });
      if (!mensagem) throw new Error("Inserção do card do pedido não retornou registro.");

      return { pedidoId: pedido.id, mensagemId: mensagem.id };
    });
  } catch (erro) {
    if (ehViolacaoIdempotencia(erro)) throw new ErroPedidoDuplicado();
    throw erro;
  }
}

const colunasItem = {
  id: itensPedido.id,
  produtoId: itensPedido.produtoId,
  nomeProduto: itensPedido.nomeProduto,
  precoUnitarioCentavos: itensPedido.precoUnitarioCentavos,
  quantidade: itensPedido.quantidade,
  subtotalCentavos: itensPedido.subtotalCentavos,
  observacao: itensPedido.observacao,
};

/** Escolhas de TODOS os itens do pedido em uma consulta (sem N+1), na ordem em que foram montadas. */
async function escolhasPorItem(banco: Banco, itemIds: string[]): Promise<Map<string, EscolhaItemPedido[]>> {
  const porItem = new Map<string, EscolhaItemPedido[]>();
  if (itemIds.length === 0) return porItem;

  const linhas = await banco
    .select({
      itemPedidoId: escolhasItemPedido.itemPedidoId,
      grupoNome: escolhasItemPedido.grupoNome,
      opcaoNome: escolhasItemPedido.opcaoNome,
      precoAdicionalCentavos: escolhasItemPedido.precoAdicionalCentavos,
    })
    .from(escolhasItemPedido)
    .where(inArray(escolhasItemPedido.itemPedidoId, itemIds))
    .orderBy(asc(escolhasItemPedido.itemPedidoId), asc(escolhasItemPedido.posicao), asc(escolhasItemPedido.id));

  for (const { itemPedidoId, ...escolha } of linhas) {
    porItem.set(itemPedidoId, [...(porItem.get(itemPedidoId) ?? []), escolha]);
  }
  return porItem;
}

function serializarDestino(destino: DestinoRegistro): DestinoPedido {
  return {
    enderecoId: destino.enderecoId,
    cep: destino.cep,
    logradouro: destino.logradouro,
    numero: destino.numero,
    complemento: destino.complemento,
    bairro: destino.bairro,
    cidade: destino.cidade,
    uf: destino.uf as Uf,
    pontoReferencia: destino.pontoReferencia,
    latitude: destino.latitude,
    longitude: destino.longitude,
    localizacaoConfirmadaEm: destino.localizacaoConfirmadaEm.toISOString(),
  };
}

const colunasEvento = {
  id: historicoStatusPedido.id,
  status: historicoStatusPedido.status,
  ocorridoEm: historicoStatusPedido.ocorridoEm,
  motivo: historicoStatusPedido.motivo,
};

// Auditoria (operador_usuario_id) fica fora de propósito: para o cliente quem opera é a EMPRESA.
export async function listarHistoricoPedido(banco: Banco, pedidoId: string): Promise<EventoStatusPedido[]> {
  const eventos = await banco.select(colunasEvento).from(historicoStatusPedido).where(eq(historicoStatusPedido.pedidoId, pedidoId)).orderBy(asc(historicoStatusPedido.id));
  return eventos.map((evento) => ({ ...evento, ocorridoEm: evento.ocorridoEm.toISOString() }));
}

async function montarPedido(banco: Banco, pedido: PedidoRegistro | undefined): Promise<PedidoComItensRegistro | null> {
  if (!pedido) return null;
  const linhasItens = await banco.select(colunasItem).from(itensPedido).where(eq(itensPedido.pedidoId, pedido.id)).orderBy(asc(itensPedido.nomeProduto), asc(itensPedido.id));
  const escolhas = await escolhasPorItem(
    banco,
    linhasItens.map((item) => item.id),
  );
  const itens: ItemPedido[] = linhasItens.map((item) => ({ ...item, escolhas: escolhas.get(item.id) ?? [] }));
  const [cliente] = await banco
    .select({ identidadeId: identidades.id, tipo: identidades.tipo, nomeExibicao: identidades.nomeExibicao, nomeUsuario: identidades.nomeUsuario })
    .from(identidades)
    .where(eq(identidades.id, pedido.clienteIdentidadeId))
    .limit(1);
  if (!cliente) throw new Error("Pedido sem identidade de cliente.");
  const [destino] = await banco.select().from(destinosPedido).where(eq(destinosPedido.pedidoId, pedido.id)).limit(1);
  const [automatica] =
    pedido.origem === "compra_rapida" ? await banco.select({ viva: temCobrancaAutomaticaViva, provedor: provedorQueCobrou, excedentes: pagamentosExcedentesDoPedido }).from(pedidos).where(eq(pedidos.id, pedido.id)).limit(1) : [];
  return {
    confirmacaoAutomatica: automatica?.viva === true,
    provedorPagamento: automatica?.provedor ?? null,
    pagamentosExcedentes: automatica?.excedentes ?? [],
    pedido,
    itens,
    cliente,
    destino: destino ? serializarDestino(destino) : null,
    historico: await listarHistoricoPedido(banco, pedido.id),
  };
}

export async function buscarPedido(banco: Banco, pedidoId: string): Promise<PedidoComItensRegistro | null> {
  const [pedido] = await banco.select().from(pedidos).where(eq(pedidos.id, pedidoId)).limit(1);
  return montarPedido(banco, pedido);
}

// Tentativa já gravada (retry do mesmo idCliente pela mesma identidade cliente).
export async function buscarPedidoPorTentativa(banco: Banco, clienteIdentidadeId: string, idCliente: string): Promise<PedidoComItensRegistro | null> {
  const [pedido] = await banco
    .select()
    .from(pedidos)
    .where(and(eq(pedidos.clienteIdentidadeId, clienteIdentidadeId), eq(pedidos.idCliente, idCliente)))
    .limit(1);
  return montarPedido(banco, pedido);
}

// Pedido de UMA empresa: o escopo faz parte da consulta (nunca só do id enviado pelo cliente).
export async function buscarPedidoDaEmpresa(banco: Banco, empresaId: string, pedidoId: string): Promise<PedidoComItensRegistro | null> {
  const [pedido] = await banco
    .select()
    .from(pedidos)
    .where(and(eq(pedidos.id, pedidoId), eq(pedidos.empresaId, empresaId)))
    .limit(1);
  return montarPedido(banco, pedido);
}

export interface PedidoDaEmpresaRegistro {
  modalidade: ModalidadePedido;
  origem: OrigemPedido;
  pagamentoConfirmadoEm: Date | null;
  simulado: boolean;
  confirmacaoAutomatica: boolean;
  provedorPagamento: IdProvedorPagamento | null;
  pagamentosExcedentes: PagamentoExcedente[];
  id: string;
  numero: number;
  status: StatusPedido;
  cliente: ClientePublico;
  conversaId: string | null;
  quantidadeItens: number;
  subtotalCentavos: number;
  freteFinalCentavos: number;
  zonaEntregaNome: string | null;
  totalCentavos: number;
  formaPagamentoNaEntrega: FormaPagamentoEntrega;
  trocoParaCentavos: number | null;
  criadoEm: Date;
}

/**
 * Lista operacional da empresa: mais recentes primeiro, ordem determinística pelo id (UUIDv7) e
 * paginação por cursor — nunca "todos os pedidos". A quantidade de itens vem agregada (sem N+1).
 */
export async function listarPedidosDaEmpresa(
  banco: Banco,
  empresaId: string,
  opcoes: { status: readonly StatusPedido[]; limite: number; antesDe?: string | undefined; intervalo?: IntervaloDePedidos | undefined; incluirCompraRapida?: boolean | undefined },
): Promise<PedidoDaEmpresaRegistro[]> {
  const filtros = [eq(pedidos.empresaId, empresaId), ...filtrosDoIntervalo(opcoes.intervalo), ...filtroDaOrigem(opcoes.incluirCompraRapida)];
  if (opcoes.status.length > 0) filtros.push(inArray(pedidos.status, [...opcoes.status]));
  if (opcoes.antesDe) filtros.push(lt(pedidos.id, opcoes.antesDe));

  return banco
    .select({
      id: pedidos.id,
      numero: pedidos.numero,
      status: pedidos.status,
      modalidade: pedidos.modalidade,
      origem: pedidos.origem,
      pagamentoConfirmadoEm: pedidos.pagamentoConfirmadoEm,
      simulado: pedidos.simulado,
      confirmacaoAutomatica: temCobrancaAutomaticaViva,
      provedorPagamento: provedorQueCobrou,
      pagamentosExcedentes: pagamentosExcedentesDoPedido,
      conversaId: pedidos.conversaId,
      subtotalCentavos: pedidos.subtotalCentavos,
      freteFinalCentavos: pedidos.freteFinalCentavos,
      zonaEntregaNome: pedidos.zonaEntregaNome,
      totalCentavos: pedidos.totalCentavos,
      formaPagamentoNaEntrega: pedidos.formaPagamentoNaEntrega,
      trocoParaCentavos: pedidos.trocoParaCentavos,
      criadoEm: pedidos.criadoEm,
      quantidadeItens: sql<number>`(select count(*)::int from ${itensPedido} where ${itensPedido.pedidoId} = ${pedidos.id})`,
      cliente: {
        identidadeId: identidades.id,
        tipo: identidades.tipo,
        nomeExibicao: identidades.nomeExibicao,
        nomeUsuario: identidades.nomeUsuario,
      },
    })
    .from(pedidos)
    .innerJoin(identidades, eq(identidades.id, pedidos.clienteIdentidadeId))
    .where(and(...filtros))
    .orderBy(desc(pedidos.id))
    .limit(opcoes.limite);
}

/** Fuso da empresa (IANA): é nele que "hoje", "esta semana" e "este mês" da lista são contados. */
export async function buscarFusoDaEmpresa(banco: Banco, empresaId: string): Promise<string | null> {
  const [linha] = await banco.select({ fusoHorario: empresas.fusoHorario }).from(empresas).where(eq(empresas.id, empresaId)).limit(1);
  return linha?.fusoHorario ?? null;
}

// Sem o pedido explícito do cliente, só os pedidos da conversa (o APK em uso não conhece a Compra Rápida).
function filtroDaOrigem(incluirCompraRapida: boolean | undefined) {
  return incluirCompraRapida ? [] : [eq(pedidos.origem, "conversa")];
}

/** Período pela CRIAÇÃO do pedido: `de ≤ criado_em < ate` (limite ausente = sem limite daquele lado). */
function filtrosDoIntervalo(intervalo: IntervaloDePedidos | undefined) {
  return [...(intervalo?.de ? [gte(pedidos.criadoEm, intervalo.de)] : []), ...(intervalo?.ate ? [lt(pedidos.criadoEm, intervalo.ate)] : [])];
}

/**
 * Quantos pedidos a empresa tem em cada STATUS no período — uma consulta agrupada, independente da
 * página e do filtro de status que a tela está mostrando.
 */
export async function contarPedidosDaEmpresaPorStatus(
  banco: Banco,
  empresaId: string,
  intervalo?: IntervaloDePedidos,
  incluirCompraRapida?: boolean,
): Promise<Partial<Record<StatusPedido, number>>> {
  const linhas = await banco
    .select({ status: pedidos.status, total: sql<number>`count(*)::int` })
    .from(pedidos)
    .where(and(eq(pedidos.empresaId, empresaId), ...filtrosDoIntervalo(intervalo), ...filtroDaOrigem(incluirCompraRapida)))
    .groupBy(pedidos.status);
  return Object.fromEntries(linhas.map((linha) => [linha.status, linha.total]));
}

export type ResultadoAlteracaoStatus = { tipo: "alterado"; pedido: PedidoRegistro } | { tipo: "status-mudou"; statusAtual: StatusPedido | null };

/**
 * Mudança de status ATÔMICA e protegida contra concorrência: o UPDATE só acontece se o status no
 * banco ainda for `statusEsperado` (dois operadores simultâneos → um vence, o outro é recusado).
 * Status atual e histórico mudam na mesma transação: nunca divergem.
 */
export async function alterarStatusPedido(
  banco: Banco,
  dados: {
    pedidoId: string;
    empresaId: string;
    statusEsperado: StatusPedido;
    novoStatus: StatusPedido;
    motivo: string | null;
    operadorUsuarioId: string;
    // Compra Rápida entregue: só com o pagamento JÁ confirmado no banco (sem janela entre conferir e gravar).
    exigirPagamentoConfirmado?: boolean;
    /*
     * Cancelar pedido da Compra Rápida AINDA NÃO PAGO: só sem pagamento confirmado e sem cobrança de provedor
     * viva (criando/pendente/paga) no momento do UPDATE — a mesma guarda do cancelamento pelo cliente. Uma
     * cobrança criada ou paga entre o encerramento no provedor e esta gravação impede o cancelamento.
     */
    exigirSemPagamentoNemCobrancaViva?: boolean;
  },
): Promise<ResultadoAlteracaoStatus> {
  return banco.transaction(async (transacao) => {
    const [atualizado] = await transacao
      .update(pedidos)
      .set({ status: dados.novoStatus, motivoCancelamento: dados.motivo })
      .where(
        and(
          eq(pedidos.id, dados.pedidoId),
          eq(pedidos.empresaId, dados.empresaId),
          eq(pedidos.status, dados.statusEsperado),
          ...(dados.exigirPagamentoConfirmado ? [isNotNull(pedidos.pagamentoConfirmadoEm)] : []),
          ...(dados.exigirSemPagamentoNemCobrancaViva ? [isNull(pedidos.pagamentoConfirmadoEm), sql`not ${temCobrancaAutomaticaViva}`] : []),
        ),
      )
      .returning();

    if (!atualizado) {
      const [atual] = await transacao
        .select({ status: pedidos.status })
        .from(pedidos)
        .where(and(eq(pedidos.id, dados.pedidoId), eq(pedidos.empresaId, dados.empresaId)))
        .limit(1);
      return { tipo: "status-mudou", statusAtual: atual?.status ?? null };
    }

    await transacao.insert(historicoStatusPedido).values({
      pedidoId: dados.pedidoId,
      status: dados.novoStatus,
      motivo: dados.motivo,
      operadorUsuarioId: dados.operadorUsuarioId,
    });

    return { tipo: "alterado", pedido: atualizado };
  });
}

export type { StatusPedido };
