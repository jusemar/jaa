import { agendarPelaBusca, type AgendarPelaBusca, type ItemServicoBusca } from "@jaa/contratos";

// Para onde um resultado leva quando sai da busca: a conversa de sempre (com o cardápio, num produto dele).
export type DestinoDaBusca = { tipo: "conversa"; nomeUsuario: string } | { tipo: "cardapio"; nomeUsuario: string; produtoId?: string };

/*
 * SERVIÇO agendável, agindo como PESSOA (empresa não é cliente): o fluxo de agendar de sempre abre SOBRE a
 * busca, já no serviço tocado (dias e horários; voltar deixa trocar). Fechar devolve a busca como estava —
 * texto, aba e lista. Nada é confirmado sozinho. Pelo perfil/conversa, "Agendar" continua pedindo o serviço.
 * Sem poder agendar (ou serviço não agendável), o toque abre a conversa com o prestador.
 * (Cópia no Mobile: `apresentacao-busca.ts`.)
 */
export function aoTocarServico(item: Pick<ItemServicoBusca, "chave" | "origem" | "agendavel" | "prestador">, podeAgendar: boolean): { tipo: "agendar"; agendar: AgendarPelaBusca } | DestinoDaBusca {
  const agendar = podeAgendar ? agendarPelaBusca(item) : null;
  return agendar ? { tipo: "agendar", agendar } : { tipo: "conversa", nomeUsuario: item.prestador.nomeUsuario };
}
