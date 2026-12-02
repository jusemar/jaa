import { clienteExternoEntradaSchema, formatarDuracaoMinutos, type AgendaPublica, type EquipePublica } from "@jaa/contratos";

/*
 * AGENDAR CLIENTE (quem administra marca alguém: o profissional na própria agenda ou a recepção pela equipe) —
 * regras de TELA, puras; o MESMO arquivo na Web e no app. Os dados vêm das rotas de sempre (agenda pública da
 * identidade ou equipe pública da empresa) e são só NORMALIZADOS aqui para uma tela única: serviço → (profissional)
 * → horário → cliente. Nada de preço, duração ou disponibilidade é calculado aqui: tudo é o que o servidor devolveu
 * (na equipe, o preço e a duração NEGOCIADOS de cada vínculo).
 */

export interface ProfissionalDaOpcao {
  // Equipe: o vínculo; agenda própria: a própria identidade.
  chave: string;
  identidadeId: string;
  nome: string;
  fotoUrl: string | null;
}

/** O que efetivamente se agenda: um serviço com UM profissional (o id é o do serviço da agenda ou a oferta do vínculo). */
export interface OpcaoAgendavel {
  id: string;
  servicoNome: string;
  grupo: string | null;
  precoCentavos: number;
  duracaoMinutos: number;
  profissional: ProfissionalDaOpcao;
}

export interface ServicoParaAgendar {
  chave: string;
  nome: string;
  descricao: string | null;
  grupo: string | null;
  opcoes: OpcaoAgendavel[];
}

export interface ProfissionalParaAgendar extends ProfissionalDaOpcao {
  opcoes: OpcaoAgendavel[];
}

export interface CatalogoParaAgendar {
  servicos: ServicoParaAgendar[];
  profissionais: ProfissionalParaAgendar[];
  primeiraData: string;
  ultimaData: string;
}

/** Agenda própria: um profissional só (quem está agendando), os serviços dele agrupados pelas atividades (grupos). */
export function catalogoDaAgenda(agenda: AgendaPublica, eu: { identidadeId: string; nome: string; fotoUrl: string | null }): CatalogoParaAgendar {
  const profissional: ProfissionalDaOpcao = { chave: eu.identidadeId, identidadeId: eu.identidadeId, nome: eu.nome, fotoUrl: eu.fotoUrl };
  const opcoes = agenda.servicos.map((servico) => ({ id: servico.id, servicoNome: servico.nome, grupo: servico.atividade.nome, precoCentavos: servico.precoCentavos, duracaoMinutos: servico.duracaoMinutos, profissional }));
  return {
    servicos: agenda.servicos.map((servico, indice) => ({ chave: servico.id, nome: servico.nome, descricao: servico.descricao, grupo: servico.atividade.nome, opcoes: [opcoes[indice] as OpcaoAgendavel] })),
    profissionais: [{ ...profissional, opcoes }],
    primeiraData: agenda.primeiraData,
    ultimaData: agenda.ultimaData,
  };
}

/** Equipe: cada serviço com QUEM o faz (oferta vigente de cada vínculo ativo, com o preço/duração negociados). */
export function catalogoDaEquipe(equipe: EquipePublica): CatalogoParaAgendar {
  const pessoa = (item: { vinculoId: string; identidadeId: string; nomeExibicao: string; fotoUrl?: string | null | undefined }): ProfissionalDaOpcao => ({
    chave: item.vinculoId,
    identidadeId: item.identidadeId,
    nome: item.nomeExibicao,
    fotoUrl: item.fotoUrl ?? null,
  });
  const grupoDoServico = new Map(equipe.servicos.map((servico) => [servico.servicoId, servico.grupo ?? null]));
  return {
    servicos: equipe.servicos.map((servico) => ({
      chave: servico.servicoId,
      nome: servico.nome,
      descricao: servico.descricao,
      grupo: servico.grupo ?? null,
      opcoes: servico.ofertas.map((oferta) => ({ id: oferta.id, servicoNome: oferta.nome, grupo: servico.grupo ?? null, precoCentavos: oferta.precoCentavos, duracaoMinutos: oferta.duracaoMinutos, profissional: pessoa(oferta.profissional) })),
    })),
    profissionais: equipe.profissionais.map((profissional) => ({
      ...pessoa(profissional),
      opcoes: profissional.ofertas.map((oferta) => ({ id: oferta.id, servicoNome: oferta.nome, grupo: grupoDoServico.get(oferta.servicoId) ?? null, precoCentavos: oferta.precoCentavos, duracaoMinutos: oferta.duracaoMinutos, profissional: pessoa(profissional) })),
    })),
    primeiraData: equipe.primeiraData,
    ultimaData: equipe.ultimaData,
  };
}

const normalizar = (texto: string) => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();

/** Pesquisa por nome, descrição ou grupo do serviço (sem acento nem maiúscula). */
export function filtrarServicos<T extends { nome: string; descricao?: string | null; grupo: string | null }>(servicos: readonly T[], termo: string): T[] {
  const alvo = normalizar(termo);
  if (!alvo) return [...servicos];
  return servicos.filter((servico) => normalizar(`${servico.nome} ${servico.descricao ?? ""} ${servico.grupo ?? ""}`).includes(alvo));
}

export function filtrarProfissionais<T extends { nome: string }>(profissionais: readonly T[], termo: string): T[] {
  const alvo = normalizar(termo);
  return alvo ? profissionais.filter((profissional) => normalizar(profissional.nome).includes(alvo)) : [...profissionais];
}

/** Grupos na ordem em que aparecem (a ordem do servidor); sem grupo, num bloco "Outros serviços" no fim. */
export function agruparPorGrupo<T extends { grupo: string | null }>(itens: readonly T[]): { grupo: string | null; itens: T[] }[] {
  const grupos = new Map<string | null, T[]>();
  for (const item of itens) grupos.set(item.grupo, [...(grupos.get(item.grupo) ?? []), item]);
  return [...grupos.entries()].sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : 0)).map(([grupo, lista]) => ({ grupo, itens: lista }));
}

/** "R$ 40,00" ou, com preços diferentes por profissional, "R$ 35,00 a R$ 45,00". */
export function faixaDePreco(opcoes: readonly { precoCentavos: number }[], formatar: (centavos: number) => string): string {
  const precos = opcoes.map((opcao) => opcao.precoCentavos);
  const menor = Math.min(...precos);
  const maior = Math.max(...precos);
  return menor === maior ? formatar(menor) : `${formatar(menor)} a ${formatar(maior)}`;
}

/** "30 min" ou "30 min a 45 min". */
export function faixaDeDuracao(opcoes: readonly { duracaoMinutos: number }[]): string {
  const duracoes = opcoes.map((opcao) => opcao.duracaoMinutos);
  const menor = Math.min(...duracoes);
  const maior = Math.max(...duracoes);
  return menor === maior ? formatarDuracaoMinutos(menor) : `${formatarDuracaoMinutos(menor)} a ${formatarDuracaoMinutos(maior)}`;
}

/* ---------- Etapas ---------- */

export type EtapaAgendar = "servico" | "profissional" | "horario" | "cliente";
export type CaminhoAgendar = "servico" | "profissional";

export const ROTULO_ETAPA: Record<EtapaAgendar, string> = { servico: "Serviço", profissional: "Profissional", horario: "Horário", cliente: "Cliente" };

/** A ordem das etapas: agenda própria não escolhe profissional; na equipe, pelo serviço ou pelo profissional. */
export function etapasDoFluxo(comEquipe: boolean, caminho: CaminhoAgendar): EtapaAgendar[] {
  if (!comEquipe) return ["servico", "horario", "cliente"];
  return caminho === "servico" ? ["servico", "profissional", "horario", "cliente"] : ["profissional", "servico", "horario", "cliente"];
}

/* ---------- Cliente ---------- */

export type ClienteEscolhido = { tipo: "conta"; identidadeId: string; nome: string; nomeUsuario: string } | { tipo: "externo"; nome: string; telefone: string | null };

/** Cliente sem conta: as MESMAS regras do contrato (nome obrigatório, telefone opcional e válido). */
export function lerClienteExterno(nome: string, telefone: string): { ok: true; cliente: { nome: string; telefone: string | null } } | { ok: false; erros: { nome?: string; telefone?: string } } {
  const lido = clienteExternoEntradaSchema.safeParse({ nome, telefone });
  if (lido.success) return { ok: true, cliente: { nome: lido.data.nome, telefone: lido.data.telefone ?? null } };
  const erros: { nome?: string; telefone?: string } = {};
  for (const problema of lido.error.issues) {
    const campo = problema.path[0];
    if ((campo === "nome" || campo === "telefone") && !erros[campo]) erros[campo] = problema.message;
  }
  return { ok: false, erros };
}

/** Telefone enquanto se digita: "(31) 99999-8888" (só dígitos guardados de verdade, no envio). */
export function mascararTelefone(texto: string): string {
  const digitos = texto.replace(/\D/g, "").slice(0, 11);
  if (digitos.length <= 2) return digitos.length ? `(${digitos}` : "";
  const ddd = digitos.slice(0, 2);
  const numero = digitos.slice(2);
  if (numero.length <= 4) return `(${ddd}) ${numero}`;
  const corte = numero.length === 9 ? 5 : 4;
  return `(${ddd}) ${numero.slice(0, corte)}-${numero.slice(corte)}`;
}

const DIAS_SEMANA = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];

/** "2026-11-30" → "Segunda-feira, 30/11". */
export function rotuloDiaCompleto(data: string): string {
  const dia = new Date(`${data}T12:00:00Z`).getUTCDay();
  return `${DIAS_SEMANA[dia] ?? ""}, ${data.slice(8, 10)}/${data.slice(5, 7)}`;
}
