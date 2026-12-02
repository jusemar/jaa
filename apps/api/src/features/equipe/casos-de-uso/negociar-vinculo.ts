import type { Banco } from "@jaa/banco";
import {
  acoesDoVinculo,
  convidarProfissionalEntradaSchema,
  encerrarVinculoEntradaSchema,
  modelosQueOLadoPropoe,
  normalizarNomeUsuario,
  origemPermitidaNoModelo,
  podeProporModelo,
  proporCondicoesEntradaSchema,
  responderPropostaEntradaSchema,
  vinculoEmAberto,
  type CondicoesFinanceiras,
  type DetalheVinculo,
  type LadoVinculo,
  type ListaVinculos,
  type ModeloVinculo,
  type OfertaPropostaEntrada,
  type PropostaVinculo,
  type RegraComissao,
  type ServicosParaProposta,
  type TipoNotificacaoVinculo,
  type VinculoProfissional,
  RECEBEDOR_DAS_NOVAS_PROPOSTAS,
} from "@jaa/contratos";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import { autorizarEmpresa } from "../../empresas/lib/autorizacao-empresas.js";
import { fusoInicialDaIdentidade } from "../../agendas/repositorios/repositorio-agendas.js";
import { buscarIdentidadePessoalPorNomeUsuario } from "../../identidades/repositorios/repositorio-identidades.js";
import { inserirNotificacaoVinculo, type NotificacaoRegistro } from "../../notificacoes/repositorios/repositorio-notificacoes.js";
import { restricaoViolada } from "../../profissionais/repositorios/repositorio-oferta-profissional.js";
import {
  atualizarVinculo,
  buscarVinculoDoLado,
  condicoesFinanceirasDaProposta,
  garantirAgendaSemAtivar,
  identidadeDaEmpresa,
  inserirProposta,
  inserirVinculo,
  listarPropostasDosVinculos,
  listarVinculosDaEmpresa,
  listarVinculosDoProfissional,
  propostaPendente,
  responderProposta,
  servicosDasPartes,
  travarVinculo,
  vinculoEmAbertoDoPar,
  type PropostaCompleta,
  type Transacao,
  type VinculoComPartes,
} from "../repositorios/repositorio-vinculos.js";

/*
 * NEGOCIAÇÃO DO VÍNCULO — regras do servidor (Web e Mobile só apresentam o que vem pronto):
 * - CONVIDAR (empresa, `gerenciar-equipe`): pela @usuario de uma PESSOA, já com a 1ª proposta. Nasce
 *   `em_negociacao`; nada vale até o outro lado aceitar.
 * - PROPOR (qualquer lado, vínculo em aberto): contraproposta (havia proposta do outro), substituição da
 *   própria pendente, ou nova condição num vínculo ativo. A anterior pendente vira `substituida`. Cada lado
 *   só propõe nos modelos que pode (o do próprio lado ou negociado) e só com serviços permitidos no modelo.
 * - ACEITAR / RECUSAR: só a proposta do OUTRO lado. Aceitar ativa o vínculo (ou troca a condição vigente);
 *   recusar numa negociação inicial encerra a negociação; num vínculo ativo, a condição atual continua.
 * - RETIRAR: a própria pendente. Numa negociação inicial, encerra a negociação (cancelado).
 * - ENCERRAR: qualquer lado. Ativo → encerrado (nada é apagado; agendamentos futuros NÃO são cancelados —
 *   as partes decidem); negociação → recusado/cancelado.
 * Tudo numa transação com o vínculo TRAVADO e a proposta que a tela via conferida (`emRespostaA`/`propostaId`):
 * dois cliques ou duas pessoas ao mesmo tempo nunca produzem histórico impossível.
 */

export type Contexto =
  | { lado: "empresa"; usuarioId: string; empresaId: string }
  | { lado: "profissional"; usuarioId: string; identidadeId: string };

type Erro =
  | { tipo: "nao-encontrado" }
  | { tipo: "profissional-nao-encontrado" }
  | { tipo: "dados-invalidos"; mensagem: string }
  | { tipo: "proposta-invalida"; mensagem: string }
  | { tipo: "proposta-desatualizada" }
  | { tipo: "acao-invalida"; mensagem: string }
  | { tipo: "vinculo-ja-existe" };

export type ResultadoVinculo = { tipo: "ok"; detalhe: DetalheVinculo } | Erro;

class Interromper extends Error {
  constructor(readonly erro: Erro) {
    super(erro.tipo);
  }
}

export type DependenciasVinculo = { banco: Banco; eventosMensagens: CanalEventosMensagens };

const outro = (lado: LadoVinculo): LadoVinculo => (lado === "empresa" ? "profissional" : "empresa");

/* ---------- Serialização ---------- */

function serializarProposta({ proposta, servicos, periodos, financeiro }: PropostaCompleta): PropostaVinculo {
  return {
    id: proposta.id,
    versao: proposta.versao,
    autor: proposta.autorLado,
    modelo: proposta.modelo,
    status: proposta.status,
    mensagem: proposta.mensagem,
    criadoEm: proposta.criadoEm.toISOString(),
    respondidaEm: proposta.respondidaEm?.toISOString() ?? null,
    vigenteDesde: proposta.vigenteDesde?.toISOString() ?? null,
    servicos,
    periodos,
    financeiro,
  };
}

function serializarVinculo(linha: VinculoComPartes, propostas: PropostaCompleta[], lado: LadoVinculo): VinculoProfissional {
  const { vinculo } = linha;
  const doVinculo = propostas.filter((item) => item.proposta.vinculoId === vinculo.id);
  const vigente = doVinculo.find((item) => item.proposta.id === vinculo.propostaVigenteId) ?? null;
  const pendente = doVinculo.find((item) => item.proposta.status === "pendente") ?? null;
  return {
    id: vinculo.id,
    status: vinculo.status,
    lado,
    empresa: linha.empresa,
    profissional: linha.profissional,
    fusoHorario: linha.fusoHorario,
    criadoEm: vinculo.criadoEm.toISOString(),
    ativadoEm: vinculo.ativadoEm?.toISOString() ?? null,
    finalizadoEm: vinculo.finalizadoEm?.toISOString() ?? null,
    finalizadoPor: vinculo.finalizadoPor,
    motivo: vinculo.motivo,
    vigente: vigente ? serializarProposta(vigente) : null,
    pendente: pendente ? serializarProposta(pendente) : null,
    acoes: acoesDoVinculo(vinculo.status, pendente ? { autor: pendente.proposta.autorLado } : null, lado),
    modelosPermitidos: vinculoEmAberto(vinculo.status) ? modelosQueOLadoPropoe(lado) : [],
  };
}

const ladoDaBusca = (contexto: Contexto) =>
  contexto.lado === "empresa" ? ({ lado: "empresa", empresaId: contexto.empresaId } as const) : ({ lado: "profissional", identidadeId: contexto.identidadeId } as const);

async function detalhe(banco: Banco, vinculoId: string, contexto: Contexto): Promise<ResultadoVinculo> {
  const linha = await buscarVinculoDoLado(banco, vinculoId, ladoDaBusca(contexto));
  if (!linha) return { tipo: "nao-encontrado" };
  const propostas = await listarPropostasDosVinculos(banco, [vinculoId]);
  return { tipo: "ok", detalhe: { vinculo: serializarVinculo(linha, propostas, contexto.lado), propostas: propostas.map(serializarProposta) } };
}

/** O lado da empresa só existe com a permissão (e a capacidade `equipe`); null = 404 para quem chama. */
async function empresaAutorizada(banco: Banco, contexto: Contexto, permissao: "ver-equipe" | "gerenciar-equipe"): Promise<boolean> {
  return contexto.lado === "profissional" || (await autorizarEmpresa(banco, contexto.usuarioId, contexto.empresaId, permissao)) !== null;
}

/* ---------- Leitura ---------- */

export async function listarVinculos(banco: Banco, contexto: Contexto): Promise<{ tipo: "ok"; lista: ListaVinculos } | { tipo: "nao-encontrado" }> {
  if (!(await empresaAutorizada(banco, contexto, "ver-equipe"))) return { tipo: "nao-encontrado" };
  const linhas = contexto.lado === "empresa" ? await listarVinculosDaEmpresa(banco, contexto.empresaId) : await listarVinculosDoProfissional(banco, contexto.identidadeId);
  // Na lista, só a vigente e a pendente de cada vínculo (o histórico inteiro fica no detalhe).
  const propostas = await listarPropostasDosVinculos(
    banco,
    linhas.map((linha) => linha.vinculo.id),
  ).then((todas) => todas.filter((item) => item.proposta.status === "pendente" || linhas.some((linha) => linha.vinculo.propostaVigenteId === item.proposta.id)));
  return { tipo: "ok", lista: { itens: linhas.map((linha) => serializarVinculo(linha, propostas, contexto.lado)) } };
}

export async function obterVinculo(banco: Banco, contexto: Contexto, vinculoId: string): Promise<ResultadoVinculo> {
  if (!(await empresaAutorizada(banco, contexto, "ver-equipe"))) return { tipo: "nao-encontrado" };
  return detalhe(banco, vinculoId, contexto);
}

/**
 * Serviços que podem entrar numa proposta deste vínculo (da empresa e do profissional), ou — antes do
 * convite — os da empresa e, se a @usuario já for de alguém, os dessa pessoa.
 */
export async function servicosParaProposta(
  banco: Banco,
  contexto: Contexto,
  alvo: { vinculoId: string } | { nomeUsuario: string | null },
): Promise<{ tipo: "ok"; servicos: ServicosParaProposta } | { tipo: "nao-encontrado" }> {
  if (!(await empresaAutorizada(banco, contexto, "gerenciar-equipe"))) return { tipo: "nao-encontrado" };
  let partes: { empresaIdentidadeId: string; profissionalIdentidadeId: string };
  if ("vinculoId" in alvo) {
    const linha = await buscarVinculoDoLado(banco, alvo.vinculoId, ladoDaBusca(contexto));
    if (!linha) return { tipo: "nao-encontrado" };
    partes = { empresaIdentidadeId: linha.empresa.identidadeId, profissionalIdentidadeId: linha.profissional.identidadeId };
  } else {
    if (contexto.lado !== "empresa") return { tipo: "nao-encontrado" };
    const empresa = await identidadeDaEmpresa(banco, contexto.empresaId);
    if (!empresa) return { tipo: "nao-encontrado" };
    const pessoa = alvo.nomeUsuario ? await buscarIdentidadePessoalPorNomeUsuario(banco, normalizarNomeUsuario(alvo.nomeUsuario)) : null;
    partes = { empresaIdentidadeId: empresa.id, profissionalIdentidadeId: pessoa?.id ?? empresa.id };
  }
  const linhas = await servicosDasPartes(banco, partes);
  return {
    tipo: "ok",
    servicos: {
      servicos: linhas.map((linha) => ({
        id: linha.id,
        nome: linha.nome,
        descricao: linha.descricao,
        atividade: linha.atividade,
        origem: linha.origem,
        precoCentavos: linha.precoCentavos,
        duracaoMinutos: linha.duracaoMinutos,
      })),
    },
  };
}

/* ---------- Avisos ---------- */

async function avisar(
  transacao: Transacao,
  dados: { vinculoId: string; destinatarioIdentidadeId: string; lado: LadoVinculo; outraParteNome: string; tipo: TipoNotificacaoVinculo; chave: string; convite?: boolean; negociacao?: boolean },
): Promise<NotificacaoRegistro | null> {
  return inserirNotificacaoVinculo(transacao, {
    identidadeId: dados.destinatarioIdentidadeId,
    tipo: dados.tipo,
    vinculoId: dados.vinculoId,
    chave: dados.chave,
    dados: {
      lado: dados.lado,
      outraParteNome: dados.outraParteNome,
      ...(dados.convite !== undefined ? { convite: dados.convite } : {}),
      ...(dados.negociacao ? { negociacao: true } : {}),
    },
  });
}

function publicar(eventos: CanalEventosMensagens, avisos: ReadonlyArray<NotificacaoRegistro | null>) {
  for (const notificacao of avisos) {
    if (notificacao) eventos.publicar({ tipo: "notificacao-jaa", notificacao, destinatariosIdentidadeIds: [notificacao.identidadeId] });
  }
}

/* ---------- Condições ---------- */

/**
 * As ofertas pedidas viram ofertas gravadas: cada serviço precisa existir, estar ativo e ser da empresa ou
 * do profissional DESTE vínculo, com a origem permitida no modelo. (O banco confere tudo de novo.)
 */
async function resolverOfertas(
  transacao: Transacao,
  partes: { empresaIdentidadeId: string; profissionalIdentidadeId: string },
  modelo: ModeloVinculo,
  pedidas: readonly OfertaPropostaEntrada[],
) {
  const disponiveis = new Map((await servicosDasPartes(transacao, partes)).map((servico) => [servico.id, servico]));
  return pedidas.map((pedida) => {
    const servico = disponiveis.get(pedida.servicoId);
    if (!servico) throw new Interromper({ tipo: "proposta-invalida", mensagem: "Um dos serviços não está disponível para esta proposta." });
    if (!origemPermitidaNoModelo(modelo, servico.origem)) {
      throw new Interromper({ tipo: "proposta-invalida", mensagem: `Neste modelo, os serviços são ${modelo === "empresa" ? "da empresa" : "do profissional"}.` });
    }
    return { servicoOferecidoId: servico.id, servicoAgendaId: servico.agendaId, origem: servico.origem, precoCentavos: pedida.precoCentavos, duracaoMinutos: pedida.duracaoMinutos, comissao: pedida.comissao ?? null };
  });
}

/*
 * O DINHEIRO da proposta. Sem `financeiro` no pedido (app anterior a esta fase, ou quem só mexe em horário), a
 * proposta HERDA o combinado na versão vigente — regra padrão e exceções — para uma mudança de horário nunca
 * apagar a comissão. Exceção sem regra padrão não existe: é preciso combinar as condições primeiro.
 */
async function resolverFinanceiro<T extends { servicoOferecidoId: string; comissao: RegraComissao | null }>(transacao: Transacao, propostaVigenteId: string | null, pedido: CondicoesFinanceiras | undefined, ofertas: T[]) {
  // Nova regra (2026-11-29): no atendimento pela empresa, quem recebe do cliente é a EMPRESA. Só vale para o que é
  // PROPOSTO agora; condição já aceita com "profissional" continua valendo e é herdada intacta (nada é convertido).
  if (pedido && pedido.recebedor !== RECEBEDOR_DAS_NOVAS_PROPOSTAS) {
    throw new Interromper({ tipo: "proposta-invalida", mensagem: "Nos atendimentos pela empresa, quem recebe do cliente é a empresa. O profissional recebe a parte dele depois." });
  }
  const herdado = propostaVigenteId && !pedido ? await condicoesFinanceirasDaProposta(transacao, propostaVigenteId) : null;
  const financeiro = pedido ?? herdado?.condicoes ?? null;
  const comExcecao = ofertas.map((oferta) => ({ ...oferta, comissao: oferta.comissao ?? herdado?.excecoes.get(oferta.servicoOferecidoId) ?? null }));
  if (!financeiro && comExcecao.some((oferta) => oferta.comissao)) throw new Interromper({ tipo: "proposta-invalida", mensagem: "Combine a regra de comissão padrão antes das exceções por serviço." });
  return { financeiro, ofertas: comExcecao };
}

function exigirModelo(lado: LadoVinculo, modelo: ModeloVinculo) {
  if (!podeProporModelo(lado, modelo)) {
    throw new Interromper({ tipo: "proposta-invalida", mensagem: `Neste modelo, quem define as condições é ${modelo === "empresa" ? "a empresa" : "o profissional"}.` });
  }
}

/* ---------- Convidar ---------- */

export async function convidarProfissional(dependencias: DependenciasVinculo, usuarioId: string, empresaId: string, entrada: unknown): Promise<ResultadoVinculo> {
  const { banco } = dependencias;
  if (!(await autorizarEmpresa(banco, usuarioId, empresaId, "gerenciar-equipe"))) return { tipo: "nao-encontrado" };
  const lidos = convidarProfissionalEntradaSchema.safeParse(entrada);
  if (!lidos.success) return { tipo: "dados-invalidos", mensagem: lidos.error.issues[0]?.message ?? "Dados inválidos." };
  const { nomeUsuario, modelo, servicos, periodos, mensagem, financeiro } = lidos.data;
  const pessoa = await buscarIdentidadePessoalPorNomeUsuario(banco, normalizarNomeUsuario(nomeUsuario));
  const empresa = await identidadeDaEmpresa(banco, empresaId);
  if (!pessoa || !empresa) return { tipo: "profissional-nao-encontrado" };

  let avisos: Array<NotificacaoRegistro | null> = [];
  try {
    const vinculoId = await banco.transaction(async (transacao) => {
      exigirModelo("empresa", modelo);
      if (await vinculoEmAbertoDoPar(transacao, empresaId, pessoa.id)) throw new Interromper({ tipo: "vinculo-ja-existe" });
      // As duas agendas existem desde o convite (sem abrir nenhuma ao público): a física da pessoa e a da empresa.
      await garantirAgendaSemAtivar(transacao, empresa.id, await fusoInicialDaIdentidade(transacao, empresa.id));
      await garantirAgendaSemAtivar(transacao, pessoa.id);
      const resolvido = await resolverFinanceiro(transacao, null, financeiro, await resolverOfertas(transacao, { empresaIdentidadeId: empresa.id, profissionalIdentidadeId: pessoa.id }, modelo, servicos));
      const id = await inserirVinculo(transacao, { empresaId, profissionalIdentidadeId: pessoa.id, convidadoPorUsuarioId: usuarioId });
      const propostaId = await inserirProposta(transacao, {
        vinculoId: id,
        autorLado: "empresa",
        autorIdentidadeId: empresa.id,
        operadorUsuarioId: usuarioId,
        modelo,
        mensagem: mensagem ?? null,
        servicos: resolvido.ofertas,
        periodos,
        financeiro: resolvido.financeiro,
      });
      avisos = [
        await avisar(transacao, { vinculoId: id, destinatarioIdentidadeId: pessoa.id, lado: "profissional", outraParteNome: empresa.nomeExibicao, tipo: "vinculo_proposta", chave: `proposta:${propostaId}`, convite: true }),
      ];
      return id;
    });
    publicar(dependencias.eventosMensagens, avisos);
    return detalhe(banco, vinculoId, { lado: "empresa", usuarioId, empresaId });
  } catch (erro) {
    if (erro instanceof Interromper) return erro.erro;
    // Dois convites ao mesmo tempo para a mesma pessoa: o índice de "um em aberto por par" decide.
    if (restricaoViolada(erro, "23505") === "vinculos_profissionais_em_aberto_unico") return { tipo: "vinculo-ja-existe" };
    throw erro;
  }
}

/* ---------- Mudanças num vínculo existente ---------- */

type Travado = { linha: VinculoComPartes; transacao: Transacao; avisos: Array<NotificacaoRegistro | null>; agora: Date };

/** Executa a mudança com o vínculo TRAVADO e o lado conferido; publica os avisos depois do commit. */
async function mudar(dependencias: DependenciasVinculo, contexto: Contexto, vinculoId: string, alterar: (travado: Travado) => Promise<void>): Promise<ResultadoVinculo> {
  const { banco } = dependencias;
  if (!(await empresaAutorizada(banco, contexto, "gerenciar-equipe"))) return { tipo: "nao-encontrado" };
  let avisos: Array<NotificacaoRegistro | null> = [];
  try {
    await banco.transaction(async (transacao) => {
      // Lado conferido ANTES de travar: ninguém entra na fila de um vínculo que não é seu.
      if (!(await buscarVinculoDoLado(transacao, vinculoId, ladoDaBusca(contexto)))) throw new Interromper({ tipo: "nao-encontrado" });
      await travarVinculo(transacao, vinculoId);
      const linha = await buscarVinculoDoLado(transacao, vinculoId, ladoDaBusca(contexto));
      if (!linha) throw new Interromper({ tipo: "nao-encontrado" });
      avisos = [];
      await alterar({ linha, transacao, avisos, agora: new Date() });
    });
  } catch (erro) {
    if (erro instanceof Interromper) return erro.erro;
    throw erro;
  }
  publicar(dependencias.eventosMensagens, avisos);
  return detalhe(banco, vinculoId, contexto);
}

/** Quem age (identidade): a empresarial pela empresa, a pessoal pelo profissional. */
const autorDoLado = (linha: VinculoComPartes, lado: LadoVinculo) => (lado === "empresa" ? linha.empresa : linha.profissional);

/** O outro lado como destinatário do aviso e quem agiu como "outra parte" do texto. */
function paraOOutroLado(linha: VinculoComPartes, lado: LadoVinculo) {
  const destino = outro(lado);
  return { destinatarioIdentidadeId: autorDoLado(linha, destino).identidadeId, lado: destino, outraParteNome: autorDoLado(linha, lado).nomeExibicao };
}

export function proporCondicoes(dependencias: DependenciasVinculo, contexto: Contexto, vinculoId: string, entrada: unknown): Promise<ResultadoVinculo> {
  const lidos = proporCondicoesEntradaSchema.safeParse(entrada);
  if (!lidos.success) return Promise.resolve({ tipo: "dados-invalidos", mensagem: lidos.error.issues[0]?.message ?? "Dados inválidos." });
  const { emRespostaA, modelo, servicos, periodos, mensagem, financeiro } = lidos.data;
  const lado = contexto.lado;
  return mudar(dependencias, contexto, vinculoId, async ({ linha, transacao, avisos, agora }) => {
    if (!vinculoEmAberto(linha.vinculo.status)) throw new Interromper({ tipo: "acao-invalida", mensagem: "Este vínculo foi finalizado." });
    exigirModelo(lado, modelo);
    const pendente = await propostaPendente(transacao, vinculoId);
    if ((pendente?.id ?? null) !== emRespostaA) throw new Interromper({ tipo: "proposta-desatualizada" });
    const resolvido = await resolverFinanceiro(
      transacao,
      linha.vinculo.propostaVigenteId,
      financeiro,
      await resolverOfertas(transacao, { empresaIdentidadeId: linha.empresa.identidadeId, profissionalIdentidadeId: linha.profissional.identidadeId }, modelo, servicos),
    );
    const autor = autorDoLado(linha, lado);
    // A pendente (do outro = contraproposta; minha = substituição) deixa de valer como proposta em aberto.
    if (pendente) await responderProposta(transacao, pendente.id, { status: "substituida", lado, identidadeId: autor.identidadeId, usuarioId: contexto.usuarioId, em: agora });
    const propostaId = await inserirProposta(transacao, {
      vinculoId,
      autorLado: lado,
      autorIdentidadeId: autor.identidadeId,
      operadorUsuarioId: contexto.usuarioId,
      modelo,
      mensagem: mensagem ?? null,
      servicos: resolvido.ofertas,
      periodos,
      financeiro: resolvido.financeiro,
    });
    avisos.push(await avisar(transacao, { vinculoId, ...paraOOutroLado(linha, lado), tipo: "vinculo_proposta", chave: `proposta:${propostaId}`, convite: false }));
  });
}

type Resposta = "aceitar" | "recusar" | "retirar";

export function responderPropostaVinculo(dependencias: DependenciasVinculo, contexto: Contexto, vinculoId: string, resposta: Resposta, entrada: unknown): Promise<ResultadoVinculo> {
  const lidos = responderPropostaEntradaSchema.safeParse(entrada);
  if (!lidos.success) return Promise.resolve({ tipo: "dados-invalidos", mensagem: lidos.error.issues[0]?.message ?? "Dados inválidos." });
  const lado = contexto.lado;
  return mudar(dependencias, contexto, vinculoId, async ({ linha, transacao, avisos, agora }) => {
    const { vinculo } = linha;
    if (!vinculoEmAberto(vinculo.status)) throw new Interromper({ tipo: "acao-invalida", mensagem: "Este vínculo foi finalizado." });
    const pendente = await propostaPendente(transacao, vinculoId);
    if (!pendente || pendente.id !== lidos.data.propostaId) throw new Interromper({ tipo: "proposta-desatualizada" });
    const minha = pendente.autorLado === lado;
    if (resposta === "retirar" ? !minha : minha) {
      throw new Interromper({ tipo: "acao-invalida", mensagem: resposta === "retirar" ? "Só quem fez a proposta pode retirá-la." : "A resposta é do outro lado." });
    }
    const autor = autorDoLado(linha, lado);
    const quem = { lado, identidadeId: autor.identidadeId, usuarioId: contexto.usuarioId, em: agora };
    const negociacao = vinculo.status === "em_negociacao";
    if (resposta === "aceitar") {
      await responderProposta(transacao, pendente.id, { ...quem, status: "aceita" });
      await atualizarVinculo(transacao, vinculoId, { status: "ativo", propostaVigenteId: pendente.id, ativadoEm: vinculo.ativadoEm ?? agora });
      avisos.push(await avisar(transacao, { vinculoId, ...paraOOutroLado(linha, lado), tipo: "vinculo_aceito", chave: `aceita:${pendente.id}` }));
      return;
    }
    await responderProposta(transacao, pendente.id, { ...quem, status: resposta === "recusar" ? "recusada" : "retirada" });
    // Na negociação inicial não sobra nada em aberto: ela termina. Num vínculo ativo, a condição vigente continua.
    if (negociacao) await atualizarVinculo(transacao, vinculoId, { status: resposta === "recusar" ? "recusado" : "cancelado", finalizadoEm: agora, finalizadoPor: lado, finalizadoPorUsuarioId: contexto.usuarioId });
    if (resposta === "recusar") avisos.push(await avisar(transacao, { vinculoId, ...paraOOutroLado(linha, lado), tipo: "vinculo_recusado", chave: `recusada:${pendente.id}` }));
    else if (negociacao) avisos.push(await avisar(transacao, { vinculoId, ...paraOOutroLado(linha, lado), tipo: "vinculo_encerrado", chave: "encerrado", negociacao: true }));
  });
}

export function encerrarVinculo(dependencias: DependenciasVinculo, contexto: Contexto, vinculoId: string, entrada: unknown): Promise<ResultadoVinculo> {
  const lidos = encerrarVinculoEntradaSchema.safeParse(entrada ?? {});
  if (!lidos.success) return Promise.resolve({ tipo: "dados-invalidos", mensagem: lidos.error.issues[0]?.message ?? "Dados inválidos." });
  const lado = contexto.lado;
  return mudar(dependencias, contexto, vinculoId, async ({ linha, transacao, avisos, agora }) => {
    const { vinculo } = linha;
    if (!vinculoEmAberto(vinculo.status)) throw new Interromper({ tipo: "acao-invalida", mensagem: "Este vínculo já foi finalizado." });
    const autor = autorDoLado(linha, lado);
    const pendente = await propostaPendente(transacao, vinculoId);
    if (pendente) {
      await responderProposta(transacao, pendente.id, {
        status: pendente.autorLado === lado ? "retirada" : "recusada",
        lado,
        identidadeId: autor.identidadeId,
        usuarioId: contexto.usuarioId,
        em: agora,
      });
    }
    const negociacao = vinculo.status === "em_negociacao";
    // Negociação sem acordo: quem a abandona com a proposta DELE na mesa cancela; com a do outro, recusa.
    const status = negociacao ? (pendente && pendente.autorLado !== lado ? "recusado" : "cancelado") : "encerrado";
    // Encerrar NÃO toca em agendamentos: os futuros continuam, e as partes decidem o que fazer com eles.
    await atualizarVinculo(transacao, vinculoId, { status, finalizadoEm: agora, finalizadoPor: lado, finalizadoPorUsuarioId: contexto.usuarioId, motivo: lidos.data.motivo ?? null });
    avisos.push(await avisar(transacao, { vinculoId, ...paraOOutroLado(linha, lado), tipo: "vinculo_encerrado", chave: "encerrado", negociacao }));
  });
}
