import type { CapacidadeEmpresa, SegmentoEmpresa } from "@jaa/contratos";

/*
 * PRÓXIMOS PASSOS depois de criar (ou ao abrir) uma empresa: atalhos para o que ela USA, nas áreas de
 * sempre — nada de assistente obrigatório. Cada passo troca para a empresa ("agir como") e abre a área.
 * Cópia no Mobile (`apps/mobile/src/features/empresas/lib/proximos-passos.ts`).
 */
export interface PassoDaEmpresa {
  id: string;
  titulo: string;
  descricao: string;
  // Área do app que o passo abre (agindo como a empresa).
  area: "agenda" | "equipe" | "produtos" | "perfil";
}

export function proximosPassosDaEmpresa(capacidades: readonly CapacidadeEmpresa[], segmento: SegmentoEmpresa | null): PassoDaEmpresa[] {
  const passos: PassoDaEmpresa[] = [];
  if (capacidades.includes("agenda")) passos.push({ id: "servicos", titulo: "Cadastrar serviços e horários", descricao: "Em Agenda → Serviços: cada serviço com preço e duração.", area: "agenda" });
  if (capacidades.includes("equipe")) passos.push({ id: "equipe", titulo: "Convidar profissionais", descricao: "Em Equipe → Profissionais, pelo nome ou @usuario.", area: "equipe" });
  if (capacidades.includes("catalogo"))
    passos.push({ id: "produtos", titulo: segmento === "alimentacao" ? "Montar o cardápio" : "Cadastrar produtos", descricao: "Produtos com preço e foto.", area: "produtos" });
  passos.push({ id: "recursos", titulo: "Revisar recursos e perfil", descricao: "Em Perfil: foto, recursos e, se tiver pedidos, horários de funcionamento.", area: "perfil" });
  return passos;
}
