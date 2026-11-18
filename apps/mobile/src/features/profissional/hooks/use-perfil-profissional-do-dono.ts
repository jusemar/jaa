import type { PerfilProfissionalDoDono } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { useContextoConta } from "@/features/conta/components/provedor-contexto-conta";
import { buscarPerfilProfissional } from "../lib/api-perfil-profissional";
import type { Aplicar } from "../components/pecas";

export type RetornoAcao = { tom: "sucesso" | "erro"; texto: string } | null;

/**
 * O Perfil Profissional do PRÓPRIO usuário e a forma única de alterá-lo — usado pela aba Profissional e
 * pela configuração da Agenda (regras, bloqueios, lembretes): as duas leem o MESMO perfil do servidor e
 * passam a mostrar o que ele devolveu depois de cada mutação.
 *
 * `perfil`: undefined = carregando; null = ainda não ativou. `retorno`: o resultado da última ação,
 * que fica na tela até a próxima (o app não tem os avisos flutuantes da Web).
 */
export function usePerfilProfissionalDoDono() {
  const [perfil, setPerfil] = useState<PerfilProfissionalDoDono | null | undefined>(undefined);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [retorno, setRetorno] = useState<RetornoAcao>(null);
  const [pendente, setPendente] = useState<string | null>(null);
  const { recarregar: recarregarContexto } = useContextoConta();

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

  const aplicar: Aplicar = useCallback(
    async (requisicao, opcoes = {}) => {
      setPendente(opcoes.chave ?? "acao");
      const resposta = await requisicao;
      setPendente(null);
      if (!resposta.ok) {
        setRetorno({ tom: "erro", texto: resposta.status === 0 ? "Sem conexão. Tente de novo." : resposta.mensagem });
        return null;
      }
      setRetorno(opcoes.sucesso ? { tom: "sucesso", texto: opcoes.sucesso } : null);
      setPerfil(resposta.dados.perfil);
      // Perfil criado/ativo e "Permitir agendamento" decidem as abas Profissional e Agenda: o contexto é relido.
      void recarregarContexto();
      return resposta.dados.perfil;
    },
    [recarregarContexto],
  );

  return { perfil, erroCarga, retorno, setRetorno, pendente, aplicar };
}
