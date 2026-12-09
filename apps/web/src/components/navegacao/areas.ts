import { capacidadesDaEmpresaOperavel, rotuloDoCatalogo, segmentoDaEmpresaOperavel, type CapacidadeConta, type CapacidadeEmpresa, type IdentidadeOperavel } from "@jaa/contratos";
import type { ComponentType, SVGProps } from "react";
import {
  IconeCaixa,
  IconeCalendario,
  IconeConversa,
  IconeEngrenagem,
  IconeEntrega,
  IconeLoja,
  IconeMaleta,
  IconeMapa,
  IconePedidos,
  IconePerfil,
  IconePessoas,
} from "@/components/ui/icones";

/*
 * ÁREAS DO APP — a lista de telas depende de QUEM a pessoa está sendo agora e do que ela TEM.
 *
 * Agindo como PESSOA, o Jaa é um mensageiro: Conversas, Contatos e Perfil. As outras áreas pessoais
 * aparecem pelas CAPACIDADES da conta (`/conta/contexto`): Entregas (entregadora de alguma empresa,
 * mesmo só convidada), Profissional (tem Perfil Profissional) e Agenda (agenda profissional). Agindo
 * como EMPRESA aparecem as telas de operação. Não é filtro de permissão — a API autoriza cada chamada
 * de qualquer forma; aqui é só não mostrar à pessoa um menu que não tem nada a ver com ela.
 *
 * O `id` vai para o endereço (#conversas), então a tela aberta sobrevive ao F5, pode ser enviada por
 * link e o botão "voltar" do navegador funciona.
 */

export interface AreaApp {
  id: string;
  rotulo: string;
  // Nome CURTO para o item da barra/coluna de ícones, quando o rótulo não cabe (o nome completo vai no leitor de tela).
  rotuloCurto?: string;
  // Componente do conjunto único de ícones do Jaa — nunca emoji, que muda de forma a cada sistema.
  Icone: ComponentType<SVGProps<SVGSVGElement>>;
  descricao: string;
}

const CONVERSAS: AreaApp = { id: "conversas", rotulo: "Conversas", Icone: IconeConversa, descricao: "Suas conversas no Jaaa" };
const PERFIL: AreaApp = { id: "perfil", rotulo: "Perfil", Icone: IconePerfil, descricao: "Seu perfil, status, privacidade e conta" };

// A pessoa SEM capacidade nenhuma (e o padrão seguro antes de a identidade carregar).
export const AREAS_PESSOAIS: AreaApp[] = [CONVERSAS, { id: "contatos", rotulo: "Contatos", Icone: IconePessoas, descricao: "Sua agenda e a pesquisa no Jaaa" }, PERFIL];

export const AREA_ENTREGAS: AreaApp = { id: "entregas", rotulo: "Entregas", Icone: IconeEntrega, descricao: "Convites e entregas atribuídas a você" };

export const AREA_PROFISSIONAL: AreaApp = { id: "profissional", rotulo: "Profissional", Icone: IconeMaleta, descricao: "Suas atividades, onde você atende e como encontram você" };

export const AREA_AGENDA: AreaApp = { id: "agenda", rotulo: "Agenda", Icone: IconeCalendario, descricao: "Seus atendimentos, regras e bloqueios" };

// Empresas em que a PESSOA atende (vínculo profissional ↔ empresa): convites, propostas e condições.
export const AREA_VINCULOS: AreaApp = { id: "vinculos", rotulo: "Empresas", Icone: IconeLoja, descricao: "Empresas em que você atende: convites, propostas e condições" };

// Equipe da empresa (capacidade `equipe`): profissionais vinculados e o financeiro (os atendimentos ficam na Agenda).
export const AREA_EQUIPE: AreaApp = { id: "equipe", rotulo: "Equipe", Icone: IconePessoas, descricao: "Profissionais da empresa e o financeiro" };

export const AREAS_EMPRESARIAIS: AreaApp[] = [
  { id: "conversas", rotulo: "Conversas", Icone: IconeConversa, descricao: "Conversas da empresa" },
  { id: "pedidos", rotulo: "Pedidos", Icone: IconePedidos, descricao: "Pedidos recebidos e a próxima ação de cada um" },
  { id: "produtos", rotulo: "Produtos", Icone: IconeCaixa, descricao: "Catálogo e categorias da empresa" },
  { id: "logistica", rotulo: "Logística", Icone: IconeMapa, descricao: "Entregadores, saídas, base e zonas" },
  // Mesmo id da área "perfil" (o endereço #perfil de sempre continua valendo): para a EMPRESA, são as Configurações.
  { id: "perfil", rotulo: "Configurações", rotuloCurto: "Config.", Icone: IconeEngrenagem, descricao: "Dados da empresa, recursos, pagamentos, aparência e QR Code" },
];

/*
 * Identidade OFICIAL (ex.: Suporte): por baixo é empresarial, mas não vende — só conversa. Sem
 * pedidos, produtos, logística nem perfil editável (o servidor também recusa tudo isso).
 */
export const AREAS_OFICIAIS: AreaApp[] = [{ id: "conversas", rotulo: "Conversas", Icone: IconeConversa, descricao: "Atendimento do Suporte" }];

/** Quais áreas pessoais OPCIONAIS a conta tem (lidas das capacidades; só navegação). */
export interface CapacidadesNavegacao {
  entregas?: boolean;
  profissional?: boolean;
  agenda?: boolean;
  // A agenda está recebendo agendamentos (a área existe também desativada: histórico e reativar).
  agendaAtiva?: boolean;
  // Atende (ou negocia atender) por empresas: a área "Empresas".
  vinculos?: boolean;
}

/**
 * Capacidades da conta → áreas opcionais. `null` = o contexto não pôde ser lido: Entregas continua à
 * vista (como sempre esteve), para uma falha de rede nunca esconder um convite ou uma entrega em curso.
 *
 * - Entregas: `entregador_empresa` ativa OU pendente (o convite pendente precisa ser encontrado);
 * - Profissional: `perfil_profissional` em qualquer estado (ativo, pendente ou pausado — é onde se
 *   conclui, retoma ou pausa);
 * - Agenda: a capacidade `agenda` DA IDENTIDADE ATUANTE (pessoal ou empresarial), em qualquer estado
 *   (desativada continua acessível: histórico, configuração e reativar). A conta opera várias
 *   identidades e cada uma tem a SUA agenda: o `identidadeId` precisa ser o de quem está atuando. A
 *   `agenda_profissional` (compatibilidade, sem `identidadeId`) não decide nada aqui.
 */
export function capacidadesDeNavegacao(capacidades: readonly CapacidadeConta[] | null, identidadeAtuanteId: string | null = null): CapacidadesNavegacao {
  if (capacidades === null) return { entregas: true };
  const tem = (tipo: CapacidadeConta["tipo"]) => capacidades.some((capacidade) => capacidade.tipo === tipo);
  const agenda = identidadeAtuanteId ? capacidades.find((capacidade) => capacidade.tipo === "agenda" && capacidade.identidadeId === identidadeAtuanteId) : undefined;
  return { entregas: tem("entregador_empresa"), profissional: tem("perfil_profissional"), agenda: Boolean(agenda), agendaAtiva: agenda?.estado === "ativa", vinculos: tem("vinculo_profissional") };
}

/*
 * Área da empresa → capacidade que ela exige (`capacidades_empresa`). Conversas e Perfil são de toda
 * empresa. É só o menu: cada rota confere a capacidade de novo no servidor (`autorizarEmpresa`).
 */
const CAPACIDADE_DA_AREA: Readonly<Record<string, CapacidadeEmpresa>> = { pedidos: "pedidos", produtos: "catalogo", logistica: "entrega" };

export function areasDaIdentidade(identidade: IdentidadeOperavel | null, capacidades: CapacidadesNavegacao = {}): AreaApp[] {
  if (identidade?.tipo === "empresarial") {
    if (identidade.oficial) return AREAS_OFICIAIS;
    const daEmpresa = capacidadesDaEmpresaOperavel(identidade.empresa);
    // Mesmo domínio `catalogo`: Alimentação chama de "Cardápio"; o resto, de "Produtos".
    const rotuloProdutos = rotuloDoCatalogo(segmentoDaEmpresaOperavel(identidade.empresa));
    const operacao = AREAS_EMPRESARIAIS.filter((area) => area.id !== "perfil")
      .filter((area) => {
        const exigida = CAPACIDADE_DA_AREA[area.id];
        return !exigida || daEmpresa.includes(exigida);
      })
      .map((area) => (area.id === "produtos" ? { ...area, rotulo: rotuloProdutos } : area));
    // A Agenda DA EMPRESA (a dela, nunca a pessoal de quem opera), antes do Perfil — só com a capacidade. Com EQUIPE
    // ela é a agenda unificada dos atendimentos dos profissionais, então aparece mesmo antes de ativar a agenda própria.
    const agenda = (capacidades.agenda || daEmpresa.includes("equipe")) && daEmpresa.includes("agenda") ? [AREA_AGENDA] : [];
    // A Equipe (profissionais e financeiro), logo depois da Agenda da empresa.
    const equipe = daEmpresa.includes("equipe") ? [AREA_EQUIPE] : [];
    return [...operacao, ...agenda, ...equipe, ...AREAS_EMPRESARIAIS.filter((area) => area.id === "perfil")];
  }
  const [conversas, contatos] = AREAS_PESSOAIS as [AreaApp, AreaApp, AreaApp];
  return [
    conversas,
    contatos,
    ...(capacidades.entregas ? [AREA_ENTREGAS] : []),
    ...(capacidades.profissional ? [AREA_PROFISSIONAL] : []),
    ...(capacidades.agenda ? [AREA_AGENDA] : []),
    ...(capacidades.vinculos ? [AREA_VINCULOS] : []),
    PERFIL,
  ];
}

/*
 * BARRA INFERIOR (celular): no máximo 5 posições, porque com 6 os rótulos ficam ilegíveis e o toque
 * pequeno demais. Com mais áreas do que isso, as 4 mais usadas no dia a dia ficam na barra e o resto
 * vai para "Mais" — nenhuma área some, só muda de lugar. Sai primeiro o que é CONFIGURAÇÃO
 * (Profissional, depois Perfil); operação (Agenda, Entregas) e o mensageiro ficam à mão.
 */
export const MAXIMO_ITENS_BARRA = 5;

const SAI_PRIMEIRO_DA_BARRA = ["profissional", "perfil", "produtos", "logistica", "entregas", "agenda", "pedidos", "contatos"];

export function dividirBarraInferior(areas: readonly AreaApp[], maximo = MAXIMO_ITENS_BARRA): { visiveis: AreaApp[]; excedentes: AreaApp[] } {
  if (areas.length <= maximo) return { visiveis: [...areas], excedentes: [] };
  // Uma posição fica para o "Mais".
  const sobra = areas.length - (maximo - 1);
  const prioridade = (area: AreaApp) => {
    const posicao = SAI_PRIMEIRO_DA_BARRA.indexOf(area.id);
    return posicao === -1 ? SAI_PRIMEIRO_DA_BARRA.length : posicao;
  };
  const saem = new Set([...areas].sort((a, b) => prioridade(a) - prioridade(b)).slice(0, sobra).map((area) => area.id));
  return { visiveis: areas.filter((area) => !saem.has(area.id)), excedentes: areas.filter((area) => saem.has(area.id)) };
}

/** Conversas e Contatos são o mensageiro em mestre-detalhe: as únicas áreas com painel lateral. */
export function areaComPainelLateral(id: string): boolean {
  return id === "conversas" || id === "contatos";
}

/** Área pedida no endereço, aceita só se existir para a identidade atual (cair em "conversas" é o certo). */
export function areaValida(areas: AreaApp[], pedida: string | null): string {
  return areas.some((area) => area.id === pedida) ? (pedida as string) : (areas[0]?.id ?? "conversas");
}
