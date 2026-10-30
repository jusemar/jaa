"use client";

import { useEffect, useState } from "react";
import { buscarEquipePublica } from "../lib/api-equipe";

/**
 * Esta EMPRESA agenda pela equipe agora (vínculos ativos com ofertas)? O servidor decide (404 = não). Uma
 * consulta por conversa ABERTA; até a resposta, `false` (o botão não pisca). `null` = não consultar.
 */
export function useTemEquipe(empresaIdentidadeId: string | null): boolean {
  const [tem, setTem] = useState<{ id: string; tem: boolean } | null>(null);
  useEffect(() => {
    if (!empresaIdentidadeId) return;
    let ativo = true;
    void buscarEquipePublica(empresaIdentidadeId).then((resposta) => {
      if (ativo) setTem({ id: empresaIdentidadeId, tem: resposta.ok && resposta.dados.profissionais.length > 0 });
    });
    return () => {
      ativo = false;
    };
  }, [empresaIdentidadeId]);
  return empresaIdentidadeId !== null && tem?.id === empresaIdentidadeId && tem.tem;
}
