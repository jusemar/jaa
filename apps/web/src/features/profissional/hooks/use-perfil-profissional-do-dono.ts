"use client";

import type { PerfilProfissionalDoDono } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { avisar } from "@/components/ui/avisos";
import { buscarPerfilProfissional } from "../lib/api-perfil-profissional";
import { executarComFeedback } from "../lib/feedback";
import type { Aplicar } from "../components/tipos";

/**
 * O Perfil Profissional do PRÓPRIO usuário e a forma única de alterá-lo. Usado pela área Profissional e
 * pelas configurações da Agenda (regras, bloqueios, lembretes): as duas leem o MESMO perfil do servidor
 * e, depois de cada mutação, passam a mostrar o que ele devolveu — nada de cópia local que diverge.
 *
 * `perfil`: undefined = carregando; null = ainda não ativou.
 */
export function usePerfilProfissionalDoDono() {
  const [perfil, setPerfil] = useState<PerfilProfissionalDoDono | null | undefined>(undefined);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  // Último erro de uma ação: além do toast, fica visível na tela até a próxima ação dar certo.
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [pendente, setPendente] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    void buscarPerfilProfissional().then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) setPerfil(resposta.dados.perfil);
      else setErroCarga(resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, []);

  const aplicar: Aplicar = useCallback(async (requisicao, opcoes = {}) => {
    setPendente(opcoes.chave ?? "acao");
    const resposta = await executarComFeedback(requisicao, opcoes.sucesso, avisar);
    setPendente(null);
    if (!resposta.ok) {
      setErroAcao(resposta.status === 0 ? "Sem conexão. Tente de novo." : resposta.mensagem);
      return null;
    }
    setErroAcao(null);
    setPerfil(resposta.dados.perfil);
    return resposta.dados.perfil;
  }, []);

  const limparErroAcao = useCallback(() => setErroAcao(null), []);

  return { perfil, erroCarga, erroAcao, pendente, aplicar, limparErroAcao };
}
