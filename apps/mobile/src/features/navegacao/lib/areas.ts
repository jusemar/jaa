import { capacidadesDaEmpresaOperavel, rotuloDoCatalogo, segmentoDaEmpresaOperavel, type CapacidadeConta, type CapacidadeEmpresa } from "@jaa/contratos";

/*
 * ÁREAS DO APP — as mesmas regras da Web (`apps/web/src/components/navegacao/areas.ts`):
 * agindo como PESSOA, o Jaa é um mensageiro (Conversas, Contatos, Perfil) e as outras áreas aparecem
 * pelas CAPACIDADES da conta: Entregas (entregadora, mesmo só convidada), Profissional (tem Perfil
 * Profissional) e Agenda. Agindo como EMPRESA ficam as cinco áreas de operação; a identidade OFICIAL
 * só conversa. Não é filtro de permissão: a API autoriza cada chamada de qualquer forma.
 */

export type IdArea = "conversas" | "contatos" | "entregas" | "profissional" | "agenda" | "vinculos" | "perfil" | "pedidos" | "produtos" | "logistica" | "equipe";

// A ROTA (arquivo em `app/(abas)`) de cada área.
export const ROTA_DA_AREA: Record<IdArea, string> = {
  conversas: "index",
  contatos: "contatos",
  entregas: "entrega",
  profissional: "profissional",
  agenda: "agenda",
  vinculos: "vinculos",
  perfil: "perfil",
  pedidos: "pedidos",
  produtos: "produtos",
  logistica: "logistica",
  equipe: "equipe",
};

export const ROTULO_DA_AREA: Record<IdArea, string> = {
  conversas: "Conversas",
  contatos: "Contatos",
  entregas: "Entregas",
  profissional: "Profissional",
  agenda: "Agenda",
  vinculos: "Empresas",
  perfil: "Perfil",
  pedidos: "Pedidos",
  produtos: "Produtos",
  logistica: "Logística",
  equipe: "Equipe",
};

export const DESCRICAO_DA_AREA: Record<IdArea, string> = {
  conversas: "Suas conversas no Jaaa",
  contatos: "Sua agenda e a pesquisa no Jaaa",
  entregas: "Convites e entregas atribuídas a você",
  profissional: "Suas atividades, onde você atende e como encontram você",
  agenda: "Seus atendimentos, regras e bloqueios",
  vinculos: "Empresas em que você atende: convites, propostas e condições",
  perfil: "Seu perfil, status, privacidade e conta",
  pedidos: "Pedidos recebidos e a próxima ação de cada um",
  produtos: "Catálogo e categorias da empresa",
  logistica: "Entregadores, saídas, base e zonas",
  equipe: "Profissionais da empresa e a agenda da equipe",
};

export interface CapacidadesNavegacao {
  entregas?: boolean;
  profissional?: boolean;
  agenda?: boolean;
  // A agenda está recebendo agendamentos (a aba existe também desativada: histórico e reativar).
  agendaAtiva?: boolean;
  // Atende (ou negocia atender) por empresas: a área "Empresas".
  vinculos?: boolean;
}

/**
 * Capacidades da conta → áreas opcionais. `null` = o contexto não pôde ser lido: Entregas continua à
 * vista (como sempre esteve), para uma falha de rede nunca esconder um convite ou uma entrega em curso.
 * Profissional vale em qualquer estado (pausado/pendente). Agenda: a capacidade `agenda` DA IDENTIDADE
 * ATUANTE (pessoal ou empresarial), em qualquer estado (desativada continua acessível: histórico,
 * configuração e reativar) — cada identidade tem a SUA, e a de uma nunca vale para outra.
 * `agenda_profissional` (compatibilidade, sem `identidadeId`) não decide nada aqui. A mesma regra da Web.
 */
export function capacidadesDeNavegacao(capacidades: readonly CapacidadeConta[] | null, identidadeAtuanteId: string | null = null): CapacidadesNavegacao {
  if (capacidades === null) return { entregas: true };
  const tem = (tipo: CapacidadeConta["tipo"]) => capacidades.some((capacidade) => capacidade.tipo === tipo);
  const agenda = identidadeAtuanteId ? capacidades.find((capacidade) => capacidade.tipo === "agenda" && capacidade.identidadeId === identidadeAtuanteId) : undefined;
  return { entregas: tem("entregador_empresa"), profissional: tem("perfil_profissional"), agenda: Boolean(agenda), agendaAtiva: agenda?.estado === "ativa", vinculos: tem("vinculo_profissional") };
}

// Só o que decide a navegação: o tipo da identidade atuante, se ela é OFICIAL e as capacidades da empresa (leitura tolerante).
type EmpresaParaAreas = { capacidades?: readonly string[] | undefined; segmento?: string | null | undefined };
type IdentidadeParaAreas = { tipo: "pessoal" } | { tipo: "empresarial"; oficial?: string | undefined; empresa?: EmpresaParaAreas };

// Área da empresa → capacidade que ela exige (mesma tabela da Web). Conversas e Perfil são de toda empresa.
const CAPACIDADE_DA_AREA: Partial<Record<IdArea, CapacidadeEmpresa>> = { pedidos: "pedidos", produtos: "catalogo", logistica: "entrega", agenda: "agenda", equipe: "equipe" };

export function areasDaIdentidade(identidade: IdentidadeParaAreas | null, capacidades: CapacidadesNavegacao = {}): IdArea[] {
  if (identidade?.tipo === "empresarial") {
    if (identidade.oficial) return ["conversas"];
    const daEmpresa = capacidadesDaEmpresaOperavel(identidade.empresa ?? {});
    const tem = (area: IdArea) => {
      const exigida = CAPACIDADE_DA_AREA[area];
      return !exigida || daEmpresa.includes(exigida);
    };
    // A Agenda DA EMPRESA (a dela, nunca a pessoal de quem opera), antes do Perfil — só com a capacidade.
    // A Equipe (profissionais e a agenda de todos) logo depois da Agenda — só com a capacidade `equipe`.
    // Com EQUIPE, a Agenda é a unificada dos atendimentos dos profissionais: aparece mesmo antes da agenda própria.
    const candidatas: IdArea[] = ["conversas", "pedidos", "produtos", "logistica", ...(capacidades.agenda || daEmpresa.includes("equipe") ? (["agenda"] as const) : []), "equipe", "perfil"];
    return candidatas.filter(tem);
  }
  return [
    "conversas",
    "contatos",
    ...(capacidades.entregas ? (["entregas"] as const) : []),
    ...(capacidades.profissional ? (["profissional"] as const) : []),
    ...(capacidades.agenda ? (["agenda"] as const) : []),
    ...(capacidades.vinculos ? (["vinculos"] as const) : []),
    "perfil",
  ];
}

/*
 * BARRA INFERIOR: no máximo 5 posições (o limite da barra nativa; com 6 os rótulos ficam ilegíveis).
 * Com mais áreas, as 4 mais usadas no dia a dia ficam na barra e o resto vai para "Mais" — nenhuma
 * área some, só muda de lugar. Sai primeiro o que é CONFIGURAÇÃO (Profissional, depois Perfil).
 */
export const MAXIMO_ITENS_BARRA = 5;

const SAI_PRIMEIRO_DA_BARRA: readonly IdArea[] = ["profissional", "vinculos", "perfil", "produtos", "logistica", "equipe", "entregas", "agenda", "pedidos", "contatos"];

export function dividirBarraInferior(areas: readonly IdArea[], maximo = MAXIMO_ITENS_BARRA): { visiveis: IdArea[]; excedentes: IdArea[] } {
  if (areas.length <= maximo) return { visiveis: [...areas], excedentes: [] };
  // Uma posição fica para o "Mais".
  const sobra = areas.length - (maximo - 1);
  const prioridade = (area: IdArea) => {
    const posicao = SAI_PRIMEIRO_DA_BARRA.indexOf(area);
    return posicao === -1 ? SAI_PRIMEIRO_DA_BARRA.length : posicao;
  };
  const saem = new Set([...areas].sort((a, b) => prioridade(a) - prioridade(b)).slice(0, sobra));
  return { visiveis: areas.filter((area) => !saem.has(area)), excedentes: areas.filter((area) => saem.has(area)) };
}

export const ehIdArea = (valor: unknown): valor is IdArea => typeof valor === "string" && valor in ROTA_DA_AREA;

/** O nome da área na barra e no "Mais": a de produtos diz "Cardápio" em Alimentação (mesma capacidade `catalogo`). */
export function rotuloDaArea(area: IdArea, identidade: IdentidadeParaAreas | null): string {
  if (area === "produtos" && identidade?.tipo === "empresarial") return rotuloDoCatalogo(segmentoDaEmpresaOperavel(identidade.empresa ?? {}));
  return ROTULO_DA_AREA[area];
}
