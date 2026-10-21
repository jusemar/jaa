"use client";

import type { AgendaDaIdentidade } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { avisar } from "@/components/ui/avisos";
import { useCapacidadesSessao } from "@/components/navegacao/capacidades-sessao";
import { Botao, Cartao, Secao, Selo } from "@/components/ui/primitivos";
import { ativarAgenda, buscarAgenda } from "../lib/api-agenda";

/**
 * A AGENDA dentro do Perfil pessoal: só descoberta e acesso (a gestão é a área Agenda). Independe do
 * Perfil Profissional — nada aqui fala de profissão, empresa ou plano.
 * - sem agenda: o que é e "Ativar Agenda" (ativa e já abre a área, pronta para a primeira atividade);
 * - ativa: "Abrir Agenda"; desativada: "Reativar Agenda" (reativa e abre).
 * Visitante vê a entrada (para conhecer o recurso); ativar pede "Criar conta / Entrar".
 */
export function EntradaAgenda({ aoAbrir }: { aoAbrir: (recemAtivada: boolean) => void }) {
  const { visitante, exigirConta } = useCapacidadesSessao();
  // undefined = carregando; null = sem agenda.
  const [agenda, setAgenda] = useState<AgendaDaIdentidade | null | undefined>(undefined);
  const [erro, setErro] = useState(false);
  const [ativando, setAtivando] = useState(false);

  useEffect(() => {
    if (visitante) return;
    let ativo = true;
    void buscarAgenda().then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) setAgenda(resposta.dados.agenda);
      else setErro(true);
    });
    return () => {
      ativo = false;
    };
  }, [visitante]);

  async function ativar() {
    if (visitante) return exigirConta("Para receber agendamentos, você precisa de uma conta no Jaaa.");
    setAtivando(true);
    const resposta = await ativarAgenda();
    setAtivando(false);
    if (!resposta.ok) return avisar.erro(resposta.status === 0 ? "Sem conexão. Tente de novo." : resposta.mensagem);
    setAgenda(resposta.dados.agenda);
    aoAbrir((resposta.dados.agenda?.atividades.length ?? 0) === 0);
  }

  const estado: EstadoEntradaAgenda = visitante ? "sem-agenda" : agenda === undefined ? (erro ? "erro" : "carregando") : agenda === null ? "sem-agenda" : agenda.ativa ? "ativa" : "desativada";
  return <CartaoEntradaAgenda estado={estado} ativando={ativando} aoAtivar={() => void ativar()} aoAbrir={() => aoAbrir(false)} />;
}

export type EstadoEntradaAgenda = "carregando" | "erro" | "sem-agenda" | "ativa" | "desativada";

/** O card em si, por estado (sem buscar nada): Ativar, Abrir ou Reativar. */
export function CartaoEntradaAgenda({ estado, ativando = false, aoAtivar, aoAbrir }: { estado: EstadoEntradaAgenda; ativando?: boolean; aoAtivar: () => void; aoAbrir: () => void }) {
  return (
    <Secao titulo="Agenda">
      <Cartao data-entrada-agenda={estado} className="flex flex-col gap-3 p-4">
        <div className="flex flex-col gap-1.5">
          {(estado === "ativa" || estado === "desativada") && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-conteudo">Sua Agenda</span>
              <Selo tom={estado === "ativa" ? "marca" : "neutro"}>{estado === "ativa" ? "Ativa" : "Desativada"}</Selo>
            </div>
          )}
          <p className="text-sm text-conteudo-suave">
            {estado === "desativada" ? "Novos agendamentos não estão disponíveis. Seus compromissos e histórico continuam na Agenda." : "Organize seus horários e receba agendamentos diretamente pelo Jaaa."}
          </p>
          {estado === "erro" && <p className="text-sm text-perigo">Não foi possível carregar sua agenda agora.</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {estado === "ativa" && (
            <Botao data-abrir-agenda aparencia="secundario" onClick={aoAbrir}>
              Abrir Agenda
            </Botao>
          )}
          {estado === "desativada" && (
            <>
              <Botao data-reativar-agenda carregando={ativando} textoCarregando="Reativando…" onClick={aoAtivar}>
                Reativar Agenda
              </Botao>
              <Botao aparencia="discreto" onClick={aoAbrir}>
                Abrir Agenda
              </Botao>
            </>
          )}
          {estado === "sem-agenda" && (
            <Botao data-ativar-agenda carregando={ativando} textoCarregando="Ativando…" onClick={aoAtivar}>
              Ativar Agenda
            </Botao>
          )}
        </div>
      </Cartao>
    </Secao>
  );
}
