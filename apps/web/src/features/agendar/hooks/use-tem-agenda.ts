"use client";

import { useEffect, useState } from "react";
import { buscarAgendaPublica } from "../lib/api-agendar";

/**
 * Este profissional tem algo para AGENDAR agora? (Perfil ativo e pelo menos um serviço agendável — o
 * servidor decide; a agenda pública vem vazia ou 404 caso contrário.) `null` = não consultar.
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
