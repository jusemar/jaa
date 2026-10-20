import { somarDias, type CodigoErroApi, type DataLocal } from "@jaa/contratos";

/*
 * AGENDAR — regras de TELA, puras e testáveis. Nenhuma regra de negócio: a janela de datas, os serviços
 * e os horários vêm da API pública, e só a confirmação no servidor cria o agendamento.
 * Mesmo arquivo no Mobile (menos o armazenamento da sessão, que só a Web usa).
 */

export interface ProfissionalDoAgendar {
  identidadeId: string;
  nomeExibicao: string;
  nomeUsuario: string;
}

/** Quem o PROFISSIONAL está agendando (uma pessoa com conta no Jaaa): o mesmo formato público. */
export type ClienteDoAgendar = ProfissionalDoAgendar;

/**
 * Quem pode ser escolhido como cliente: PESSOAS (empresa não marca horário), nunca o próprio
 * profissional, sem repetir quem aparece nos Contatos e na busca ao mesmo tempo. O servidor confere.
 */
export function candidatosACliente(
  identidades: ReadonlyArray<{ identidadeId: string; tipo: "pessoal" | "empresarial"; nomeExibicao: string; nomeUsuario: string }>,
  euIdentidadeId: string,
): ClienteDoAgendar[] {
  const vistos = new Set<string>();
  const lista: ClienteDoAgendar[] = [];
  for (const { identidadeId, tipo, nomeExibicao, nomeUsuario } of identidades) {
    if (tipo !== "pessoal" || identidadeId === euIdentidadeId || vistos.has(identidadeId)) continue;
    vistos.add(identidadeId);
    lista.push({ identidadeId, nomeExibicao, nomeUsuario });
  }
  return lista;
}

/* ---------- Calendário (só dentro da janela que a API devolveu) ---------- */

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export interface MesDoCalendario {
  ano: number;
  mes: number; // 1–12
}

// "Outubro de 2026" (só a primeira letra maiúscula).
export const rotuloMes = ({ ano, mes }: MesDoCalendario) => {
  const nome = MESES[mes - 1] ?? "";
  return `${nome.charAt(0).toUpperCase()}${nome.slice(1)} de ${ano}`;
};

const doisDigitos = (valor: number) => String(valor).padStart(2, "0");

/** Os meses que a janela alcança, do primeiro ao último. */
export function mesesDaJanela(primeiraData: DataLocal, ultimaData: DataLocal): MesDoCalendario[] {
  const meses: MesDoCalendario[] = [];
  let ano = Number(primeiraData.slice(0, 4));
  let mes = Number(primeiraData.slice(5, 7));
  const fim = Number(ultimaData.slice(0, 4)) * 12 + Number(ultimaData.slice(5, 7));
  while (ano * 12 + mes <= fim) {
    meses.push({ ano, mes });
    mes += 1;
    if (mes > 12) {
      mes = 1;
      ano += 1;
    }
  }
  return meses;
}

/**
 * Os meses que o CALENDÁRIO deixa ver: os da janela e mais UM depois dela, todo fora do período. Assim as
 * setas sempre funcionam e quem chega ao fim da janela vê que a agenda continua — só não abre ainda.
 */
export function mesesDoCalendario(primeiraData: DataLocal, ultimaData: DataLocal): MesDoCalendario[] {
  const meses = mesesDaJanela(primeiraData, ultimaData);
  const ultimo = meses.at(-1);
  if (!ultimo) return meses;
  return [...meses, ultimo.mes === 12 ? { ano: ultimo.ano + 1, mes: 1 } : { ano: ultimo.ano, mes: ultimo.mes + 1 }];
}

// O mês começa depois do último dia aberto para marcação (inteiro fora do período).
const mesDepoisDaJanela = (mes: MesDoCalendario, ultimaData: DataLocal) => `${mes.ano}-${String(mes.mes).padStart(2, "0")}-01` > ultimaData;

/** Semanas do mês, de domingo a sábado; `null` = casa vazia antes do dia 1 ou depois do último. */
export function semanasDoMes({ ano, mes }: MesDoCalendario): Array<Array<DataLocal | null>> {
  const primeiro = `${ano}-${doisDigitos(mes)}-01`;
  const recuo = new Date(`${primeiro}T12:00:00Z`).getUTCDay();
  const dias: Array<DataLocal | null> = Array.from({ length: recuo }, () => null);
  for (let data = primeiro; data.slice(5, 7) === doisDigitos(mes); data = somarDias(data, 1)) dias.push(data);
  while (dias.length % 7 !== 0) dias.push(null);
  return Array.from({ length: dias.length / 7 }, (_, semana) => dias.slice(semana * 7, semana * 7 + 7));
}

export const dentroDaJanela = (data: DataLocal, primeiraData: DataLocal, ultimaData: DataLocal) => data >= primeiraData && data <= ultimaData;

/** "2026-10": o mês que se pergunta à API (`/dias?mes=`). */
export const chaveDoMes = ({ ano, mes }: MesDoCalendario) => `${ano}-${doisDigitos(mes)}`;

/**
 * Os dias do mês com horário, como o SERVIDOR respondeu para o serviço escolhido: `null` = ainda
 * perguntando; "erro" = sem a resposta (o dia continua tocável e os horários dele são consultados ao tocar).
 */
export type DiasComHorario = ReadonlySet<DataLocal> | "erro" | null;

export type SituacaoDoDia = "fora" | "verificando" | "com-horario" | "sem-horario";

/** Como o calendário mostra um dia. A tela não calcula disponibilidade: só lê a lista do servidor. */
export function situacaoDoDia(data: DataLocal, primeiraData: DataLocal, ultimaData: DataLocal, dias: DiasComHorario): SituacaoDoDia {
  if (!dentroDaJanela(data, primeiraData, ultimaData)) return "fora";
  if (dias === null) return "verificando";
  if (dias === "erro") return "com-horario";
  return dias.has(data) ? "com-horario" : "sem-horario";
}

export const diaTocavel = (situacao: SituacaoDoDia) => situacao === "com-horario";

/** O que o leitor de tela fala do dia, além da data: "seg, 19/10, sem horário". */
export function rotuloAcessivelDoDia(rotuloDaData: string, situacao: SituacaoDoDia, hoje = false): string {
  // "Hoje" é a primeira data da janela que a API devolveu (no fuso do profissional), não o relógio do aparelho.
  const data = hoje ? `hoje, ${rotuloDaData}` : rotuloDaData;
  if (situacao === "sem-horario") return `${data}, sem horário`;
  if (situacao === "fora") return `${data}, fora do período de agendamento`;
  if (situacao === "verificando") return `${data}, verificando`;
  return data;
}

/** Itens da legenda, na ordem do calendário (cada um com a mesma aparência do dia). */
export const LEGENDA_CALENDARIO = [
  { estado: "com-horario", rotulo: "Com horário" },
  { estado: "sem-horario", rotulo: "Sem horário" },
  { estado: "hoje", rotulo: "Hoje" },
  { estado: "fora", rotulo: "Fora do período" },
] as const;

/** Aviso abaixo do calendário quando o mês inteiro está sem horário (para não procurar dia a dia). */
export function avisoDoMes(mes: MesDoCalendario, dias: DiasComHorario, temProximoMes: boolean, ultimaData: DataLocal): string | null {
  // Mês inteiro depois da janela: é o LIMITE do profissional, não falta de horário nem ocupação.
  if (mesDepoisDaJanela(mes, ultimaData)) return `Fora do período de agendamento: as marcações vão até ${rotuloDiaMes(ultimaData)}.`;
  if (dias === null || dias === "erro" || dias.size > 0) return null;
  const nome = MESES[mes.mes - 1] ?? "";
  if (temProximoMes) return `Nenhum dia com horário para este serviço em ${nome}. Veja o próximo mês.`;
  // Último mês da janela: diz ATÉ QUANDO se marca (o profissional limita), para não parecer defeito.
  return `Nenhum dia com horário para este serviço até ${rotuloDiaMes(ultimaData)}, o último dia aberto para marcação.`;
}

/** "25/10". */
export const rotuloDiaMes = (data: DataLocal) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;

/**
 * As setas do mês ficam SEMPRE à vista (sumir parecia defeito); nas pontas do que o calendário deixa ver,
 * a seta daquele lado fica desabilitada. `mostrar` continua no resultado para quem já o lia.
 */
export function navegacaoDoMes(indice: number, totalDeMeses: number): { mostrar: boolean; anterior: boolean; proximo: boolean } {
  return { mostrar: true, anterior: indice > 0, proximo: indice < totalDeMeses - 1 };
}

/**
 * Mês com dias DEPOIS do último dia aberto (ex.: janela até 26/10 em outubro): diz por que 27–31 estão
 * cinza claro — é o limite de marcação, não falta de horário. Mês sem esses dias: nada a dizer.
 */
export function avisoDiasDepoisDaJanela(mes: MesDoCalendario, ultimaData: DataLocal): string | null {
  const chave = `${mes.ano}-${String(mes.mes).padStart(2, "0")}`;
  if (!ultimaData.startsWith(chave)) return null;
  const ultimoDoMes = new Date(Date.UTC(mes.ano, mes.mes, 0)).getUTCDate();
  if (Number(ultimaData.slice(8, 10)) >= ultimoDoMes) return null;
  return `Depois de ${rotuloDiaMes(ultimaData)} os dias ficam fora do período: ainda não abrem para marcação.`;
}

/** Linha sob o mês: até quando o profissional aceita marcação (o limite real das setas). */
export const textoLimiteDaJanela = (ultimaData: DataLocal) => `Marcações até ${rotuloDiaMes(ultimaData)}`;

/* ---------- Horário e confirmação ---------- */

/** O horário escolhido continua entre os que o servidor devolveu AGORA? (Nada é inventado na tela.) */
export const horarioContinuaLivre = (horarios: ReadonlyArray<{ inicio: string }>, inicio: string) => horarios.some((horario) => horario.inicio === inicio);

/**
 * Para onde a tela volta quando o servidor recusa a confirmação: horário ocupado → escolher outro
 * horário no MESMO dia; serviço deixou de ser agendável → escolher outro serviço. Outras recusas ficam
 * na revisão, com a mensagem do servidor.
 */
export function etapaAposRecusa(codigo: CodigoErroApi | null): "dia" | "servico" | "revisao" {
  if (codigo === "HORARIO_INDISPONIVEL") return "dia";
  if (codigo === "SERVICO_OFERECIDO_NAO_ENCONTRADO") return "servico";
  return "revisao";
}

export const AVISO_HORARIO_OCUPADO = "Esse horário acabou de ficar indisponível. Escolha outro.";
export const AVISO_SERVICO_INDISPONIVEL = "Este serviço não está mais disponível para agendamento. Escolha outro.";

/* ---------- Agendamento PENDENTE (visitante indo entrar/criar conta) ---------- */

/*
 * O que o visitante já escolheu, guardado NA SESSÃO DESTA ABA enquanto ele entra ou cria a conta: só
 * para voltar ao mesmo ponto. Não reserva nada (o servidor revalida tudo na confirmação) e expira.
 * Inclui a MESMA tentativa (`idCliente`): repetir a confirmação depois do login não duplica.
 */
const CHAVE_PENDENTE = "jaa:agendamento-pendente";
export const VALIDADE_PENDENTE_MS = 2 * 60 * 60 * 1000;

export interface AgendamentoPendente {
  profissional: ProfissionalDoAgendar;
  servicoId: string;
  data: string;
  inicio: string;
  hora: string;
  observacao: string;
  idCliente: string;
  salvoEm: number;
}

const texto = (valor: unknown): valor is string => typeof valor === "string";

// O que volta do armazenamento é tratado como entrada desconhecida: só passa o que tem a forma certa.
function comoPendente(valor: unknown): AgendamentoPendente | null {
  if (typeof valor !== "object" || valor === null) return null;
  const v = valor as Record<string, unknown>;
  const p = v.profissional as Record<string, unknown> | null | undefined;
  if (!p || typeof p !== "object" || !texto(p.identidadeId) || !texto(p.nomeExibicao) || !texto(p.nomeUsuario)) return null;
  if (![v.servicoId, v.data, v.inicio, v.hora, v.observacao, v.idCliente].every(texto) || typeof v.salvoEm !== "number") return null;
  return {
    profissional: { identidadeId: p.identidadeId, nomeExibicao: p.nomeExibicao, nomeUsuario: p.nomeUsuario },
    servicoId: v.servicoId as string,
    data: v.data as string,
    inicio: v.inicio as string,
    hora: v.hora as string,
    observacao: v.observacao as string,
    idCliente: v.idCliente as string,
    salvoEm: v.salvoEm,
  };
}

type Armazenamento = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function sessao(): Armazenamento | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function salvarPendente(pendente: AgendamentoPendente, armazenamento: Armazenamento | null = sessao()): void {
  try {
    armazenamento?.setItem(CHAVE_PENDENTE, JSON.stringify(pendente));
  } catch {
    // Sem armazenamento (aba privada, bloqueio): o fluxo continua aberto em memória, que é o caso comum.
  }
}

export function lerPendente(agora = Date.now(), armazenamento: Armazenamento | null = sessao()): AgendamentoPendente | null {
  try {
    const bruto = armazenamento?.getItem(CHAVE_PENDENTE);
    if (!bruto) return null;
    const lido = comoPendente(JSON.parse(bruto));
    if (!lido || agora - lido.salvoEm > VALIDADE_PENDENTE_MS) {
      armazenamento?.removeItem(CHAVE_PENDENTE);
      return null;
    }
    return lido;
  } catch {
    return null;
  }
}

export function limparPendente(armazenamento: Armazenamento | null = sessao()): void {
  try {
    armazenamento?.removeItem(CHAVE_PENDENTE);
  } catch {
    // Nada a limpar.
  }
}

// Serve para QUALQUER atividade do catálogo (diarista, eletricista, dentista…): nada de exemplo de uma profissão.
export const PLACEHOLDER_OBSERVACAO_CLIENTE = "Ex.: Alguma informação importante sobre o serviço.";
