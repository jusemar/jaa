import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Banco } from "@jaa/banco";
import { agendas, empresas, itensSnapshotFinanceiro, snapshotsFinanceirosAtendimento, verifications, vinculosProfissionais } from "@jaa/banco/schema";
import {
  FUSO_HORARIO_PADRAO,
  JANELA_MAXIMA_DEMONSTRATIVO_DIAS,
  limitesDaRemuneracao,
  pagavelDoVinculo,
  consultaDemonstrativoSchema,
  consultaLancamentosSchema,
  dataLocalDoInstante,
  efeitoDoAcerto,
  formatarCentavos,
  efeitoDoAjuste,
  outroLadoFinanceiro,
  pagadorDoSaldo,
  periodoDeAcerto,
  registrarAcertoEntradaSchema,
  registrarAjusteDeRemuneracaoEntradaSchema,
  registrarAjusteEntradaSchema,
  registrarEstornoEntradaSchema,
  saldoDoPontoDeVista,
  solicitarCorrecaoEntradaSchema,
  somarDias,
  type CodigoErroApi,
  type ContaDoVinculo,
  type DemonstrativoFinanceiro,
  type LadoFinanceiro,
  type LancamentoFinanceiro,
  type ListaLancamentos,
  type ListaPedidosCorrecao,
  type PendenciasPagaveis,
  type PedidoCorrecao,
  type RegraComissao,
  type SnapshotFinanceiro,
  type TotaisFinanceiros,
} from "@jaa/contratos";
import { and, asc, eq, gt, inArray, like, lt, type SQL } from "drizzle-orm";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import { autorizarEmpresa } from "../../empresas/lib/autorizacao-empresas.js";
import { buscarVinculoDoLado, identidadeDaEmpresa, listarPropostasDosVinculos, listarVinculosDaEmpresa, listarVinculosDoProfissional, regraDasColunas, travarVinculo, type VinculoComPartes } from "../../equipe/repositorios/repositorio-vinculos.js";
import { inserirNotificacaoVinculo, type NotificacaoRegistro } from "../../notificacoes/repositorios/repositorio-notificacoes.js";
import { restricaoViolada } from "../../profissionais/repositorios/repositorio-oferta-profissional.js";
import { gerarPdfDemonstrativo } from "../lib/pdf-demonstrativo.js";
import {
  ajustadoNoLancamento,
  remuneracaoDaConta,
  pagoAoProfissional,
  remuneracaoAntesDosAjustes,
  buscarLancamentoDoVinculo,
  inserirLancamento,
  inserirPedidoCorrecao,
  limiteDoAjusteSolto,
  efeitosEmOrdem,
  lancamentoPorTentativa,
  lerItensDoSnapshot,
  lerSnapshots,
  listarLancamentos,
  listarPedidosPendentes,
  pedidoDoVinculo,
  pedidoPorTentativa,
  responderPedidoCorrecao,
  saldoDoVinculo,
  totaisPorVinculo,
  type LancamentoRegistro,
  type PedidoCorrecaoRegistro,
  type TotaisBrutos,
  type Transacao,
} from "../repositorios/repositorio-financeiro.js";

/*
 * A CONTA DO VÍNCULO: uma visão contínua das obrigações entre as partes. Nada fecha, nada congela e nada bloqueia a
 * agenda: período é só filtro e referência. Sempre de UM lado (a rota e a sessão dizem qual), e sempre 404 para o resto.
 *
 * Quem pode corrigir o quê, sem deixar ninguém reduzir a própria dívida sozinho:
 * - ACERTO: qualquer lado registra (foi combinado fora do Jaaa). Quem paga é quem deve no saldo; não passa do saldo;
 * - correção que PIORA a posição de quem registra (abrir mão, reconhecer dívida): vale na hora;
 * - correção que FAVORECE quem registra: é um PEDIDO, e só vira lançamento com o aceite do outro lado;
 * - única exceção: CONTESTAR um acerto que o OUTRO lado registrou vale na hora, senão um acerto falso seria definitivo;
 * - tudo por lançamento novo, com motivo e autoria; o outro lado é avisado e nada antigo é reescrito.
 * O banco confere a regra de novo no commit (`lancamentos_financeiros_sem_favorecer_o_autor`).
 */

export type ContextoFinanceiro = { lado: "empresa"; usuarioId: string; identidadeId: string; empresaId: string } | { lado: "profissional"; usuarioId: string; identidadeId: string };

type Recusa = { tipo: "recusado"; status: number; codigo: CodigoErroApi; mensagem: string };
export type ErroFinanceiro = { tipo: "nao-encontrado" } | { tipo: "dados-invalidos"; mensagem: string } | Recusa;
export type ResultadoLancamento = { tipo: "ok"; criado: boolean; lancamento: LancamentoFinanceiro } | ErroFinanceiro;

class Interromper extends Error {
  constructor(readonly erro: ErroFinanceiro) {
    super(erro.tipo);
  }
}

const recusa = (status: number, codigo: CodigoErroApi, mensagem: string): Interromper => new Interromper({ tipo: "recusado", status, codigo, mensagem });

/*
 * Só a EMPRESA (por quem tem `gerenciar-financeiro`) registra pagamentos, ajustes, estornos e correções dos
 * profissionais vinculados; o profissional só vê o extrato e recebe os avisos. A rota já barra; aqui é a última porta.
 */
export const MENSAGEM_SO_A_EMPRESA = "Só a empresa registra pagamentos e ajustes. Você acompanha tudo pelo extrato.";
const soAEmpresa = (contexto: ContextoFinanceiro): ErroFinanceiro | null => (contexto.lado === "empresa" ? null : { tipo: "recusado", status: 403, codigo: "IDENTIDADE_NAO_AUTORIZADA", mensagem: MENSAGEM_SO_A_EMPRESA });

export type DependenciasFinanceiro = { banco: Banco; eventosMensagens: CanalEventosMensagens };

const escopoDoLado = (contexto: ContextoFinanceiro): SQL =>
  contexto.lado === "empresa" ? eq(vinculosProfissionais.empresaId, contexto.empresaId) : eq(vinculosProfissionais.profissionalIdentidadeId, contexto.identidadeId);

const ladoDaBusca = (contexto: ContextoFinanceiro) => (contexto.lado === "empresa" ? ({ lado: "empresa", empresaId: contexto.empresaId } as const) : ({ lado: "profissional", identidadeId: contexto.identidadeId } as const));

async function fusoEDonoDoLado(banco: Banco, contexto: ContextoFinanceiro): Promise<{ fuso: string; titular: string }> {
  if (contexto.lado === "empresa") {
    const [empresa] = await banco.select({ fuso: empresas.fusoHorario }).from(empresas).where(eq(empresas.id, contexto.empresaId));
    const identidade = await identidadeDaEmpresa(banco, contexto.empresaId);
    return { fuso: empresa?.fuso ?? FUSO_HORARIO_PADRAO, titular: identidade?.nomeExibicao ?? "" };
  }
  const [agenda] = await banco.select({ fuso: agendas.fusoHorario }).from(agendas).where(eq(agendas.identidadeId, contexto.identidadeId));
  const [nome] = (await listarVinculosDoProfissional(banco, contexto.identidadeId)).map((linha) => linha.profissional.nomeExibicao);
  return { fuso: agenda?.fuso ?? FUSO_HORARIO_PADRAO, titular: nome ?? "" };
}

/* ---------- Serialização ---------- */

const ZERADO: TotaisFinanceiros = {
  atendimentos: 0,
  brutoCentavos: 0,
  descontosCentavos: 0,
  cobradoCentavos: 0,
  comissaoCentavos: 0,
  liquidoProfissionalCentavos: 0,
  recebidoEmpresaCentavos: 0,
  recebidoProfissionalCentavos: 0,
  acertadoCentavos: 0,
  ajustesCentavos: 0,
  aReceberCentavos: 0,
  aPagarCentavos: 0,
  saldoTotal: { aReceberCentavos: 0, aPagarCentavos: 0 },
};

function totaisDoVinculo(lado: LadoFinanceiro, brutos: TotaisBrutos | undefined): TotaisFinanceiros {
  if (!brutos) return ZERADO;
  const noPeriodo = saldoDoPontoDeVista(lado, brutos.saldoPeriodo);
  const noTotal = saldoDoPontoDeVista(lado, brutos.saldoTotal);
  return {
    atendimentos: brutos.atendimentos,
    brutoCentavos: brutos.bruto,
    descontosCentavos: brutos.desconto,
    cobradoCentavos: brutos.cobrado,
    comissaoCentavos: brutos.comissao,
    liquidoProfissionalCentavos: brutos.profissional,
    recebidoEmpresaCentavos: brutos.recebidoEmpresa,
    recebidoProfissionalCentavos: brutos.recebidoProfissional,
    acertadoCentavos: brutos.acertado,
    ajustesCentavos: saldoDoPontoDeVista(lado, brutos.ajustes) + 0,
    aReceberCentavos: Math.max(noPeriodo, 0),
    aPagarCentavos: Math.max(-noPeriodo, 0),
    saldoTotal: { aReceberCentavos: Math.max(noTotal, 0), aPagarCentavos: Math.max(-noTotal, 0) },
  };
}

function somarTotais(todos: readonly TotaisFinanceiros[]): TotaisFinanceiros {
  return todos.reduce<TotaisFinanceiros>(
    (soma, item) => ({
      atendimentos: soma.atendimentos + item.atendimentos,
      brutoCentavos: soma.brutoCentavos + item.brutoCentavos,
      descontosCentavos: soma.descontosCentavos + item.descontosCentavos,
      cobradoCentavos: soma.cobradoCentavos + item.cobradoCentavos,
      comissaoCentavos: soma.comissaoCentavos + item.comissaoCentavos,
      liquidoProfissionalCentavos: soma.liquidoProfissionalCentavos + item.liquidoProfissionalCentavos,
      recebidoEmpresaCentavos: soma.recebidoEmpresaCentavos + item.recebidoEmpresaCentavos,
      recebidoProfissionalCentavos: soma.recebidoProfissionalCentavos + item.recebidoProfissionalCentavos,
      acertadoCentavos: soma.acertadoCentavos + item.acertadoCentavos,
      ajustesCentavos: soma.ajustesCentavos + item.ajustesCentavos,
      aReceberCentavos: soma.aReceberCentavos + item.aReceberCentavos,
      aPagarCentavos: soma.aPagarCentavos + item.aPagarCentavos,
      saldoTotal: { aReceberCentavos: soma.saldoTotal.aReceberCentavos + item.saldoTotal.aReceberCentavos, aPagarCentavos: soma.saldoTotal.aPagarCentavos + item.saldoTotal.aPagarCentavos },
    }),
    ZERADO,
  );
}

type SnapshotLido = Awaited<ReturnType<typeof lerSnapshots>>[number];
type ItemLido = Awaited<ReturnType<typeof lerItensDoSnapshot>>[number];

const regraDoItem = (item: ItemLido): RegraComissao => regraDasColunas(item.regraTipo, item.regraPercentualBp, item.regraFixaCentavos);

function serializarSnapshot({ snapshot, versao, desconto }: SnapshotLido, itens: readonly ItemLido[]): SnapshotFinanceiro {
  return {
    id: snapshot.id,
    agendamentoId: snapshot.agendamentoId,
    vinculoId: snapshot.vinculoId,
    versaoCondicoes: versao,
    clienteNome: snapshot.clienteNome,
    profissionalNome: snapshot.profissionalNome,
    empresaNome: snapshot.empresaNome,
    recebedor: snapshot.recebedor,
    formaPagamento: snapshot.formaPagamento,
    brutoCentavos: snapshot.brutoCentavos,
    descontoCentavos: snapshot.descontoCentavos,
    cobradoCentavos: snapshot.cobradoCentavos,
    comissaoCentavos: snapshot.comissaoCentavos,
    profissionalCentavos: snapshot.profissionalCentavos,
    desconto: desconto ? { por: desconto.por, aprovadoPor: desconto.aprovadoPor, em: new Date(desconto.em).toISOString(), motivo: desconto.motivo } : null,
    concluidoEm: snapshot.concluidoEm.toISOString(),
    concluidoPor: snapshot.concluidoPorLado,
    itens: itens.map((item) => ({
      tipo: item.tipo,
      nome: item.nome,
      precoCentavos: item.precoCentavos,
      descontoCentavos: item.descontoCentavos,
      cobradoCentavos: item.cobradoCentavos,
      regra: regraDoItem(item),
      regraOrigem: item.regraOrigem,
      comissaoCentavos: item.comissaoCentavos,
    })),
  };
}

const perdeComAReversao = (lado: LadoFinanceiro, efeito: number) => saldoDoPontoDeVista(lado, -efeito) < 0;

/*
 * `ajustado` é a soma COM SINAL do que foi ligado ao lançamento (estornos e ajustes): quanto ainda dá para desfazer é
 * o original mais isso, no sentido do original. Para o APK em uso, "estornado" é só a parte desfeita.
 */
const restanteParaDesfazer = (lancamento: LancamentoRegistro, ajustado: number) => Math.abs(lancamento.efeitoCentavos) + Math.sign(lancamento.efeitoCentavos) * ajustado;
const desfeito = (lancamento: LancamentoRegistro, ajustado: number) => Math.max(0, -Math.sign(lancamento.efeitoCentavos) * ajustado);

/** Ainda há o que estornar neste lançamento? */
const estornavel = (lancamento: LancamentoRegistro, ajustado: number) => lancamento.tipo !== "estorno" && lancamento.efeitoCentavos !== 0 && restanteParaDesfazer(lancamento, ajustado) > 0;

/** Vale na hora: quem estorna perde com isso, ou está contestando um acerto registrado pelo outro lado. */
const estornoDireto = (lado: LadoFinanceiro, lancamento: LancamentoRegistro) => perdeComAReversao(lado, lancamento.efeitoCentavos) || (lancamento.tipo === "acerto" && lancamento.autorLado !== lado);

const podeEstornar = (lado: LadoFinanceiro, lancamento: LancamentoRegistro, ajustado: number) => lado === "empresa" && estornavel(lancamento, ajustado) && estornoDireto(lado, lancamento);
const podePedirEstorno = (lado: LadoFinanceiro, lancamento: LancamentoRegistro, ajustado: number) => lado === "empresa" && estornavel(lancamento, ajustado) && !estornoDireto(lado, lancamento);

async function lancamentosSerializados(banco: Banco | Transacao, contexto: ContextoFinanceiro, lista: Awaited<ReturnType<typeof listarLancamentos>>, nomes: ReadonlyMap<string, string>): Promise<LancamentoFinanceiro[]> {
  const { linhas, estornos, snapshots, itens } = lista;
  // Ajuste de remuneração: o atendimento corrigido, com a divisão vigente ANTES do ajuste (o "anterior" do accordion).
  const antes = await remuneracaoAntesDosAjustes(banco, linhas.map((linha) => linha.lancamento));
  const snapshotIds = [...new Set([...antes.values()].map((item) => item.snapshotId))];
  const [snapshotsDosAjustes, itensDosAjustes] = snapshotIds.length === 0 ? [[], []] : await Promise.all([lerSnapshots(banco, inArray(snapshotsFinanceirosAtendimento.id, snapshotIds)), banco.select().from(itensSnapshotFinanceiro).where(inArray(itensSnapshotFinanceiro.snapshotId, snapshotIds)).orderBy(asc(itensSnapshotFinanceiro.id))]);
  const atendimentoAntes = (id: string): SnapshotFinanceiro | null => {
    const vigente = antes.get(id);
    const snapshot = vigente ? snapshotsDosAjustes.find((item) => item.snapshot.id === vigente.snapshotId) : undefined;
    if (!vigente || !snapshot) return null;
    const original = serializarSnapshot(snapshot, itensDosAjustes.filter((item) => item.snapshotId === vigente.snapshotId));
    return { ...original, profissionalCentavos: vigente.remuneracaoAntesCentavos, comissaoCentavos: original.cobradoCentavos - vigente.remuneracaoAntesCentavos };
  };
  return linhas.map(({ lancamento, originalTipo, originalPagador, aceitoPor, aceitoEm }) => {
    const remuneracao = lancamento.ajusteRemuneracaoCentavos;
    if (remuneracao !== 0) {
      // Pagamento (+) ou devolução (−) por fora: efeito zero no saldo; o valor e quem pagou dizem o que foi.
      return {
        id: lancamento.id,
        vinculoId: lancamento.vinculoId,
        tipo: lancamento.tipo,
        valorCentavos: Math.abs(remuneracao),
        aFavorDe: remuneracao > 0 ? "profissional" : "empresa",
        efeitoParaMimCentavos: 0,
        data: lancamento.referencia,
        em: lancamento.criadoEm.toISOString(),
        autor: lancamento.autorLado,
        outraParteNome: nomes.get(lancamento.vinculoId) ?? "",
        motivo: lancamento.motivo,
        observacao: lancamento.observacao,
        forma: null,
        pagador: remuneracao > 0 ? "empresa" : "profissional",
        originalId: lancamento.originalId,
        originalTipo,
        estornadoCentavos: 0,
        podeEstornar: false,
        podePedirEstorno: false,
        aceitoPor,
        aceitoEm: aceitoEm?.toISOString() ?? null,
        atendimento: atendimentoAntes(lancamento.id),
      };
    }
    const ligados = estornos.find((item) => item.originalId === lancamento.id);
    // `ajustado` limita o que ainda dá para estornar; "estornado" (APK) é só o que foi desfeito por correção de saldo.
    const ajustado = Number(ligados?.total ?? 0);
    const corrigido = Number(ligados?.efeitos ?? 0);
    const snapshot = lancamento.snapshotId ? snapshots.find((item) => item.snapshot.id === lancamento.snapshotId) : undefined;
    const efeito = lancamento.efeitoCentavos;
    return {
      id: lancamento.id,
      vinculoId: lancamento.vinculoId,
      tipo: lancamento.tipo,
      valorCentavos: Math.abs(efeito),
      aFavorDe: efeito === 0 ? null : efeito > 0 ? "profissional" : "empresa",
      efeitoParaMimCentavos: saldoDoPontoDeVista(contexto.lado, efeito) + 0,
      data: lancamento.referencia,
      em: lancamento.criadoEm.toISOString(),
      autor: lancamento.autorLado,
      outraParteNome: nomes.get(lancamento.vinculoId) ?? "",
      motivo: lancamento.motivo,
      observacao: lancamento.observacao,
      forma: lancamento.forma,
      // Na correção de um pagamento, quem pagou o original (é o que dá nome à linha: "Ajuste de pagamento a X").
      pagador: lancamento.pagador ?? (originalTipo === "acerto" ? originalPagador : null),
      originalId: lancamento.originalId,
      originalTipo,
      estornadoCentavos: desfeito(lancamento, corrigido),
      podeEstornar: podeEstornar(contexto.lado, lancamento, ajustado),
      podePedirEstorno: podePedirEstorno(contexto.lado, lancamento, ajustado),
      aceitoPor,
      aceitoEm: aceitoEm?.toISOString() ?? null,
      atendimento: snapshot ? serializarSnapshot(snapshot, itens.filter((item) => item.snapshotId === snapshot.snapshot.id)) : null,
    };
  });
}

const nomeDaOutraParte = (contexto: ContextoFinanceiro, linha: VinculoComPartes) => (contexto.lado === "empresa" ? linha.profissional.nomeExibicao : linha.empresa.nomeExibicao);

/* ---------- Leitura ---------- */

function lerPeriodo(consulta: { de?: string | undefined; ate?: string | undefined }, hoje: string): { de: string; ate: string } | { erro: string } {
  const mes = periodoDeAcerto("mensal", hoje);
  const de = consulta.de ?? mes.de;
  const ate = consulta.ate ?? mes.ate;
  if (de > ate) return { erro: "O início precisa ser antes do fim." };
  if (somarDias(de, JANELA_MAXIMA_DEMONSTRATIVO_DIAS) < ate) return { erro: `Escolha um período de até ${JANELA_MAXIMA_DEMONSTRATIVO_DIAS} dias.` };
  return { de, ate };
}

/** Os vínculos que já valeram (negociação nunca aceita não tem conta), do lado de quem pergunta. */
async function vinculosDoLado(banco: Banco, contexto: ContextoFinanceiro) {
  const linhas = contexto.lado === "empresa" ? await listarVinculosDaEmpresa(banco, contexto.empresaId) : await listarVinculosDoProfissional(banco, contexto.identidadeId);
  return linhas.filter((linha) => linha.vinculo.ativadoEm !== null);
}

export async function demonstrativoFinanceiro(banco: Banco, contexto: ContextoFinanceiro, consulta: unknown, agora = new Date()): Promise<{ tipo: "ok"; demonstrativo: DemonstrativoFinanceiro } | ErroFinanceiro> {
  const lida = consultaDemonstrativoSchema.safeParse(consulta ?? {});
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Consulta inválida." };
  const { fuso, titular } = await fusoEDonoDoLado(banco, contexto);
  const hoje = dataLocalDoInstante(agora, fuso);
  const periodo = lerPeriodo(lida.data, hoje);
  if ("erro" in periodo) return { tipo: "dados-invalidos", mensagem: periodo.erro };
  const { vinculoId } = lida.data;
  const todos = await vinculosDoLado(banco, contexto);
  const vinculos = vinculoId ? todos.filter((linha) => linha.vinculo.id === vinculoId) : todos;
  if (vinculoId && vinculos.length === 0) return { tipo: "nao-encontrado" };
  const brutos = await totaisPorVinculo(banco, and(escopoDoLado(contexto), vinculoId ? eq(vinculosProfissionais.id, vinculoId) : undefined) ?? escopoDoLado(contexto), periodo.de, periodo.ate);
  const propostas = await listarPropostasDosVinculos(banco, vinculos.map((linha) => linha.vinculo.id));
  const contas: ContaDoVinculo[] = vinculos.map((linha) => {
    const vigente = propostas.find((item) => item.proposta.id === linha.vinculo.propostaVigenteId)?.financeiro ?? null;
    const outra = contexto.lado === "empresa" ? linha.profissional : linha.empresa;
    return {
      vinculoId: linha.vinculo.id,
      outraParteNome: outra.nomeExibicao,
      outraParteUsuario: outra.nomeUsuario,
      status: linha.vinculo.status,
      periodicidade: vigente?.periodicidade ?? null,
      comissaoPadrao: vigente?.comissao.tipo ?? null,
      condicoesCombinadas: vigente !== null,
      totais: totaisDoVinculo(contexto.lado, brutos.find((item) => item.vinculoId === linha.vinculo.id)),
    };
  });
  return {
    tipo: "ok",
    demonstrativo: { lado: contexto.lado, titular, de: periodo.de, ate: periodo.ate, hoje, fusoHorario: fuso, totais: somarTotais(contas.map((conta) => conta.totais)), vinculos: contas },
  };
}

const TAMANHO_PAGINA = 20;

async function nomesDosVinculos(banco: Banco, contexto: ContextoFinanceiro) {
  return new Map((await vinculosDoLado(banco, contexto)).map((linha) => [linha.vinculo.id, nomeDaOutraParte(contexto, linha)]));
}

export async function listarLancamentosDoLado(banco: Banco, contexto: ContextoFinanceiro, consulta: unknown, agora = new Date()): Promise<{ tipo: "ok"; lista: ListaLancamentos } | ErroFinanceiro> {
  const lida = consultaLancamentosSchema.safeParse(consulta ?? {});
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Consulta inválida." };
  const { fuso } = await fusoEDonoDoLado(banco, contexto);
  const periodo = lerPeriodo(lida.data, dataLocalDoInstante(agora, fuso));
  if ("erro" in periodo) return { tipo: "dados-invalidos", mensagem: periodo.erro };
  const { vinculoId, tipo, pagina = 0 } = lida.data;
  const escopo = and(escopoDoLado(contexto), vinculoId ? eq(vinculosProfissionais.id, vinculoId) : undefined) ?? escopoDoLado(contexto);
  const lista = await listarLancamentos(banco, escopo, periodo, tipo, TAMANHO_PAGINA + 1, pagina * TAMANHO_PAGINA);
  const itens = await lancamentosSerializados(banco, contexto, lista, await nomesDosVinculos(banco, contexto));
  return { tipo: "ok", lista: { itens: itens.slice(0, TAMANHO_PAGINA), pagina, temMais: itens.length > TAMANHO_PAGINA } };
}

/** O financeiro de UM atendimento, para quem administra (quem chama já conferiu o lado no agendamento). */
export async function snapshotDoAtendimento(banco: Banco, agendamentoId: string): Promise<SnapshotFinanceiro | null> {
  const [linha] = await lerSnapshots(banco, eq(snapshotsFinanceirosAtendimento.agendamentoId, agendamentoId));
  return linha ? serializarSnapshot(linha, await lerItensDoSnapshot(banco, linha.snapshot.id)) : null;
}

/* ---------- PDF ---------- */

const LIMITE_LANCAMENTOS_PDF = 500;

export async function pdfDoDemonstrativo(banco: Banco, contexto: ContextoFinanceiro, consulta: unknown, agora = new Date()): Promise<{ tipo: "ok"; pdf: Buffer; nome: string } | ErroFinanceiro> {
  const resultado = await demonstrativoFinanceiro(banco, contexto, consulta, agora);
  if (resultado.tipo !== "ok") return resultado;
  const { demonstrativo } = resultado;
  const vinculoId = consultaDemonstrativoSchema.parse(consulta ?? {}).vinculoId;
  const escopo = and(escopoDoLado(contexto), vinculoId ? eq(vinculosProfissionais.id, vinculoId) : undefined) ?? escopoDoLado(contexto);
  const lista = await listarLancamentos(banco, escopo, { de: demonstrativo.de, ate: demonstrativo.ate }, undefined, LIMITE_LANCAMENTOS_PDF + 1, 0);
  const itens = await lancamentosSerializados(banco, contexto, lista, await nomesDosVinculos(banco, contexto));
  const naoListados = Math.max(itens.length - LIMITE_LANCAMENTOS_PDF, 0);
  const vinculoFiltrado = vinculoId ? (demonstrativo.vinculos[0]?.outraParteNome ?? null) : null;
  const pdf = gerarPdfDemonstrativo({ demonstrativo, lancamentos: itens.slice(0, LIMITE_LANCAMENTOS_PDF), naoListados, vinculoFiltrado, agora });
  return { tipo: "ok", pdf, nome: `demonstrativo-${demonstrativo.de}-a-${demonstrativo.ate}.pdf` };
}

/*
 * LINK de curta duração para o aplicativo abrir o PDF no navegador do aparelho: o binário atual não tem módulo para
 * salvar arquivo, e o navegador do sistema não leva a sessão. Só o hash do token fica no banco; a cada abertura o
 * servidor confere de novo se aquela conta ainda pode ver aquele lado.
 */
const VALIDADE_LINK_MS = 2 * 60_000;
const PREFIXO_LINK = "demonstrativo-financeiro:";
const hashDoToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function criarLinkDoDemonstrativo(banco: Banco, contexto: ContextoFinanceiro, consulta: unknown, agora = new Date()) {
  const resultado = await demonstrativoFinanceiro(banco, contexto, consulta, agora);
  if (resultado.tipo !== "ok") return resultado;
  const token = randomBytes(32).toString("base64url");
  const expiraEm = new Date(agora.getTime() + VALIDADE_LINK_MS);
  await banco.delete(verifications).where(and(like(verifications.identifier, `${PREFIXO_LINK}%`), lt(verifications.expiresAt, agora)));
  await banco.insert(verifications).values({
    id: randomUUID(),
    identifier: `${PREFIXO_LINK}${hashDoToken(token)}`,
    value: JSON.stringify({ contexto, consulta: consultaDemonstrativoSchema.parse(consulta ?? {}) }),
    expiresAt: expiraEm,
  });
  return { tipo: "ok" as const, link: { caminho: `/publico/demonstrativos/${token}`, expiraEm: expiraEm.toISOString() } };
}

export async function pdfPeloLink(banco: Banco, token: string, agora = new Date()) {
  const [linha] = await banco.select({ value: verifications.value }).from(verifications).where(and(eq(verifications.identifier, `${PREFIXO_LINK}${hashDoToken(token)}`), gt(verifications.expiresAt, agora)));
  if (!linha) return { tipo: "nao-encontrado" as const };
  const { contexto, consulta } = JSON.parse(linha.value) as { contexto: ContextoFinanceiro; consulta: unknown };
  if (contexto.lado === "empresa" && !(await autorizarEmpresa(banco, contexto.usuarioId, contexto.empresaId, "ver-financeiro"))) return { tipo: "nao-encontrado" as const };
  return pdfDoDemonstrativo(banco, contexto, consulta, agora);
}

/* ---------- Lançamentos manuais ---------- */

async function mudarConta(
  dependencias: DependenciasFinanceiro,
  contexto: ContextoFinanceiro,
  vinculoId: string,
  idCliente: string,
  registrar: (transacao: Transacao, linha: VinculoComPartes, autor: Pick<LancamentoRegistro, "autorLado" | "autorIdentidadeId" | "operadorUsuarioId" | "idCliente" | "vinculoId">) => Promise<{ lancamento: LancamentoRegistro; nome: "acerto" | "ajuste" | "estorno"; valor: number }>,
  mesmoPedido: (existente: LancamentoRegistro) => boolean,
): Promise<ResultadoLancamento> {
  const negado = soAEmpresa(contexto);
  if (negado) return negado;
  const { banco } = dependencias;
  let aviso: NotificacaoRegistro | null = null;
  let criado = true;
  let id = "";
  try {
    await banco.transaction(async (transacao) => {
      // Lado conferido ANTES de travar: ninguém entra na fila de um vínculo que não é seu.
      const linha = await buscarVinculoDoLado(transacao, vinculoId, ladoDaBusca(contexto));
      if (!linha || linha.vinculo.ativadoEm === null) throw new Interromper({ tipo: "nao-encontrado" });
      await travarVinculo(transacao, vinculoId);
      const existente = await lancamentoPorTentativa(transacao, vinculoId, idCliente);
      if (existente) {
        if (!mesmoPedido(existente)) throw recusa(409, "ID_CLIENTE_REUTILIZADO", "Este registro já foi usado com outros dados.");
        criado = false;
        id = existente.id;
        return;
      }
      const { lancamento, nome, valor } = await registrar(transacao, linha, { vinculoId, autorLado: contexto.lado, autorIdentidadeId: contexto.identidadeId, operadorUsuarioId: contexto.usuarioId, idCliente });
      id = lancamento.id;
      const destino = outroLadoFinanceiro(contexto.lado);
      aviso = await inserirNotificacaoVinculo(transacao, {
        identidadeId: destino === "empresa" ? linha.empresa.identidadeId : linha.profissional.identidadeId,
        tipo: "vinculo_financeiro",
        vinculoId,
        chave: `lancamento:${lancamento.id}`,
        dados: { lado: destino, outraParteNome: contexto.lado === "empresa" ? linha.empresa.nomeExibicao : linha.profissional.nomeExibicao, lancamento: nome, valorCentavos: valor, ...(lancamento.forma ? { forma: lancamento.forma } : {}) },
      });
    });
  } catch (erro) {
    if (erro instanceof Interromper) return erro.erro;
    // Duas tentativas iguais ao mesmo tempo: a trava resolve, e o índice é a última barreira.
    if (restricaoViolada(erro, "23505") === "lancamentos_financeiros_id_cliente_unico") return recusa(409, "ID_CLIENTE_REUTILIZADO", "Este registro já foi feito.").erro as ErroFinanceiro;
    throw erro;
  }
  if (aviso) dependencias.eventosMensagens.publicar({ tipo: "notificacao-jaa", notificacao: aviso, destinatariosIdentidadeIds: [(aviso as NotificacaoRegistro).identidadeId] });
  const lista = await listarLancamentos(banco, escopoDoLado(contexto), null, undefined, 1, 0, id);
  const [lancamento] = await lancamentosSerializados(banco, contexto, lista, await nomesDosVinculos(banco, contexto));
  if (!lancamento) throw new Error("Lançamento não encontrado depois de gravar.");
  return { tipo: "ok", criado, lancamento };
}

export function registrarAcerto(dependencias: DependenciasFinanceiro, contexto: ContextoFinanceiro, vinculoId: string, entrada: unknown, agora = new Date()): Promise<ResultadoLancamento> {
  const lida = registrarAcertoEntradaSchema.safeParse(entrada);
  if (!lida.success) return Promise.resolve({ tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." });
  const { idCliente, valorCentavos, data, forma, observacao } = lida.data;
  return mudarConta(
    dependencias,
    contexto,
    vinculoId,
    idCliente,
    async (transacao, linha, autor) => {
      if (data > dataLocalDoInstante(agora, linha.fusoHorario)) throw new Interromper({ tipo: "dados-invalidos", mensagem: "A data do acerto não pode ser no futuro." });
      const saldo = await saldoDoVinculo(transacao, vinculoId);
      if (saldo === 0) throw recusa(409, "SEM_SALDO_PENDENTE", "Não há saldo pendente entre vocês.");
      if (valorCentavos > Math.abs(saldo)) throw recusa(409, "ACERTO_MAIOR_QUE_O_SALDO", "O acerto é maior que o saldo pendente. Para outro motivo, use um ajuste.");
      const lancamento = await inserirLancamento(transacao, { ...autor, tipo: "acerto", efeitoCentavos: efeitoDoAcerto(saldo, valorCentavos), referencia: data, pagador: pagadorDoSaldo(saldo), forma, observacao: observacao ?? null });
      return { lancamento, nome: "acerto", valor: valorCentavos };
    },
    (existente) => existente.tipo === "acerto" && Math.abs(existente.efeitoCentavos) === valorCentavos && existente.referencia === data && existente.forma === forma,
  );
}

/* ---------- Ajuste de remuneração ---------- */

/** Ajuste SOLTO (APK antigo): a soma dos soltos não passa do recebido de clientes no vínculo. */
async function conferirAjusteSolto(transacao: Transacao, vinculoId: string, aFavorDe: LadoFinanceiro, valorCentavos: number): Promise<void> {
  const { soltosCentavos, recebidoCentavos } = await limiteDoAjusteSolto(transacao, vinculoId);
  if (Math.abs(soltosCentavos + efeitoDoAjuste(aFavorDe, valorCentavos)) > recebidoCentavos) throw recusa(409, "AJUSTE_NAO_PERMITIDO", "O ajuste passa do valor recebido de clientes neste vínculo.");
}

/*
 * AJUSTE DE REMUNERAÇÃO DA CONTA: um pagamento (aumentar) ou uma devolução (reduzir) feito por fora entre a empresa e
 * o profissional, sem escolher atendimento. É um lançamento NOVO (os anteriores não mudam), com efeito zero no saldo:
 * a comissão acumulada cai (ou sobe) e a remuneração e o "já pago" sobem (ou caem) na mesma medida. Só a empresa
 * registra, sem confirmação; o profissional é avisado. Limites ACUMULADOS dos atendimentos recebidos pela empresa,
 * conferidos com o vínculo travado e de novo pelo banco no INSERT.
 */
export function registrarAjusteDaConta(dependencias: DependenciasFinanceiro, contexto: ContextoFinanceiro, vinculoId: string, entrada: unknown, agora = new Date()): Promise<ResultadoLancamento> {
  const lida = registrarAjusteDeRemuneracaoEntradaSchema.safeParse(entrada);
  if (!lida.success) return Promise.resolve({ tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." });
  const { idCliente, valorCentavos, sentido, motivo } = lida.data;
  const remuneracao = sentido === "aumentar" ? valorCentavos : -valorCentavos;
  return mudarConta(
    dependencias,
    contexto,
    vinculoId,
    idCliente,
    async (transacao, linha, autor) => {
      const conta = await remuneracaoDaConta(transacao, vinculoId);
      const limites = limitesDaRemuneracao({ ...conta, pagoAoProfissionalCentavos: await pagoAoProfissional(transacao, vinculoId) });
      const maximo = sentido === "aumentar" ? limites.aumentarCentavos : limites.reduzirCentavos;
      if (valorCentavos > maximo) {
        const nome = linha.profissional.nomeExibicao;
        const semValor = sentido === "aumentar" ? `Não há comissão para repassar a ${nome}.` : `${nome} não tem valor recebido para devolver.`;
        throw recusa(409, "AJUSTE_NAO_PERMITIDO", maximo <= 0 ? semValor : `O ajuste passa do limite da conta com ${nome} (até ${formatarCentavos(maximo)}).`);
      }
      const lancamento = await inserirLancamento(transacao, { ...autor, tipo: "ajuste", efeitoCentavos: 0, ajusteRemuneracaoCentavos: remuneracao, referencia: dataLocalDoInstante(agora, linha.fusoHorario), motivo });
      return { lancamento, nome: "ajuste", valor: valorCentavos };
    },
    (existente) => existente.tipo === "ajuste" && existente.originalId === null && existente.ajusteRemuneracaoCentavos === remuneracao && existente.motivo === motivo,
  );
}

/** O que dá para PAGAR em cada vínculo: a parte do saldo que vem de atendimentos e pagamentos, nunca de ajuste. */
export async function pendenciasPagaveis(banco: Banco, contexto: ContextoFinanceiro): Promise<PendenciasPagaveis> {
  const porVinculo = new Map<string, { tipo: LancamentoRegistro["tipo"]; efeitoCentavos: number }[]>();
  for (const linha of await efeitosEmOrdem(banco, escopoDoLado(contexto))) {
    const lista = porVinculo.get(linha.vinculoId) ?? [];
    lista.push(linha);
    porVinculo.set(linha.vinculoId, lista);
  }
  return {
    itens: [...porVinculo].map(([vinculoId, lancamentos]) => {
      const pagavel = saldoDoPontoDeVista(contexto.lado, pagavelDoVinculo(lancamentos).pagavelCentavos);
      return { vinculoId, aPagarCentavos: Math.max(-pagavel, 0), aReceberCentavos: Math.max(pagavel, 0) };
    }),
  };
}

export function registrarAjuste(dependencias: DependenciasFinanceiro, contexto: ContextoFinanceiro, vinculoId: string, entrada: unknown, agora = new Date()): Promise<ResultadoLancamento> {
  const lida = registrarAjusteEntradaSchema.safeParse(entrada);
  if (!lida.success) return Promise.resolve({ tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." });
  const { idCliente, valorCentavos, aFavorDe, motivo } = lida.data;
  return mudarConta(
    dependencias,
    contexto,
    vinculoId,
    idCliente,
    async (transacao, linha, autor) => {
      if (aFavorDe === contexto.lado) throw recusa(409, "AJUSTE_NAO_PERMITIDO", "Um ajuste a seu favor precisa do aceite da outra parte: faça um pedido de correção.");
      await conferirAjusteSolto(transacao, vinculoId, aFavorDe, valorCentavos);
      const lancamento = await inserirLancamento(transacao, { ...autor, tipo: "ajuste", efeitoCentavos: efeitoDoAjuste(aFavorDe, valorCentavos), referencia: dataLocalDoInstante(agora, linha.fusoHorario), motivo });
      return { lancamento, nome: "ajuste", valor: valorCentavos };
    },
    (existente) => existente.tipo === "ajuste" && existente.efeitoCentavos === efeitoDoAjuste(aFavorDe, valorCentavos) && existente.motivo === motivo && existente.originalId === null,
  );
}

export function registrarEstorno(dependencias: DependenciasFinanceiro, contexto: ContextoFinanceiro, vinculoId: string, originalId: string, entrada: unknown, agora = new Date()): Promise<ResultadoLancamento> {
  const lida = registrarEstornoEntradaSchema.safeParse(entrada);
  if (!lida.success) return Promise.resolve({ tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." });
  const { idCliente, valorCentavos, motivo } = lida.data;
  return mudarConta(
    dependencias,
    contexto,
    vinculoId,
    idCliente,
    async (transacao, linha, autor) => {
      const original = await buscarLancamentoDoVinculo(transacao, vinculoId, originalId);
      if (!original) throw recusa(404, "LANCAMENTO_NAO_ENCONTRADO", "Lançamento não encontrado.");
      const ajustado = await ajustadoNoLancamento(transacao, originalId);
      if (podePedirEstorno(contexto.lado, original, ajustado)) throw recusa(409, "AJUSTE_NAO_PERMITIDO", "Este estorno favorece você e precisa do aceite da outra parte: faça um pedido de correção.");
      if (!podeEstornar(contexto.lado, original, ajustado)) throw recusa(409, "ESTORNO_INVALIDO", "Este lançamento não pode ser estornado.");
      const restante = restanteParaDesfazer(original, ajustado);
      const valor = valorCentavos ?? restante;
      if (valor > restante) throw recusa(409, "ESTORNO_INVALIDO", "O estorno é maior que o valor que resta deste lançamento.");
      const lancamento = await inserirLancamento(transacao, { ...autor, tipo: "estorno", efeitoCentavos: original.efeitoCentavos > 0 ? -valor : valor, referencia: dataLocalDoInstante(agora, linha.fusoHorario), originalId, motivo });
      return { lancamento, nome: "estorno", valor };
    },
    (existente) => existente.tipo === "estorno" && existente.originalId === originalId && existente.motivo === motivo,
  );
}

/* ---------- Pedidos de correção ---------- */

export type ResultadoPedido = { tipo: "ok"; criado: boolean; pedido: PedidoCorrecao } | ErroFinanceiro;

function serializarPedido(contexto: ContextoFinanceiro, pedido: PedidoCorrecaoRegistro, outraParteNome: string): PedidoCorrecao {
  const pendente = pedido.situacao === "pendente";
  return {
    id: pedido.id,
    vinculoId: pedido.vinculoId,
    outraParteNome,
    tipo: pedido.tipo,
    originalId: pedido.originalId,
    valorCentavos: pedido.valorCentavos,
    motivo: pedido.motivo,
    situacao: pedido.situacao,
    por: pedido.solicitanteLado,
    em: pedido.criadoEm.toISOString(),
    // O profissional só acompanha: quem responde ou retira é a empresa.
    podeResponder: pendente && contexto.lado === "empresa" && pedido.solicitanteLado !== contexto.lado,
    podeRetirar: pendente && contexto.lado === "empresa" && pedido.solicitanteLado === contexto.lado,
  };
}

export async function listarPedidosDeCorrecao(banco: Banco, contexto: ContextoFinanceiro): Promise<ListaPedidosCorrecao> {
  const [linhas, nomes] = await Promise.all([listarPedidosPendentes(banco, escopoDoLado(contexto)), nomesDosVinculos(banco, contexto)]);
  return { itens: linhas.map(({ pedido }) => serializarPedido(contexto, pedido, nomes.get(pedido.vinculoId) ?? "")) };
}

/** Com o vínculo TRAVADO e o lado conferido; o aviso sai só depois do commit. */
async function mudarPedido(
  dependencias: DependenciasFinanceiro,
  contexto: ContextoFinanceiro,
  vinculoId: string,
  alterar: (transacao: Transacao, linha: VinculoComPartes, avisar: (correcao: "pedida" | "aceita" | "recusada", pedido: PedidoCorrecaoRegistro) => Promise<void>) => Promise<{ pedido: PedidoCorrecaoRegistro; criado: boolean }>,
): Promise<ResultadoPedido> {
  const negado = soAEmpresa(contexto);
  if (negado) return negado;
  const { banco } = dependencias;
  let aviso: NotificacaoRegistro | null = null;
  try {
    const { pedido, criado, nome } = await banco.transaction(async (transacao) => {
      const linha = await buscarVinculoDoLado(transacao, vinculoId, ladoDaBusca(contexto));
      if (!linha || linha.vinculo.ativadoEm === null) throw new Interromper({ tipo: "nao-encontrado" });
      await travarVinculo(transacao, vinculoId);
      aviso = null;
      const resultado = await alterar(transacao, linha, async (correcao, alvo) => {
        const destino = outroLadoFinanceiro(contexto.lado);
        aviso = await inserirNotificacaoVinculo(transacao, {
          identidadeId: destino === "empresa" ? linha.empresa.identidadeId : linha.profissional.identidadeId,
          tipo: "vinculo_financeiro",
          vinculoId,
          chave: `correcao:${alvo.id}:${correcao}`,
          dados: { lado: destino, outraParteNome: contexto.lado === "empresa" ? linha.empresa.nomeExibicao : linha.profissional.nomeExibicao, correcao, valorCentavos: alvo.valorCentavos },
        });
      });
      return { ...resultado, nome: nomeDaOutraParte(contexto, linha) };
    });
    const publicar = aviso as NotificacaoRegistro | null;
    if (publicar) dependencias.eventosMensagens.publicar({ tipo: "notificacao-jaa", notificacao: publicar, destinatariosIdentidadeIds: [publicar.identidadeId] });
    return { tipo: "ok", criado, pedido: serializarPedido(contexto, pedido, nome) };
  } catch (erro) {
    if (erro instanceof Interromper) return erro.erro;
    if (restricaoViolada(erro, "23505") === "pedidos_correcao_um_pendente_por_original") return recusa(409, "PEDIDO_CORRECAO_INVALIDO", "Já existe um pedido em aberto para este lançamento.").erro;
    throw erro;
  }
}

export function solicitarCorrecao(dependencias: DependenciasFinanceiro, contexto: ContextoFinanceiro, vinculoId: string, entrada: unknown): Promise<ResultadoPedido> {
  const lida = solicitarCorrecaoEntradaSchema.safeParse(entrada);
  if (!lida.success) return Promise.resolve({ tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Dados inválidos." });
  const dados = lida.data;
  return mudarPedido(dependencias, contexto, vinculoId, async (transacao, _linha, avisar) => {
    const existente = await pedidoPorTentativa(transacao, vinculoId, dados.idCliente);
    if (existente) {
      const mesmo = existente.tipo === dados.tipo && existente.motivo === dados.motivo && existente.originalId === (dados.tipo === "estorno" ? dados.originalId : null) && (dados.valorCentavos === undefined || existente.valorCentavos === dados.valorCentavos);
      if (!mesmo) throw recusa(409, "ID_CLIENTE_REUTILIZADO", "Este registro já foi usado com outros dados.");
      return { pedido: existente, criado: false };
    }
    if (await lancamentoPorTentativa(transacao, vinculoId, dados.idCliente)) throw recusa(409, "ID_CLIENTE_REUTILIZADO", "Este registro já foi usado com outros dados.");
    let valor = dados.valorCentavos ?? 0;
    if (dados.tipo === "estorno") {
      const original = await buscarLancamentoDoVinculo(transacao, vinculoId, dados.originalId);
      if (!original) throw recusa(404, "LANCAMENTO_NAO_ENCONTRADO", "Lançamento não encontrado.");
      const ajustado = await ajustadoNoLancamento(transacao, original.id);
      if (!podePedirEstorno(contexto.lado, original, ajustado)) throw recusa(409, "PEDIDO_CORRECAO_INVALIDO", podeEstornar(contexto.lado, original, ajustado) ? "Este estorno não precisa de aceite: registre direto." : "Este lançamento não pode ser estornado.");
      const restante = restanteParaDesfazer(original, ajustado);
      valor = dados.valorCentavos ?? restante;
      if (valor > restante) throw recusa(409, "ESTORNO_INVALIDO", "O estorno é maior que o valor que resta deste lançamento.");
    } else {
      // O pedido de ajuste é sempre a favor de quem pede e cabe no limite do ajuste solto.
      await conferirAjusteSolto(transacao, vinculoId, contexto.lado, valor);
    }
    const pedido = await inserirPedidoCorrecao(transacao, {
      vinculoId,
      tipo: dados.tipo,
      originalId: dados.tipo === "estorno" ? dados.originalId : null,
      valorCentavos: valor,
      motivo: dados.motivo,
      idCliente: dados.idCliente,
      solicitanteLado: contexto.lado,
      solicitanteIdentidadeId: contexto.identidadeId,
      operadorUsuarioId: contexto.usuarioId,
    });
    await avisar("pedida", pedido);
    return { pedido, criado: true };
  });
}

export function responderCorrecao(dependencias: DependenciasFinanceiro, contexto: ContextoFinanceiro, vinculoId: string, pedidoId: string, acao: "aceitar" | "recusar" | "retirar", agora = new Date()): Promise<ResultadoPedido> {
  return mudarPedido(dependencias, contexto, vinculoId, async (transacao, linha, avisar) => {
    const pedido = await pedidoDoVinculo(transacao, vinculoId, pedidoId);
    if (!pedido) throw recusa(404, "PEDIDO_CORRECAO_NAO_ENCONTRADO", "Pedido de correção não encontrado.");
    const situacaoFinal = acao === "aceitar" ? "aceito" : acao === "recusar" ? "recusado" : "retirado";
    const meu = pedido.solicitanteLado === contexto.lado;
    if (acao === "retirar" ? !meu : meu) throw recusa(409, "PEDIDO_CORRECAO_INVALIDO", acao === "retirar" ? "Só quem pediu pode retirar." : "Quem responde é a outra parte.");
    // Repetir a mesma resposta (duplo toque, retry) devolve o que já aconteceu.
    if (pedido.situacao === situacaoFinal) return { pedido, criado: false };
    if (pedido.situacao !== "pendente") throw recusa(409, "PEDIDO_CORRECAO_INVALIDO", "Este pedido já foi respondido.");
    const resposta = { respondidoEm: agora, respondidoPorLado: contexto.lado, respondidoPorIdentidadeId: contexto.identidadeId, respondidoPorUsuarioId: contexto.usuarioId };
    if (acao !== "aceitar") {
      const respondido = await responderPedidoCorrecao(transacao, pedido.id, { ...resposta, situacao: situacaoFinal, lancamentoId: null });
      if (acao === "recusar") await avisar("recusada", respondido);
      return { pedido: respondido, criado: false };
    }
    // A conta pode ter mudado desde o pedido: o estorno ainda precisa caber no que resta do original.
    let efeito = efeitoDoAjuste(pedido.solicitanteLado, pedido.valorCentavos);
    // A conta pode ter mudado desde o pedido: o limite do ajuste é conferido de novo.
    if (pedido.tipo === "ajuste") await conferirAjusteSolto(transacao, vinculoId, pedido.solicitanteLado, pedido.valorCentavos);
    if (pedido.tipo === "estorno") {
      const original = pedido.originalId ? await buscarLancamentoDoVinculo(transacao, vinculoId, pedido.originalId) : null;
      if (!original) throw recusa(404, "LANCAMENTO_NAO_ENCONTRADO", "Lançamento não encontrado.");
      if (pedido.valorCentavos > restanteParaDesfazer(original, await ajustadoNoLancamento(transacao, original.id))) throw recusa(409, "ESTORNO_INVALIDO", "Este lançamento já foi estornado depois do pedido.");
      efeito = original.efeitoCentavos > 0 ? -pedido.valorCentavos : pedido.valorCentavos;
    }
    // O autor é quem pediu; quem aceitou fica no pedido, ligado ao lançamento.
    const lancamento = await inserirLancamento(transacao, {
      vinculoId,
      tipo: pedido.tipo,
      efeitoCentavos: efeito,
      referencia: dataLocalDoInstante(agora, linha.fusoHorario),
      originalId: pedido.originalId,
      motivo: pedido.motivo,
      idCliente: pedido.idCliente,
      autorLado: pedido.solicitanteLado,
      autorIdentidadeId: pedido.solicitanteIdentidadeId,
      operadorUsuarioId: pedido.operadorUsuarioId,
    });
    const respondido = await responderPedidoCorrecao(transacao, pedido.id, { ...resposta, situacao: "aceito", lancamentoId: lancamento.id });
    await avisar("aceita", respondido);
    return { pedido: respondido, criado: false };
  });
}
