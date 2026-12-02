import { formatarDuracaoMinutos, somarDias, type AgendaPublica, type AgendarNaEmpresaEntrada, type ConfirmarAgendamentoEntrada, type DataLocal, type EquipePublica, type HorarioDisponivel } from "@jaa/contratos";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";

/*
 * CONTRATAR UM SERVIÇO — regras de TELA do fluxo único do cliente (serviço → profissional → dia → horário →
 * confirmar), dentro da conversa. Nada é decidido aqui: serviços, preços, profissionais, dias e horários vêm das
 * MESMAS rotas públicas de sempre — a agenda própria do prestador (`/identidades/:id/agenda`) e a equipe da empresa
 * (`/publico/empresas/:id/equipe`) — e a confirmação continua nas rotas que já existem, que revalidam tudo.
 * O cliente não escolhe "com a empresa" ou "com a equipe": as duas viram OPÇÕES de atendimento do mesmo serviço
 * (o `servicoId` é o mesmo nas duas). Cópia em apps/mobile (mudou aqui, muda lá).
 */

export interface PrestadorDoServico {
  identidadeId: string;
  nomeExibicao: string;
  fotoUrl: string | null;
  ehEmpresa: boolean;
}

/** Uma forma real de fazer o serviço: com o próprio prestador (agenda própria) ou com um profissional da equipe. */
export interface OpcaoAtendimento {
  chave: string;
  tipo: "propria" | "equipe";
  nome: string;
  papel: string;
  fotoUrl: string | null;
  precoCentavos: number;
  duracaoMinutos: number;
  servicoId: string;
  // Agenda própria: a identidade dona da agenda. Equipe: a identidade do profissional (só para mostrar).
  identidadeId: string;
  ofertaId: string | null;
  vinculoId: string | null;
}

export interface ServicoParaContratar {
  servicoId: string;
  nome: string;
  descricao: string | null;
  atividade: string | null;
  opcoes: OpcaoAtendimento[];
  menorPrecoCentavos: number;
  precosDiferentes: boolean;
  duracaoMinutos: number;
}

export const QUALQUER = "qualquer";
export type EscolhaProfissional = typeof QUALQUER | string;

const semAcento = (texto: string) => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

const porPrecoENome = (a: OpcaoAtendimento, b: OpcaoAtendimento) => a.precoCentavos - b.precoCentavos || a.nome.localeCompare(b.nome, "pt-BR");

/** Os serviços que o cliente pode contratar, cada um com TODAS as opções reais de atendimento. */
export function servicosParaContratar(prestador: PrestadorDoServico, agenda: AgendaPublica | null, equipe: EquipePublica | null): ServicoParaContratar[] {
  const porServico = new Map<string, { nome: string; descricao: string | null; atividade: string | null; opcoes: OpcaoAtendimento[] }>();
  const entrada = (servicoId: string, nome: string, descricao: string | null, atividade: string | null) => {
    const existente = porServico.get(servicoId);
    if (existente) return existente;
    const novo = { nome, descricao, atividade, opcoes: [] as OpcaoAtendimento[] };
    porServico.set(servicoId, novo);
    return novo;
  };
  for (const servico of agenda?.servicos ?? []) {
    entrada(servico.id, servico.nome, servico.descricao, servico.atividade.nome).opcoes.push({
      chave: `propria:${servico.id}`,
      tipo: "propria",
      nome: prestador.nomeExibicao,
      papel: prestador.ehEmpresa ? "Empresa" : "Profissional",
      fotoUrl: prestador.fotoUrl,
      precoCentavos: servico.precoCentavos,
      duracaoMinutos: servico.duracaoMinutos,
      servicoId: servico.id,
      identidadeId: agenda?.identidadeId ?? prestador.identidadeId,
      ofertaId: null,
      vinculoId: null,
    });
  }
  for (const servico of equipe?.servicos ?? []) {
    const alvo = entrada(servico.servicoId, servico.nome, servico.descricao, servico.grupo ?? null);
    for (const oferta of servico.ofertas) {
      alvo.opcoes.push({
        chave: `equipe:${oferta.id}`,
        tipo: "equipe",
        nome: oferta.profissional.nomeExibicao,
        papel: "Profissional",
        fotoUrl: oferta.profissional.fotoUrl ?? null,
        precoCentavos: oferta.precoCentavos,
        duracaoMinutos: oferta.duracaoMinutos,
        servicoId: oferta.servicoId,
        identidadeId: oferta.profissional.identidadeId,
        ofertaId: oferta.id,
        vinculoId: oferta.vinculoId,
      });
    }
  }
  return [...porServico.entries()]
    .filter(([, item]) => item.opcoes.length > 0)
    .map(([servicoId, item]) => {
      const opcoes = [...item.opcoes].sort(porPrecoENome);
      const [primeira] = opcoes as [OpcaoAtendimento, ...OpcaoAtendimento[]];
      return {
        servicoId,
        nome: item.nome,
        descricao: item.descricao,
        atividade: item.atividade,
        opcoes,
        menorPrecoCentavos: primeira.precoCentavos,
        precosDiferentes: opcoes.some((opcao) => opcao.precoCentavos !== primeira.precoCentavos),
        duracaoMinutos: primeira.duracaoMinutos,
      };
    });
}

/** "R$ 40,00" ou "A partir de R$ 40,00" (o menor preço realmente disponível). */
export const textoDoPreco = (centavos: number, aPartirDe: boolean) => (aPartirDe ? `A partir de ${formatarPrecoCentavos(centavos)}` : formatarPrecoCentavos(centavos));

export const textoDaDuracao = (minutos: number) => formatarDuracaoMinutos(minutos);

export type CardDoCarrossel = { chave: typeof QUALQUER; nome: string; papel: string; precoCentavos: number; aPartirDe: boolean } | (OpcaoAtendimento & { aPartirDe: false });

/**
 * Os cards de "Com quem deseja agendar?": só PROFISSIONAIS vinculados, com "Qualquer profissional" primeiro. A
 * própria empresa nunca vira card — a agenda dela entra na disponibilidade de "Qualquer profissional" (e continua
 * marcada como dela na confirmação). Sem profissional para o serviço, lista vazia: a seção some.
 */
export function cardsDoCarrossel(servico: ServicoParaContratar): CardDoCarrossel[] {
  const profissionais = servico.opcoes.filter((opcao) => opcao.tipo === "equipe").map((opcao) => ({ ...opcao, aPartirDe: false as const }));
  if (profissionais.length === 0) return [];
  return [{ chave: QUALQUER, nome: "Qualquer profissional", papel: "", precoCentavos: servico.menorPrecoCentavos, aPartirDe: servico.precosDiferentes }, ...profissionais];
}

/** Há escolha de profissional a fazer? (Empresa sem vinculados ou profissional independente: não.) */
export const temEscolhaDeProfissional = (servico: ServicoParaContratar) => servico.opcoes.some((opcao) => opcao.tipo === "equipe");

/** Começa em "Qualquer profissional": todas as opções reais, sem esconder disponibilidade; o cliente pode trocar. */
export const escolhaInicial = (servico: ServicoParaContratar): EscolhaProfissional | null => (servico.opcoes.length > 0 ? QUALQUER : null);

/** Pesquisa de serviço pelo nome, quando a lista é longa (filtra durante a digitação, sem acento). */
export const SERVICOS_PARA_PESQUISA = 6;
export function filtrarServicos(servicos: readonly ServicoParaContratar[], termo: string): ServicoParaContratar[] {
  const alvo = semAcento(termo.trim());
  return alvo ? servicos.filter((servico) => semAcento(`${servico.nome} ${servico.atividade ?? ""}`).includes(alvo)) : [...servicos];
}

/** As opções cujas disponibilidades valem para a escolha ("Qualquer profissional" reúne todas). */
export function opcoesDaEscolha(servico: ServicoParaContratar, escolha: EscolhaProfissional | null): OpcaoAtendimento[] {
  if (!escolha) return [];
  if (escolha === QUALQUER) return servico.opcoes;
  return servico.opcoes.filter((opcao) => opcao.chave === escolha);
}

/** Procurar pelo nome quando a equipe é grande (sem acento, em qualquer parte do nome). */
export const PROFISSIONAIS_PARA_PESQUISA = 6;
export function filtrarCards(cards: readonly CardDoCarrossel[], termo: string): CardDoCarrossel[] {
  const alvo = semAcento(termo.trim());
  if (!alvo) return [...cards];
  return cards.filter((card) => card.chave === QUALQUER || semAcento(card.nome).includes(alvo));
}

/* ---------- Dias ---------- */

export interface Janela {
  primeiraData: DataLocal;
  ultimaData: DataLocal;
}

/** A janela que cobre as opções escolhidas (agenda própria e equipe podem ter janelas diferentes). */
export function janelaDasOpcoes(opcoes: readonly OpcaoAtendimento[], agenda: Janela | null, equipe: Janela | null): Janela | null {
  const janelas = [...(opcoes.some((opcao) => opcao.tipo === "propria") && agenda ? [agenda] : []), ...(opcoes.some((opcao) => opcao.tipo === "equipe") && equipe ? [equipe] : [])];
  if (janelas.length === 0) return null;
  return { primeiraData: janelas.map((j) => j.primeiraData).sort()[0] as DataLocal, ultimaData: janelas.map((j) => j.ultimaData).sort().at(-1) as DataLocal };
}

/** Todos os dias da janela, para a faixa horizontal. */
export function diasDaFaixa({ primeiraData, ultimaData }: Janela): DataLocal[] {
  const dias: DataLocal[] = [];
  for (let data = primeiraData; data <= ultimaData && dias.length < 400; data = somarDias(data, 1)) dias.push(data);
  return dias;
}

/** Os meses ("AAAA-MM") que a janela toca: o que se pergunta às rotas `/dias?mes=`. */
export const mesesDaFaixa = (dias: readonly DataLocal[]) => [...new Set(dias.map((dia) => dia.slice(0, 7)))];

/** A união dos dias com horário de várias opções; "erro" só se nenhuma respondeu. */
export function unirDias(respostas: readonly (ReadonlySet<DataLocal> | "erro")[]): ReadonlySet<DataLocal> | "erro" {
  const lidas = respostas.filter((resposta): resposta is ReadonlySet<DataLocal> => resposta !== "erro");
  if (lidas.length === 0 && respostas.length > 0) return "erro";
  return new Set(lidas.flatMap((lida) => [...lida]));
}

const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
export const diaDaSemana = (data: DataLocal) => DIAS_SEMANA[new Date(`${data}T12:00:00Z`).getUTCDay()] ?? "";
export const numeroDoDia = (data: DataLocal) => data.slice(8, 10);
export const mesEAno = (data: DataLocal) => `${MESES[Number(data.slice(5, 7)) - 1] ?? ""} ${data.slice(0, 4)}`;

/** O mês em destaque: o da data ESCOLHIDA; sem escolha, o do primeiro dia à vista. */
export const mesDeReferencia = (selecionado: DataLocal | null, primeiroAVista: DataLocal) => mesEAno(selecionado ?? primeiroAVista);

/** "Dez": a marca do mês no começo de cada mês da faixa (separa o mês anterior do seguinte). */
export const abreviacaoDoMes = (data: DataLocal) => (MESES[Number(data.slice(5, 7)) - 1] ?? "").slice(0, 3);

/** O primeiro dia de cada mês da faixa: o destino das setas de mês. */
export const iniciosDosMeses = (dias: readonly DataLocal[]) => dias.filter((dia, indice) => indice === 0 || dia.slice(0, 7) !== dias[indice - 1]?.slice(0, 7));

/* ---------- Horários ---------- */

export type HorarioParaContratar = HorarioDisponivel & { opcao: OpcaoAtendimento };

/**
 * Os horários de UM dia, unidos entre as opções: cada início aparece uma vez, com a opção que o atende — a de
 * menor preço (depois, a primeira na ordem dos cards). É assim que "Qualquer profissional" diz, ANTES de confirmar,
 * quem atende e por quanto.
 */
export function unirHorarios(porOpcao: readonly { opcao: OpcaoAtendimento; horarios: readonly HorarioDisponivel[] }[]): HorarioParaContratar[] {
  const porInicio = new Map<string, HorarioParaContratar>();
  for (const { opcao, horarios } of porOpcao) {
    for (const horario of horarios) {
      const atual = porInicio.get(horario.inicio);
      if (!atual || opcao.precoCentavos < atual.opcao.precoCentavos) porInicio.set(horario.inicio, { ...horario, opcao });
    }
  }
  return [...porInicio.values()].sort((a, b) => a.inicio.localeCompare(b.inicio));
}

export type Periodo = "manha" | "tarde" | "noite";
export const ROTULO_PERIODO: Record<Periodo, string> = { manha: "Manhã", tarde: "Tarde", noite: "Noite" };

/** O período de um horário local ("09:30"): manhã até 11:59, tarde até 17:59, noite depois. */
export const periodoDoHorario = (hora: string): Periodo => (hora < "12:00" ? "manha" : hora < "18:00" ? "tarde" : "noite");

/** Os horários agrupados por período, na ordem do dia; só os períodos que têm horário. */
export function horariosPorPeriodo<T extends { hora: string }>(horarios: readonly T[]): { periodo: Periodo; rotulo: string; horarios: T[] }[] {
  return (["manha", "tarde", "noite"] as const).map((periodo) => ({ periodo, rotulo: ROTULO_PERIODO[periodo], horarios: horarios.filter((horario) => periodoDoHorario(horario.hora) === periodo) })).filter((grupo) => grupo.horarios.length > 0);
}

/** Abertos por padrão: o primeiro período com horário e o do horário escolhido (a seleção nunca fica escondida). */
export function periodosAbertos(grupos: readonly { periodo: Periodo }[], horaEscolhida: string | null): Set<Periodo> {
  const abertos = new Set<Periodo>(grupos[0] ? [grupos[0].periodo] : []);
  if (horaEscolhida) abertos.add(periodoDoHorario(horaEscolhida));
  return abertos;
}

/**
 * HOJE SEM HORÁRIO, COM FILA: hoje está na janela, sem horário livre para o serviço, e a fila aceita este serviço (na
 * empresa com equipe, só serviço feito por profissional vinculado). Nesse caso o dia de hoje continua TOCÁVEL na faixa
 * — é como o cliente diz "quero hoje" — e, escolhido, mostra a fila no lugar dos horários (nada a agendar). Ao
 * escolher outro dia, a fila some. A fila existente avisa quando o cliente é CHAMADO, não quando um horário é liberado.
 */
export function filaDeHojeVisivel(params: { servico: ServicoParaContratar | null; janela: Janela | null; diasComHorario: ReadonlySet<DataLocal> | "erro" | null; empresaComEquipe: boolean }): boolean {
  const { servico, janela, diasComHorario, empresaComEquipe } = params;
  if (!servico || !janela || !(diasComHorario instanceof Set) || diasComHorario.has(janela.primeiraData)) return false;
  return empresaComEquipe ? temEscolhaDeProfissional(servico) : servico.opcoes.some((opcao) => opcao.tipo === "propria");
}

/** A escolha anterior continua valendo com a lista nova? Senão, é descartada (nada inválido fica selecionado). */
export const horarioAindaValido = (horarios: readonly HorarioParaContratar[] | null, inicio: string | null) => Boolean(inicio && horarios?.some((horario) => horario.inicio === inicio));

/* ---------- Resumo e confirmação ---------- */

/** "claudia · 01/12 às 09:30 · 30 min". */
export const linhaDoResumo = (horario: HorarioParaContratar, data: DataLocal) => `${horario.opcao.nome} · ${data.slice(8, 10)}/${data.slice(5, 7)} às ${horario.hora} · ${textoDaDuracao(horario.opcao.duracaoMinutos)}`;

export type Confirmacao = { rota: "propria"; entrada: ConfirmarAgendamentoEntrada } | { rota: "equipe"; entrada: AgendarNaEmpresaEntrada };

/**
 * A confirmação vai pela rota que JÁ existe para a opção: agenda própria (`POST /agendamentos`) ou equipe
 * (`POST /agendamentos/equipe`). "Qualquer profissional" marca com quem tem o horário e avisa a empresa que pode
 * ser outro (`aceitaOutroProfissional`), como o "Pode ser com outro profissional" de antes.
 */
export function confirmacaoDe(params: { horario: HorarioParaContratar; prestadorIdentidadeId: string; idCliente: string; observacao: string; aceitaOutro: boolean }): Confirmacao {
  const { horario, prestadorIdentidadeId, idCliente, aceitaOutro } = params;
  const observacao = params.observacao.trim() ? { observacao: params.observacao.trim() } : {};
  if (horario.opcao.tipo === "equipe" && horario.opcao.ofertaId) {
    return { rota: "equipe", entrada: { idCliente, empresaIdentidadeId: prestadorIdentidadeId, ofertaId: horario.opcao.ofertaId, inicio: horario.inicio, ...observacao, ...(aceitaOutro ? { aceitaOutroProfissional: true } : {}) } };
  }
  return { rota: "propria", entrada: { idCliente, profissionalIdentidadeId: horario.opcao.identidadeId, servicoId: horario.opcao.servicoId, inicio: horario.inicio, ...observacao } };
}

/** O ícone do card do serviço, pelo nome e a atividade (nunca emoji). */
export function iconeDoServico(servico: Pick<ServicoParaContratar, "nome" | "atividade">): "tesoura" | "servico" {
  return /(corte|cabelo|barba|degrad|franja|tesoura|penteado|escova)/i.test(`${servico.nome} ${servico.atividade ?? ""}`) ? "tesoura" : "servico";
}
