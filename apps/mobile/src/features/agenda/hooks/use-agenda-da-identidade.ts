import type { AgendaDaIdentidade, RespostaAgendaDaIdentidade } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { useContextoConta } from "@/features/conta/components/provedor-contexto-conta";
import type { OpcoesAplicar } from "@/features/profissional/components/pecas";
import type { RetornoAcao } from "@/features/profissional/hooks/use-perfil-profissional-do-dono";
import type { RespostaApi } from "@/lib/api";
import { buscarAgenda } from "../lib/api-agenda";

/**
 * A AGENDA da identidade pessoal da sessão e a forma única de alterá-la (`/agenda/...`), como na Web: a
 * aba Agenda lê uma vez e todas as seções usam o MESMO estado; depois de cada mutação, a tela mostra o
 * que o servidor devolveu.
 *
 * `agenda`: undefined = carregando; null = ainda não ativou. `retorno`: o resultado da última ação, que
 * fica na tela até a próxima (o app não tem os avisos flutuantes da Web).
 */
export function useAgendaDaIdentidade() {
  const [agenda, setAgenda] = useState<AgendaDaIdentidade | null | undefined>(undefined);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [retorno, setRetorno] = useState<RetornoAcao>(null);
  const [pendente, setPendente] = useState<string | null>(null);
  const { recarregar: recarregarContexto } = useContextoConta();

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

  // Uma mutação por vez; devolve a agenda nova, ou null se recusada (a mensagem do servidor, nunca o código).
  const aplicar = useCallback(
    async (requisicao: Promise<RespostaApi<RespostaAgendaDaIdentidade>>, opcoes: OpcoesAplicar = {}): Promise<AgendaDaIdentidade | null> => {
      setPendente(opcoes.chave ?? "acao");
      const resposta = await requisicao;
      setPendente(null);
      if (!resposta.ok) {
        setRetorno({ tom: "erro", texto: resposta.status === 0 ? "Sem conexão. Tente de novo." : resposta.mensagem });
        return null;
      }
      setRetorno(opcoes.sucesso ? { tom: "sucesso", texto: opcoes.sucesso } : null);
      setAgenda(resposta.dados.agenda);
      // Ativar/desativar decide a aba Agenda e o "Agendar" dos próprios clientes: o contexto é relido.
      void recarregarContexto();
      return resposta.dados.agenda;
    },
    [recarregarContexto],
  );

  // Mudança feita fora do `aplicar` (bloqueio rápido do dia): adota a resposta.
  const adotar = useCallback((nova: AgendaDaIdentidade | null) => setAgenda(nova), []);

  return { agenda, erroCarga, retorno, pendente, aplicar, adotar };
}
