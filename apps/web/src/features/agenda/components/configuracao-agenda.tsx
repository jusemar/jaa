"use client";

import { useState } from "react";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { Aviso, Botao } from "@/components/ui/primitivos";
import { SecaoBloqueios, SecaoLembretesAgenda, SecaoRegrasAgenda, type PropsAgenda } from "@/features/profissional/components/secao-agenda";
import { desativarAgenda } from "../lib/api-agenda";

export type ConfiguracaoDaAgenda = "regras" | "bloqueios" | "lembretes";

export const TEXTO_DESATIVAR_AGENDA = "Novos agendamentos deixarão de ficar disponíveis. Seus compromissos e histórico serão mantidos.";

/**
 * REGRAS, BLOQUEIOS e LEMBRETES dentro da área Agenda, todos da agenda da identidade (`/agenda/...`),
 * a mesma com ou sem Perfil Profissional. A área lê a agenda uma vez (`useAgendaDaIdentidade`) e passa o
 * estado: nenhuma seção busca a sua cópia. "Desativar Agenda" mora no fim das Regras.
 */
export function ConfiguracaoAgenda({
  parte,
  erroAcao,
  aoIrParaAtividades,
  ...props
}: PropsAgenda & { parte: ConfiguracaoDaAgenda; erroAcao: string | null; aoIrParaAtividades?: (() => void) | undefined }) {
  return (
    <div data-configuracao-agenda={parte} className="flex flex-col gap-4">
      {erroAcao && <Aviso tom="erro">{erroAcao}</Aviso>}
      {parte === "regras" && (
        <>
          <SecaoRegrasAgenda {...props} aoIrParaAtividades={aoIrParaAtividades} />
          {props.agenda.ativa && <DesativarAgenda {...props} />}
        </>
      )}
      {parte === "bloqueios" && <SecaoBloqueios {...props} />}
      {parte === "lembretes" && <SecaoLembretesAgenda {...props} />}
    </div>
  );
}

/** Desligar a agenda: só deixa de oferecer horários novos; compromissos, histórico e configuração ficam. */
function DesativarAgenda({ aplicar, pendente }: PropsAgenda) {
  const [confirmando, setConfirmando] = useState(false);
  return (
    <section aria-label="Desativar Agenda" className="flex flex-col items-start gap-2 border-t border-borda pt-4">
      <p className="text-sm text-conteudo-suave">Desativar guarda tudo o que já está marcado e configurado; você pode reativar quando quiser.</p>
      <Botao data-desativar-agenda aparencia="discreto" disabled={pendente !== null} onClick={() => setConfirmando(true)}>
        Desativar Agenda
      </Botao>
      {confirmando && (
        <DialogoConfirmacao
          titulo="Desativar Agenda?"
          texto={TEXTO_DESATIVAR_AGENDA}
          rotuloConfirmar="Desativar"
          perigosa
          ocupado={pendente === "agenda-desativar"}
          aoCancelar={() => setConfirmando(false)}
          aoConfirmar={() => void aplicar(desativarAgenda(), { sucesso: "Agenda desativada", chave: "agenda-desativar" }).then(() => setConfirmando(false))}
        />
      )}
    </section>
  );
}
