"use client";

import { identidadeSuporteSchema, type IdentidadeSuporte } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { requisitarApi } from "@/lib/api";

/*
 * O SUPORTE oficial do Jaaa, como os apps o conhecem: pelo servidor (`GET /suporte`), nunca por id
 * fixo. Serve para o botão Ajuda abrir a conversa e para a interface tratá-lo como Suporte (não como
 * loja). Uma busca por aba: o Suporte não muda durante o uso.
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

/*
 * "Falar com o Suporte" de qualquer lugar (Ajuda, Perfil profissional): o app abre a conversa direta
 * de sempre. `rascunho` só PREENCHE o campo de mensagem — quem envia é a pessoa.
 */
const EVENTO = "jaa:falar-com-suporte";

export function falarComSuporte(rascunho?: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<{ rascunho: string | null }>(EVENTO, { detail: { rascunho: rascunho ?? null } }));
}

export function ouvirFalarComSuporte(aoPedir: (rascunho: string | null) => void): () => void {
  const ouvinte = (evento: Event) => {
    if (evento instanceof CustomEvent) aoPedir((evento.detail as { rascunho: string | null } | null)?.rascunho ?? null);
  };
  window.addEventListener(EVENTO, ouvinte);
  return () => window.removeEventListener(EVENTO, ouvinte);
}

/**
 * O selo ao lado do nome: o Suporte oficial é "Suporte oficial" (nunca "Empresa", nunca loja); empresa
 * comum, "Empresa"; pessoa, nada. Um lugar só para todas as listas e cabeçalhos.
 */
export function seloDaIdentidade(identidade: { tipo: "pessoal" | "empresarial"; identidadeId: string }, suporte: IdentidadeSuporte | null): { texto: string; tipo: "oficial" | "empresarial" } | null {
  if (ehSuporte(suporte, identidade.identidadeId)) return { texto: "Suporte oficial", tipo: "oficial" };
  return identidade.tipo === "empresarial" ? { texto: "Empresa", tipo: "empresarial" } : null;
}
