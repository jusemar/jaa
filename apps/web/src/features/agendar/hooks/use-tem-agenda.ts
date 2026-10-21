"use client";

import { useEffect, useState } from "react";
import { buscarAgendaPublica } from "../lib/api-agendar";

/**
 * Esta identidade tem algo para AGENDAR agora? Uma descoberta só, com ou sem Perfil Profissional: agenda
 * ativa e pelo menos um serviço agendável — o servidor decide (`/identidades/:id/agenda`; 404 ou vazia
 * caso contrário). Uma consulta por conversa ABERTA (nunca na lista). Até a resposta chegar é `false`:
 * o "Agendar" aparece só quando existe, sem piscar. `null` = não consultar.
 */
export function useTemAgenda(identidadeId: string | null): boolean {
  const [tem, setTem] = useState<{ id: string; tem: boolean } | null>(null);
  useEffect(() => {
    if (!identidadeId) return;
    let ativo = true;
    void buscarAgendaPublica(identidadeId).then((resposta) => {
      if (ativo) setTem({ id: identidadeId, tem: resposta.ok && resposta.dados.servicos.length > 0 });
    });
    return () => {
      ativo = false;
    };
  }, [identidadeId]);
  return identidadeId !== null && tem?.id === identidadeId && tem.tem;
}
