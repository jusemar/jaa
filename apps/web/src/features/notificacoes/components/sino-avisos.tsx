"use client";

import { TEXTO_RETENCAO_NOTIFICACOES, type Notificacao } from "@jaa/contratos";
import { useState } from "react";
import { Folha } from "@/components/ui/folha";
import { IconeSino } from "@/components/ui/icones";
import { EstadoVazio } from "@/components/ui/primitivos";
import { FolhaAgendamento } from "@/features/agendamentos/components/area-agendamentos";
import { formatarDataHoraCompleta } from "@/features/conversas/lib/horarios";
import type { useNotificacoes } from "../hooks/use-notificacoes";
import { rotuloContador } from "../lib/estado-notificacoes";

type Avisos = ReturnType<typeof useNotificacoes>;

/**
 * AVISOS DO JAAA — o sino com o número de não lidos e a lista. Avisos são do próprio Jaaa (novo
 * agendamento, reagendado, cancelado, lembrete): nunca aparecem como mensagem de alguém na conversa.
 * Abrir a lista marca tudo como lido; tocar num aviso abre o detalhe do agendamento, do lado de quem
 * recebeu (cliente ou profissional), com as ações que o servidor permitir. Avisos RECENTES: o servidor
 * guarda as 20 mais novas por até 30 dias (a lista vem inteira, sem paginação), e a política fica dita
 * numa linha discreta no rodapé.
 */
export function SinoAvisos({ avisos, compacto = false }: { avisos: Avisos; compacto?: boolean }) {
  const [aberta, setAberta] = useState(false);
  // O que era novidade QUANDO a lista abriu (abrir marca tudo como lido, mas o destaque fica nesta vez).
  const [novos, setNovos] = useState<ReadonlySet<string>>(new Set());
  const [agendamento, setAgendamento] = useState<Notificacao["agendamento"] | null>(null);

  function abrirLista() {
    setNovos(new Set(avisos.itens.filter((aviso) => !aviso.lida).map((aviso) => aviso.id)));
    setAberta(true);
    void avisos.marcarTodasLidas();
  }

  return (
    <>
      <button
        type="button"
        data-sino-avisos
        onClick={abrirLista}
        aria-label={avisos.naoLidas > 0 ? `Avisos, ${avisos.naoLidas} ${avisos.naoLidas === 1 ? "não lido" : "não lidos"}` : "Avisos"}
        title="Avisos"
        className={`relative grid shrink-0 place-items-center rounded-full text-conteudo-suave hover:bg-realce hover:text-conteudo ${compacto ? "h-10 w-10" : "h-11 w-11"}`}
      >
        <IconeSino className="h-5 w-5" />
        {avisos.naoLidas > 0 && (
          <span data-contador-avisos aria-hidden="true" className="absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-perigo px-1 text-[9px] font-bold leading-none text-white ring-2 ring-superficie">
            {rotuloContador(avisos.naoLidas)}
          </span>
        )}
      </button>

      {aberta && (
        <Folha rotulo="Avisos" titulo="Avisos" aoFechar={() => setAberta(false)}>
          {avisos.itens.length === 0 ? (
            <EstadoVazio titulo="Nenhum aviso por aqui" descricao="Avisos de agendamentos (novos, reagendados, cancelados e lembretes) e de empresas em que você atende aparecem aqui." />
          ) : (
            <ul data-lista-avisos className="flex flex-col divide-y divide-borda">
              {avisos.itens.map((aviso) => (
                <li key={aviso.id}>
                  <button
                    type="button"
                    data-aviso={aviso.id}
                    onClick={() => {
                      setAberta(false);
                      // Aviso de vínculo: abre a área do lado de quem recebeu (Equipe da empresa ou Empresas da pessoa).
                      if (aviso.vinculo) window.location.hash = aviso.vinculo.lado === "empresa" ? "equipe" : "vinculos";
                      // Chamada da fila: o aviso já diz tudo; a fila aparece em Seus agendamentos.
                      else if (aviso.fila) window.location.hash = "perfil";
                      else setAgendamento(aviso.agendamento);
                    }}
                    className="flex w-full flex-col gap-0.5 py-3 text-left hover:bg-realce"
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold text-conteudo">
                      {novos.has(aviso.id) && <span data-aviso-novo aria-label="Novo" className="h-2 w-2 shrink-0 rounded-full bg-marca" />}
                      {aviso.titulo}
                    </span>
                    <span className="text-sm text-conteudo [overflow-wrap:anywhere]">{aviso.texto}</span>
                    <time dateTime={aviso.criadoEm} className="text-xs text-conteudo-suave">
                      {formatarDataHoraCompleta(aviso.criadoEm)}
                    </time>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p data-politica-avisos className="mt-3 border-t border-borda pt-3 text-center text-xs text-conteudo-suave">
            {TEXTO_RETENCAO_NOTIFICACOES}
          </p>
        </Folha>
      )}

      {agendamento && <FolhaAgendamento papel={agendamento.papel} agendamentoId={agendamento.id} aoFechar={() => setAgendamento(null)} aoMudar={() => undefined} />}
    </>
  );
}
