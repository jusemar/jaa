import type { CapacidadeEmpresa } from "@jaa/contratos";

/*
 * CONFIGURAÇÕES DA EMPRESA — onde o gestor PREPARA a empresa para funcionar (o trabalho do dia a dia fica nos
 * menus de operação: Conversas, Pedidos, Produtos, Logística, Agenda, Equipe). Organizadas por finalidade, e
 * cada seção só aparece se a empresa tem a CAPACIDADE que lhe dá sentido — nada de página vazia nem de
 * configuração de restaurante numa barbearia. É só o menu: cada rota confere de novo no servidor.
 *
 * Origem de cada seção (nada foi removido, só mudou de lugar):
 *   dados, privacidade       ← Perfil → abas Perfil e Privacidade
 *   horarios                 ← Perfil → aba Horários
 *   recursos                 ← Perfil → Recursos (tipo e capacidades)
 *   entrega                  ← Logística → Zonas e automação
 *   agenda                   ← Perfil → aba Agenda (ativar/desativar; a gestão segue no menu Agenda)
 *   pagamentos               ← Perfil → Recursos → Central de Pagamentos
 *   aparencia                ← Perfil → Recursos → Layout da Compra Rápida
 *   qr-code                  ← Perfil → Recursos → QR Code do balcão (e o endereço do tablet)
 *   equipe                   → atalho para o menu Equipe (profissionais e condições), que continua onde está
 */
export type SecaoConfiguracao = "dados" | "privacidade" | "horarios" | "recursos" | "entrega" | "agenda" | "pagamentos" | "aparencia" | "qr-code" | "equipe";

export interface GrupoConfiguracoes {
  titulo: string;
  secoes: SecaoConfiguracao[];
}

export const ROTULO_SECAO: Readonly<Record<SecaoConfiguracao, string>> = {
  dados: "Dados da empresa",
  privacidade: "Privacidade",
  horarios: "Horário de funcionamento",
  recursos: "Recursos",
  entrega: "Entrega",
  agenda: "Agenda",
  pagamentos: "Central de Pagamentos",
  aparencia: "Aparência",
  "qr-code": "QR Code e autoatendimento",
  equipe: "Equipe",
};

// A frase curta sob o nome (lista do celular e título da seção): o que se resolve ali.
export const DESCRICAO_SECAO: Readonly<Record<SecaoConfiguracao, string>> = {
  dados: "Nome, foto, frase, cidade, descrição e link",
  privacidade: "Quem vê a foto, o status e quando a empresa está conectada",
  horarios: "Dias e horários em que a empresa recebe pedidos",
  recursos: "Tipo da empresa e o que ela usa",
  entrega: "Zonas, taxas e automação das entregas",
  agenda: "Ativar ou desativar a agenda da empresa",
  pagamentos: "Pix direto, Mercado Pago e conexões",
  aparencia: "Como os produtos aparecem para o cliente",
  "qr-code": "QR Code do balcão e endereço do tablet",
  equipe: "Profissionais, convites e condições",
};

/** As seções desta empresa, agrupadas e em ordem. Grupo sem seção não aparece. */
export function gruposDasConfiguracoes(capacidades: readonly CapacidadeEmpresa[]): GrupoConfiguracoes[] {
  const tem = (capacidade: CapacidadeEmpresa) => capacidades.includes(capacidade);
  const grupos: GrupoConfiguracoes[] = [
    // Horário de funcionamento = quando a empresa RECEBE PEDIDOS (a agenda tem as regras dela).
    { titulo: "Empresa", secoes: ["dados", "privacidade", ...(tem("pedidos") ? (["horarios"] as const) : [])] },
    {
      titulo: "Funcionamento",
      secoes: [
        "recursos",
        ...(tem("entrega") ? (["entrega"] as const) : []),
        ...(tem("agenda") ? (["agenda"] as const) : []),
        // Os provedores de recebimento existem para a Compra Rápida (o servidor diz quais estão liberados).
        ...(tem("compra_rapida") ? (["pagamentos"] as const) : []),
      ],
    },
    { titulo: "Personalização", secoes: tem("compra_rapida") ? ["aparencia", "qr-code"] : [] },
    { titulo: "Administração", secoes: tem("equipe") ? ["equipe"] : [] },
  ];
  return grupos.filter((grupo) => grupo.secoes.length > 0);
}

/** Seção pedida (guardada ou do atalho), aceita só se existir para esta empresa; senão, a primeira. */
export function secaoValida(grupos: readonly GrupoConfiguracoes[], pedida: string | null): SecaoConfiguracao {
  const todas = grupos.flatMap((grupo) => grupo.secoes);
  return todas.find((secao) => secao === pedida) ?? todas[0] ?? "dados";
}

// Seções que só levam a outra área (não têm conteúdo próprio aqui).
export const ATALHO_PARA_AREA: Partial<Readonly<Record<SecaoConfiguracao, "equipe">>> = { equipe: "equipe" };
