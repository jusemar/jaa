import { identidadeSuporteSchema, type IdentidadeSuporte } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { requisitarApi } from "@/lib/api";

/*
 * O SUPORTE oficial do Jaaa, como o app o conhece: pelo servidor (`GET /suporte`), nunca por id fixo.
 * Serve para o botão Ajuda abrir a conversa e para a interface tratá-lo como Suporte (não como loja).
 * O mesmo da Web.
 */
let emAndamento: Promise<IdentidadeSuporte | null> | null = null;

export function buscarSuporte(): Promise<IdentidadeSuporte | null> {
  emAndamento ??= requisitarApi("/suporte", identidadeSuporteSchema).then((resposta) => {
    if (resposta.ok) return resposta.dados;
    // Sem Suporte (ou falha): tenta de novo na próxima vez.
    emAndamento = null;
    return null;
  });
  return emAndamento;
}

export function useSuporte(): IdentidadeSuporte | null {
  const [suporte, setSuporte] = useState<IdentidadeSuporte | null>(null);
  useEffect(() => {
    let ativo = true;
    void buscarSuporte().then((encontrado) => ativo && setSuporte(encontrado));
    return () => {
      ativo = false;
    };
  }, []);
  return suporte;
}

/** A identidade é o Suporte oficial? (Ainda sem resposta do servidor: não é.) */
export const ehSuporte = (suporte: IdentidadeSuporte | null, identidadeId: string | null | undefined) => suporte !== null && suporte.identidadeId === identidadeId;
