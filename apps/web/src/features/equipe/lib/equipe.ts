import {
  NOME_MODELO_VINCULO,
  ROTULO_STATUS_VINCULO,
  dataLocalDoInstante,
  horarioLocal,
  minutosDoDia,
  origemPermitidaNoModelo,
  periodoAtendimentoSchema,
  periodosSeSobrepoem,
  somarDias,
  type CondicoesFinanceiras,
  type DataLocal,
  type ItemAgendaEquipe,
  type ModeloVinculo,
  type PeriodoAtendimento,
  type ProfissionalNaAgendaEquipe,
  type PropostaVinculo,
  type ProporCondicoesEntrada,
  type ServicoParaProposta,
  type VinculoProfissional,
} from "@jaa/contratos";
import { condicoesDoRascunhoFinanceiro, rascunhoDaRegra, rascunhoFinanceiroDe, regraDoRascunho, type RascunhoFinanceiro, type RascunhoRegra } from "@/features/financeiro/lib/financeiro";
import { centavosParaCampo, interpretarPrecoDigitado } from "@/features/produtos/lib/precos";

/*
 * EQUIPE — regras de TELA (o servidor decide e confere de novo tudo o que grava). Cópia em
 * apps/mobile/src/features/equipe/lib/equipe.ts: os apps não importam código um do outro — mudou aqui,
 * muda lá.
 */

/* ---------- Rascunho de uma proposta ---------- */

export interface OfertaRascunho {
  servicoId: string;
  // O texto do campo de preço ("45,00"); vira centavos só ao enviar.
  preco: string;
  duracaoMinutos: number;
  // Exceção de comissão deste serviço (null = vale a regra padrão).
  excecao: RascunhoRegra | null;
}

export interface RascunhoProposta {
  modelo: ModeloVinculo;
  ofertas: OfertaRascunho[];
  periodos: PeriodoAtendimento[];
  mensagem: string;
  financeiro: RascunhoFinanceiro;
  // A versão de partida já trata de dinheiro: dá para mudar, não para deixar de combinar.
  financeiroObrigatorio: boolean;
}

// Grade sugerida para um convite novo: segunda a sexta, 09:00–18:00 (quem propõe ajusta).
export const GRADE_SUGERIDA: readonly PeriodoAtendimento[] = [1, 2, 3, 4, 5].map((diaSemana) => ({ diaSemana, inicio: "09:00", fim: "18:00" }));

/** O ponto de partida: a proposta que está na mesa (contrapropor/ajustar) ou um convite em branco. */
export function rascunhoInicial(base: PropostaVinculo | null, modelosPermitidos: readonly ModeloVinculo[]): RascunhoProposta {
  const modelo = base && modelosPermitidos.includes(base.modelo) ? base.modelo : (modelosPermitidos[0] ?? "negociado");
  const ofertas = (base?.servicos ?? [])
    .filter((servico) => origemPermitidaNoModelo(modelo, servico.origem))
    .map((servico) => ({ servicoId: servico.servicoId, preco: centavosParaCampo(servico.precoCentavos), duracaoMinutos: servico.duracaoMinutos, excecao: servico.comissao ? rascunhoDaRegra(servico.comissao) : null }));
  const condicoes: CondicoesFinanceiras | null = base?.financeiro ?? null;
  return { modelo, ofertas, periodos: base ? [...base.periodos] : [...GRADE_SUGERIDA], mensagem: "", financeiro: rascunhoFinanceiroDe(condicoes), financeiroObrigatorio: condicoes !== null };
}

/** Os serviços que cabem no modelo (no modelo de um lado, só os dele; negociado, de qualquer um). */
export const servicosDoModelo = (servicos: readonly ServicoParaProposta[], modelo: ModeloVinculo) => servicos.filter((servico) => origemPermitidaNoModelo(modelo, servico.origem));

/** Trocar o modelo tira da proposta os serviços que não cabem mais nele. */
export function trocarModelo(rascunho: RascunhoProposta, modelo: ModeloVinculo, servicos: readonly ServicoParaProposta[]): RascunhoProposta {
  const cabem = new Set(servicosDoModelo(servicos, modelo).map((servico) => servico.id));
  return { ...rascunho, modelo, ofertas: rascunho.ofertas.filter((oferta) => cabem.has(oferta.servicoId)) };
}

/** Marca/desmarca um serviço; ao marcar, começa com o preço e a duração do serviço de base. */
export function alternarOferta(rascunho: RascunhoProposta, servico: ServicoParaProposta): RascunhoProposta {
  if (rascunho.ofertas.some((oferta) => oferta.servicoId === servico.id)) return { ...rascunho, ofertas: rascunho.ofertas.filter((oferta) => oferta.servicoId !== servico.id) };
  return { ...rascunho, ofertas: [...rascunho.ofertas, { servicoId: servico.id, preco: centavosParaCampo(servico.precoCentavos), duracaoMinutos: servico.duracaoMinutos, excecao: null }] };
}

export function mudarOferta(rascunho: RascunhoProposta, servicoId: string, mudanca: Partial<Omit<OfertaRascunho, "servicoId">>): RascunhoProposta {
  return { ...rascunho, ofertas: rascunho.ofertas.map((oferta) => (oferta.servicoId === servicoId ? { ...oferta, ...mudanca } : oferta)) };
}

/** O que vai para a API, ou o primeiro problema em linguagem de quem usa. */
export function condicoesDoRascunho(rascunho: RascunhoProposta): { ok: true; condicoes: Omit<ProporCondicoesEntrada, "emRespostaA"> } | { ok: false; erro: string } {
  if (rascunho.ofertas.length === 0) return { ok: false, erro: "Inclua pelo menos um serviço." };
  const combinar = rascunho.financeiroObrigatorio || rascunho.financeiro.combinar;
  const servicos = [];
  for (const oferta of rascunho.ofertas) {
    const precoCentavos = interpretarPrecoDigitado(oferta.preco);
    if (precoCentavos === null || precoCentavos <= 0) return { ok: false, erro: "Confira os preços: use valores como 45,00." };
    if (!Number.isInteger(oferta.duracaoMinutos) || oferta.duracaoMinutos < 5 || oferta.duracaoMinutos > 720) return { ok: false, erro: "A duração vai de 5 minutos a 12 horas." };
    const excecao = combinar && oferta.excecao ? regraDoRascunho(oferta.excecao) : null;
    if (excecao && !excecao.ok) return { ok: false, erro: excecao.erro };
    servicos.push({ servicoId: oferta.servicoId, precoCentavos, duracaoMinutos: oferta.duracaoMinutos, ...(excecao?.ok ? { comissao: excecao.regra } : {}) });
  }
  const erroGrade = erroDaGrade(rascunho.periodos);
  if (erroGrade) return { ok: false, erro: erroGrade };
  const financeiro = combinar ? condicoesDoRascunhoFinanceiro(rascunho.financeiro) : null;
  if (financeiro && !financeiro.ok) return { ok: false, erro: financeiro.erro };
  const mensagem = rascunho.mensagem.trim();
  return { ok: true, condicoes: { modelo: rascunho.modelo, servicos, periodos: rascunho.periodos, ...(mensagem ? { mensagem } : {}), ...(financeiro?.ok ? { financeiro: financeiro.condicoes } : {}) } };
}

/* ---------- Grade do vínculo ---------- */

export const NOME_DIA_CURTO: Record<number, string> = { 1: "Seg", 2: "Ter", 3: "Qua", 4: "Qui", 5: "Sex", 6: "Sáb", 7: "Dom" };

const ordenar = (periodos: PeriodoAtendimento[]) => [...periodos].sort((a, b) => a.diaSemana - b.diaSemana || minutosDoDia(a.inicio) - minutosDoDia(b.inicio));

/** Liga o dia (um período sugerido) ou desliga (tira todos os períodos dele). */
export function alternarDia(periodos: readonly PeriodoAtendimento[], diaSemana: number): PeriodoAtendimento[] {
  if (periodos.some((periodo) => periodo.diaSemana === diaSemana)) return periodos.filter((periodo) => periodo.diaSemana !== diaSemana);
  return ordenar([...periodos, { diaSemana, inicio: "09:00", fim: "18:00" }]);
}

export function mudarPeriodo(periodos: readonly PeriodoAtendimento[], indice: number, campo: "inicio" | "fim", valor: string): PeriodoAtendimento[] {
  return periodos.map((periodo, posicao) => (posicao === indice ? { ...periodo, [campo]: valor } : periodo));
}

/** Mais um período no dia, depois do último (ex.: tarde depois da manhã). */
export function adicionarPeriodo(periodos: readonly PeriodoAtendimento[], diaSemana: number): PeriodoAtendimento[] {
  const doDia = periodos.filter((periodo) => periodo.diaSemana === diaSemana);
  const ultimoFim = doDia.reduce((maior, periodo) => Math.max(maior, minutosDoDia(periodo.fim)), 0);
  if (ultimoFim >= 23 * 60) return [...periodos];
  const inicio = Math.min(ultimoFim + 60, 22 * 60);
  const hora = (minutos: number) => `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`;
  return ordenar([...periodos, { diaSemana, inicio: hora(inicio), fim: hora(Math.min(inicio + 120, 24 * 60)) }]);
}

export const removerPeriodo = (periodos: readonly PeriodoAtendimento[], indice: number) => periodos.filter((_, posicao) => posicao !== indice);

export function erroDaGrade(periodos: readonly PeriodoAtendimento[]): string | null {
  for (const periodo of periodos) {
    const lido = periodoAtendimentoSchema.safeParse(periodo);
    if (!lido.success) return `${NOME_DIA_CURTO[periodo.diaSemana] ?? ""}: ${lido.error.issues[0]?.message ?? "horário inválido."}`;
  }
  return periodosSeSobrepoem([...periodos]) ? "Há horários sobrepostos no mesmo dia." : null;
}

/** Os períodos de UM dia em texto ("09:00–12:00, 14:00–18:00"); null = não atende. */
function horariosDoDia(periodos: readonly PeriodoAtendimento[], dia: number): string | null {
  const doDia = ordenar(periodos.filter((periodo) => periodo.diaSemana === dia));
  return doDia.length > 0 ? doDia.map((periodo) => `${periodo.inicio}–${periodo.fim}`).join(", ") : null;
}

/**
 * A grade COMPACTA: dias SEGUIDOS com exatamente os mesmos períodos ficam juntos ("Seg–Sex" · "09:00–18:00").
 * Dias com períodos diferentes (ou separados por um dia de folga) nunca se juntam; vários períodos no dia seguem
 * todos na linha.
 */
export function linhasDaGrade(periodos: readonly PeriodoAtendimento[]): { dias: string; horarios: string }[] {
  const linhas: { de: number; ate: number; horarios: string }[] = [];
  for (let dia = 1; dia <= 7; dia += 1) {
    const horarios = horariosDoDia(periodos, dia);
    if (!horarios) continue;
    const ultima = linhas[linhas.length - 1];
    if (ultima && ultima.ate === dia - 1 && ultima.horarios === horarios) ultima.ate = dia;
    else linhas.push({ de: dia, ate: dia, horarios });
  }
  return linhas.map((linha) => ({ dias: linha.de === linha.ate ? (NOME_DIA_CURTO[linha.de] ?? "") : `${NOME_DIA_CURTO[linha.de] ?? ""}–${NOME_DIA_CURTO[linha.ate] ?? ""}`, horarios: linha.horarios }));
}

/** "Seg–Sex 09:00–18:00 · Sáb–Dom 04:00–23:59"; vazia = sem horários combinados. */
export function textoDaGrade(periodos: readonly PeriodoAtendimento[]): string {
  if (periodos.length === 0) return "Sem horários combinados";
  return linhasDaGrade(periodos)
    .map((linha) => `${linha.dias} ${linha.horarios}`)
    .join(" · ");
}

const NOME_DIA_LONGO: Record<number, string> = { 1: "Segunda", 2: "Terça", 3: "Quarta", 4: "Quinta", 5: "Sexta", 6: "Sábado", 7: "Domingo" };

/*
 * ALTERAÇÕES PROPOSTAS: o que muda da versão EM VIGOR para a proposta, para ninguém comparar duas propostas
 * inteiras de cabeça. Horários dia a dia ("Antes: Não atende · Depois: 04:00–23:59"); serviços, preços e
 * comissão por item; e o resto, quando igual, numa frase só. Proposta sem condições financeiras HERDA as em vigor
 * (regra do servidor), então não conta como mudança de dinheiro.
 */
export interface AlteracoesDaProposta {
  dias: { dia: string; antes: string; depois: string }[];
  servicos: string[];
  financeiroMudou: boolean;
  modeloMudou: boolean;
}

export function alteracoesDaProposta(vigente: PropostaVinculo, proposta: PropostaVinculo, formatar: (centavos: number) => string): AlteracoesDaProposta {
  const dias: AlteracoesDaProposta["dias"] = [];
  for (let dia = 1; dia <= 7; dia += 1) {
    const antes = horariosDoDia(vigente.periodos, dia);
    const depois = horariosDoDia(proposta.periodos, dia);
    if (antes !== depois) dias.push({ dia: NOME_DIA_LONGO[dia] ?? "", antes: antes ?? "Não atende", depois: depois ?? "Não atende" });
  }
  const servicos: string[] = [];
  const regra = (comissao: PropostaVinculo["servicos"][number]["comissao"]) => JSON.stringify(comissao ?? null);
  for (const novo of proposta.servicos) {
    const antigo = vigente.servicos.find((item) => item.servicoId === novo.servicoId);
    if (!antigo) servicos.push(`Novo serviço: ${novo.nome} (${formatar(novo.precoCentavos)})`);
    else {
      if (antigo.precoCentavos !== novo.precoCentavos) servicos.push(`${novo.nome}: ${formatar(antigo.precoCentavos)} → ${formatar(novo.precoCentavos)}`);
      if (antigo.duracaoMinutos !== novo.duracaoMinutos) servicos.push(`${novo.nome}: ${antigo.duracaoMinutos} min → ${novo.duracaoMinutos} min`);
      if (regra(antigo.comissao) !== regra(novo.comissao)) servicos.push(`${novo.nome}: comissão própria do serviço mudou`);
    }
  }
  for (const antigo of vigente.servicos) if (!proposta.servicos.some((item) => item.servicoId === antigo.servicoId)) servicos.push(`Sai do vínculo: ${antigo.nome}`);
  const financeiroMudou = proposta.financeiro !== null && JSON.stringify(proposta.financeiro) !== JSON.stringify(vigente.financeiro);
  return { dias, servicos, financeiroMudou, modeloMudou: proposta.modelo !== vigente.modelo };
}

/**
 * O AVISO depois de enviar uma proposta, DERIVADO do estado real dela (nunca um texto que fica para trás): enquanto
 * pendente, "aguardando"; aceita, recusada ou respondida com contraproposta, a confirmação correspondente (`final`:
 * pode sumir depois de alguns segundos). Vale para as respostas que chegam pelo realtime, sem F5.
 */
export function avisoDaMinhaProposta(detalhe: { vinculo: Pick<VinculoProfissional, "pendente" | "lado">; propostas: readonly Pick<PropostaVinculo, "id" | "status">[] }, propostaId: string): { texto: string; final: boolean } | null {
  const { pendente } = detalhe.vinculo;
  if (pendente?.id === propostaId) return { texto: "Proposta enviada. Aguardando resposta.", final: false };
  const proposta = detalhe.propostas.find((item) => item.id === propostaId);
  if (!proposta) return null;
  if (proposta.status === "aceita") return { texto: "Proposta aceita. As novas condições já estão em vigor.", final: true };
  if (proposta.status === "recusada") return { texto: "Proposta recusada. As condições em vigor continuam valendo.", final: true };
  if (proposta.status === "substituida" && pendente && pendente.autor !== detalhe.vinculo.lado) return { texto: "Você recebeu uma contraproposta.", final: true };
  return null;
}

/**
 * "Propor novos horários": a MESMA proposta em vigor (modelo, serviços, preços, durações e exceções de comissão),
 * só com a grade nova. Sem `financeiro`: o servidor herda as condições financeiras vigentes, intactas.
 */
export function propostaSoDeHorarios(vigente: PropostaVinculo, periodos: readonly PeriodoAtendimento[]): Omit<ProporCondicoesEntrada, "emRespostaA"> {
  return {
    modelo: vigente.modelo,
    servicos: vigente.servicos.map((servico) => ({ servicoId: servico.servicoId, precoCentavos: servico.precoCentavos, duracaoMinutos: servico.duracaoMinutos, ...(servico.comissao ? { comissao: servico.comissao } : {}) })),
    periodos: ordenar([...periodos]),
  };
}

/* ---------- Vínculo em palavras ---------- */

export const outraParteDoVinculo = (vinculo: VinculoProfissional) => (vinculo.lado === "empresa" ? vinculo.profissional : vinculo.empresa);

export type GrupoVinculo = "negociacao" | "ativos" | "finalizados";

export const grupoDoVinculo = (vinculo: VinculoProfissional): GrupoVinculo => (vinculo.status === "ativo" ? "ativos" : vinculo.status === "em_negociacao" ? "negociacao" : "finalizados");

export const TITULO_GRUPO: Record<GrupoVinculo, string> = { negociacao: "Em negociação", ativos: "Ativos", finalizados: "Encerrados e recusados" };

/** A situação do ponto de vista de QUEM VÊ: o que falta acontecer e de quem é a vez. */
export function situacaoDoVinculo(vinculo: VinculoProfissional): { texto: string; suaVez: boolean } {
  const outro = vinculo.lado === "empresa" ? "do profissional" : "da empresa";
  const { pendente } = vinculo;
  if (vinculo.status === "em_negociacao") return pendente && pendente.autor !== vinculo.lado ? { texto: "Aguardando sua resposta", suaVez: true } : { texto: `Aguardando resposta ${outro}`, suaVez: false };
  if (vinculo.status === "ativo") {
    if (pendente && pendente.autor !== vinculo.lado) return { texto: "Ativo · nova proposta para responder", suaVez: true };
    if (pendente) return { texto: `Ativo · proposta aguardando resposta ${outro}`, suaVez: false };
    return { texto: "Ativo", suaVez: false };
  }
  return { texto: ROTULO_STATUS_VINCULO[vinculo.status], suaVez: false };
}

export function resumoDasCondicoes(proposta: Pick<PropostaVinculo, "modelo" | "servicos" | "periodos">): string {
  const servicos = proposta.servicos.length === 1 ? "1 serviço" : `${proposta.servicos.length} serviços`;
  return `${NOME_MODELO_VINCULO[proposta.modelo]} · ${servicos}`;
}

/* ---------- Agenda da Equipe ---------- */

export const datasDaVisao = (de: DataLocal, dias: number): DataLocal[] => Array.from({ length: dias }, (_, indice) => somarDias(de, indice));

const inicioDoItem = (item: ItemAgendaEquipe) => (item.tipo === "agendamento" ? item.agendamento.inicio : item.inicio);
const fimDoItem = (item: ItemAgendaEquipe) => (item.tipo === "agendamento" ? item.agendamento.fim : item.fim);

/** Os itens de um profissional que começam na data (local da empresa), em ordem de horário. */
export function itensDoDia(profissional: ProfissionalNaAgendaEquipe, data: DataLocal, fuso: string): ItemAgendaEquipe[] {
  return profissional.itens.filter((item) => dataLocalDoInstante(new Date(inicioDoItem(item)), fuso) === data);
}

/** "14:00–14:40" no fuso da empresa. */
export const faixaDoItem = (item: ItemAgendaEquipe, fuso: string) => `${horarioLocal(new Date(inicioDoItem(item)), fuso).hora}–${horarioLocal(new Date(fimDoItem(item)), fuso).hora}`;

/** "Ter 04/11". */
export function rotuloDiaCurto(data: DataLocal): string {
  const domingoZero = new Date(`${data}T12:00:00Z`).getUTCDay();
  return `${NOME_DIA_CURTO[domingoZero === 0 ? 7 : domingoZero]} ${data.slice(8, 10)}/${data.slice(5, 7)}`;
}

/** A grade vigente do vínculo naquele dia ("09:00–17:00"), ou null se não atende. */
export function gradeDoDia(periodos: readonly PeriodoAtendimento[], data: DataLocal): string | null {
  const domingoZero = new Date(`${data}T12:00:00Z`).getUTCDay();
  const dia = domingoZero === 0 ? 7 : domingoZero;
  const doDia = periodos.filter((periodo) => periodo.diaSemana === dia);
  return doDia.length > 0 ? doDia.map((periodo) => `${periodo.inicio}–${periodo.fim}`).join(", ") : null;
}
