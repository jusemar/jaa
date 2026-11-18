"use client";

import type { AgendaDaIdentidade, RespostaAgendaDaIdentidade } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { avisar } from "@/components/ui/avisos";
import type { ResultadoApi } from "@/lib/api";
import { executarComFeedback } from "@/features/profissional/lib/feedback";
import type { OpcoesAplicar } from "@/features/profissional/components/tipos";
import { buscarAgenda } from "../lib/api-agenda";

/**
 * A AGENDA da identidade pessoal da sessão e a forma única de alterá-la (`/agenda/...`): a área Agenda
 * lê uma vez e todas as seções (operação, atividades, regras, bloqueios, lembretes) usam o MESMO estado;
 * depois de cada mutação, a tela passa a mostrar o que o servidor devolveu — nada de cópia que diverge.
 *
 * `agenda`: undefined = carregando; null = a identidade ainda não ativou a agenda.
 */
export function useAgendaDaIdentidade() {
  const [agenda, setAgenda] = useState<AgendaDaIdentidade | null | undefined>(undefined);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  // Último erro de uma ação: além do toast, fica visível na tela até a próxima ação dar certo.
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [pendente, setPendente] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    void buscarAgenda().then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) setAgenda(resposta.dados.agenda);
      else setErroCarga(resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, []);

  // Uma mutação por vez (o botão dela mostra "Salvando…"); devolve a agenda nova, ou null se recusada.
  const aplicar = useCallback(async (requisicao: Promise<ResultadoApi<RespostaAgendaDaIdentidade>>, opcoes: OpcoesAplicar = {}): Promise<AgendaDaIdentidade | null> => {
    setPendente(opcoes.chave ?? "acao");
    const resposta = await executarComFeedback(requisicao, opcoes.sucesso, avisar);
    setPendente(null);
    if (!resposta.ok) {
      setErroAcao(resposta.status === 0 ? "Sem conexão. Tente de novo." : resposta.mensagem);
      return null;
    }
    setErroAcao(null);
    setAgenda(resposta.dados.agenda);
    return resposta.dados.agenda;
  }, []);

  // Mudança feita fora do `aplicar` (ex.: bloqueio rápido do dia, com erro no próprio formulário): adota a resposta.
  const adotar = useCallback((nova: AgendaDaIdentidade | null) => setAgenda(nova), []);

  return { agenda, erroCarga, erroAcao, pendente, aplicar, adotar };
}
