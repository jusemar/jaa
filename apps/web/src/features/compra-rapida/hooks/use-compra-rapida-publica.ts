"use client";

import type { CompraRapidaPublica } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { obterCompraRapidaPublica } from "../lib/api-compra-rapida";

/*
 * A oferta pública da Compra Rápida desta empresa, ou null enquanto carrega / quando não está disponível
 * (404: recurso desligado, sem chave Pix, sem liberação ou sem produto). Uma leitura por empresa aberta.
 */
export function useCompraRapidaPublica(identidadeEmpresaId: string | null): CompraRapidaPublica | null {
  const [estado, setEstado] = useState<{ id: string; dados: CompraRapidaPublica | null } | null>(null);
  useEffect(() => {
    if (!identidadeEmpresaId) return;
    let ativo = true;
    void obterCompraRapidaPublica(identidadeEmpresaId).then((resultado) => {
      if (ativo) setEstado({ id: identidadeEmpresaId, dados: resultado.ok ? resultado.dados : null });
    });
    return () => {
      ativo = false;
    };
  }, [identidadeEmpresaId]);
  // Resposta de outra empresa (troca de conversa) nunca vale para esta.
  return identidadeEmpresaId && estado?.id === identidadeEmpresaId ? estado.dados : null;
}
