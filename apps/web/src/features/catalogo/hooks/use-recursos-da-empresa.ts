"use client";

import { SEM_RECURSOS_COMERCIAIS, type RecursosPublicosEmpresa } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { obterRecursosDaEmpresa } from "../lib/api-catalogo";

/**
 * O que a conversa com ESTA empresa oferece ao cliente (catálogo, carrinho e se é cardápio ou produtos), como o
 * servidor decide pelas capacidades e o segmento (`recursosDaEmpresaParaCliente`). Até a resposta chegar — ou se
 * falhar, ou não for empresa (`null`) — nada comercial aparece: catálogo e carrinho nunca são mostrados por padrão.
 */
export function useRecursosDaEmpresa(identidadeEmpresaId: string | null): RecursosPublicosEmpresa {
  const [lido, setLido] = useState<{ id: string; recursos: RecursosPublicosEmpresa } | null>(null);
  useEffect(() => {
    if (!identidadeEmpresaId) return;
    let ativo = true;
    void obterRecursosDaEmpresa(identidadeEmpresaId).then((resposta) => {
      if (ativo && resposta.ok) setLido({ id: identidadeEmpresaId, recursos: resposta.dados });
    });
    return () => {
      ativo = false;
    };
  }, [identidadeEmpresaId]);
  return identidadeEmpresaId !== null && lido?.id === identidadeEmpresaId ? lido.recursos : SEM_RECURSOS_COMERCIAIS;
}
