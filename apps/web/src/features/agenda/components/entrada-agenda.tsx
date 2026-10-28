"use client";

import type { AgendaDaIdentidade } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { avisar } from "@/components/ui/avisos";
import { useCapacidadesSessao } from "@/components/navegacao/capacidades-sessao";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { Botao, Cartao, Secao, Selo } from "@/components/ui/primitivos";
import { ativarAgenda, buscarAgenda, desativarAgenda } from "../lib/api-agenda";
import { TEXTO_DESATIVAR_AGENDA } from "./configuracao-agenda";

/**
 * A AGENDA dentro do Perfil pessoal: só descoberta e acesso (a gestão é a área Agenda). Independe do
 * Perfil Profissional — nada aqui fala de profissão, empresa ou plano.
 * UM controle de estado, no MESMO lugar em que se ativou (pessoa, profissional ou empresa):
 * - sem agenda: "Ativar Agenda" (ativa e já abre a área, pronta para a primeira atividade);
 * - ativa: "Desativar Agenda" (com confirmação);
 * - desativada: "Reativar Agenda" (a MESMA agenda volta; o card passa a mostrar "Desativar").
 * Existindo a agenda, "Abrir Agenda" fica ao lado, como ação secundária.
 * Visitante vê a entrada (para conhecer o recurso); ativar pede "Criar conta / Entrar".
 */
export function EntradaAgenda({ aoAbrir }: { aoAbrir: (recemAtivada: boolean) => void }) {
  const { visitante, exigirConta } = useCapacidadesSessao();
  // undefined = carregando; null = sem agenda.
  const [agenda, setAgenda] = useState<AgendaDaIdentidade | null | undefined>(undefined);
  const [erro, setErro] = useState(false);
  const [ativando, setAtivando] = useState(false);
  const [confirmandoDesativar, setConfirmandoDesativar] = useState(false);
  const [desativando, setDesativando] = useState(false);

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
    const primeiraVez = agenda === null;
    setAtivando(true);
    const resposta = await ativarAgenda();
    setAtivando(false);
    if (!resposta.ok) return avisar.erro(resposta.status === 0 ? "Sem conexão. Tente de novo." : resposta.mensagem);
    setAgenda(resposta.dados.agenda);
    // Ativar pela primeira vez já abre a Agenda; REATIVAR fica aqui (o card passa a mostrar "Desativar").
    if (primeiraVez) aoAbrir((resposta.dados.agenda?.atividades.length ?? 0) === 0);
    else avisar.sucesso("Agenda reativada");
  }

  async function desativar() {
    setDesativando(true);
    const resposta = await desativarAgenda();
    setDesativando(false);
    if (!resposta.ok) return avisar.erro(resposta.status === 0 ? "Sem conexão. Tente de novo." : resposta.mensagem);
    setConfirmandoDesativar(false);
    setAgenda(resposta.dados.agenda);
    avisar.sucesso("Agenda desativada");
  }

  const estado: EstadoEntradaAgenda = visitante ? "sem-agenda" : agenda === undefined ? (erro ? "erro" : "carregando") : agenda === null ? "sem-agenda" : agenda.ativa ? "ativa" : "desativada";
  return (
    <>
      <CartaoEntradaAgenda estado={estado} ativando={ativando} aoAtivar={() => void ativar()} aoAbrir={() => aoAbrir(false)} aoDesativar={() => setConfirmandoDesativar(true)} />
      {confirmandoDesativar && (
        <DialogoConfirmacao
          titulo="Desativar Agenda?"
          texto={TEXTO_DESATIVAR_AGENDA}
          rotuloConfirmar="Desativar Agenda"
          perigosa
          ocupado={desativando}
          aoCancelar={() => setConfirmandoDesativar(false)}
          aoConfirmar={() => void desativar()}
        />
      )}
    </>
  );
}

export type EstadoEntradaAgenda = "carregando" | "erro" | "sem-agenda" | "ativa" | "desativada";

/** O card em si, por estado (sem buscar nada): Ativar · Desativar · Reativar, e "Abrir Agenda" quando existe. */
export function CartaoEntradaAgenda({
  estado,
  ativando = false,
  aoAtivar,
  aoAbrir,
  aoDesativar,
}: {
  estado: EstadoEntradaAgenda;
  ativando?: boolean;
  aoAtivar: () => void;
  aoAbrir: () => void;
  aoDesativar: () => void;
}) {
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
            <Botao data-desativar-agenda aparencia="secundario" onClick={aoDesativar}>
              Desativar Agenda
            </Botao>
          )}
          {estado === "desativada" && (
            <Botao data-reativar-agenda carregando={ativando} textoCarregando="Reativando…" onClick={aoAtivar}>
              Reativar Agenda
            </Botao>
          )}
          {(estado === "ativa" || estado === "desativada") && (
            <Botao data-abrir-agenda aparencia="discreto" onClick={aoAbrir}>
              Abrir Agenda
            </Botao>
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
