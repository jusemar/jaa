"use client";

import { POR_PAGINA_PADRAO_AGENDAMENTOS, rotuloData, type Agendamento, type ListaAgendamentosPaginada } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { Aviso, Carregando } from "@/components/ui/primitivos";
import { FolhaAgendamento } from "@/features/agendamentos/components/area-agendamentos";
import { listarAgendamentosPaginados } from "@/features/agendamentos/lib/api-agendamentos";
import { listarAgendamentosUnificados } from "@/features/equipe/lib/api-equipe";
import { useAgendaAtualizada } from "../hooks/use-agenda-atualizada";
import { agruparPorDia, paginaValida } from "../lib/apresentacao-agenda";
import { LinhaAgendamento, PaginacaoAgenda, VazioAgenda } from "./visual-agenda";

/**
 * LISTA DA AGENDA (Próximos ou Histórico) — paginada DE VERDADE no servidor: a API ordena (do mais
 * tarde/recente ao mais cedo/antigo, o id desempata) e devolve total e páginas; aqui só se mostra a
 * página pedida, agrupada por dia na mesma ordem. Mudar itens por página volta à página 1; se o conjunto
 * encolher (cancelamento, conclusão), a página vai para a última que existe.
 */
export function ListaAgenda({
  situacao,
  empresaId,
  fotoDoProfissional,
}: {
  situacao: "proximos" | "anteriores";
  // Empresa com equipe: a lista UNIFICADA (profissionais pela empresa + diretos da agenda dela).
  empresaId?: string;
  fotoDoProfissional?: (identidadeId: string) => string | null;
}) {
  const [porPagina, setPorPagina] = useState<number>(POR_PAGINA_PADRAO_AGENDAMENTOS);
  const [pagina, setPagina] = useState(0);
  const [lista, setLista] = useState<ListaAgendamentosPaginada | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // Cada item abre pela porta de QUEM O ADMINISTRA (`papel`): empresa (vínculo) ou dona da agenda.
  const [aberto, setAberto] = useState<Agendamento | null>(null);
  // Sobe quando algo mudou num agendamento (folha): relê a página.
  const [versao, setVersao] = useState(0);
  const chave = `${situacao}|${porPagina}|${pagina}|${versao}`;
  const [lidaPara, setLidaPara] = useState<string | null>(null);
  // Mudou do outro lado (chegada, conclusão, cancelamento): relê a página aberta, sem F5.
  useAgendaAtualizada(() => setVersao((atual) => atual + 1));

  useEffect(() => {
    let ativo = true;
    const buscar = empresaId ? listarAgendamentosUnificados(empresaId, situacao, pagina, porPagina, "desc") : listarAgendamentosPaginados("profissional", situacao, pagina, porPagina, "desc");
    void buscar.then((resposta) => {
      if (!ativo) return;
      if (!resposta.ok) {
        setErro(resposta.mensagem);
        return;
      }
      const { totalPaginas } = resposta.dados;
      // A página pedida deixou de existir (o conjunto encolheu): vai para a última válida.
      if (totalPaginas > 0 && pagina > totalPaginas - 1) {
        setPagina(paginaValida(pagina, totalPaginas));
        return;
      }
      setErro(null);
      setLista(resposta.dados);
      setLidaPara(chave);
    });
    return () => {
      ativo = false;
    };
  }, [situacao, pagina, porPagina, chave, empresaId]);

  const carregando = lidaPara !== chave;

  return (
    <section aria-label={situacao === "proximos" ? "Próximos atendimentos" : "Histórico de atendimentos"} data-lista-agenda={situacao} className="flex flex-col gap-4">
      {erro && (
        <Aviso tom="erro">
          {erro}{" "}
          <button type="button" className="underline" onClick={() => setVersao((atual) => atual + 1)}>
            Tentar de novo
          </button>
        </Aviso>
      )}
      {!erro && carregando && !lista && <Carregando texto="Carregando agendamentos…" />}
      {lista && lista.total === 0 && (
        <VazioAgenda
          titulo={situacao === "proximos" ? "Nenhum compromisso futuro" : "Nada por aqui ainda"}
          texto={situacao === "proximos" ? "Quando um cliente marcar, o horário aparece aqui." : "Atendimentos passados, cancelados ou concluídos aparecem aqui."}
        />
      )}
      {lista && lista.itens.length > 0 && (
        <div aria-busy={carregando} className={`flex flex-col gap-6 transition-opacity ${carregando ? "opacity-60" : ""}`}>
          {agruparPorDia(lista.itens).map((grupo) => (
            <section key={`${grupo.data}-${grupo.itens[0]?.id}`} aria-label={rotuloData(grupo.data)} className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-conteudo-suave first-letter:uppercase">{rotuloData(grupo.data)}</h3>
              <ul className="flex flex-col gap-3">
                {grupo.itens.map((agendamento) => (
                  <li key={agendamento.id}>
                    <LinhaAgendamento agendamento={agendamento} comProfissional={Boolean(empresaId)} aoAbrir={() => setAberto(agendamento)} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {lista && lista.total > 0 && (
        <PaginacaoAgenda
          pagina={lista.pagina}
          totalPaginas={lista.totalPaginas}
          total={lista.total}
          porPagina={lista.porPagina}
          quantosNaPagina={lista.itens.length}
          aoMudarPagina={setPagina}
          aoMudarPorPagina={(novo) => {
            setPorPagina(novo);
            setPagina(0);
          }}
        />
      )}
      {aberto && (
        <FolhaAgendamento
          papel={aberto.papel}
          agendamentoId={aberto.id}
          fotoProfissionalUrl={fotoDoProfissional?.(aberto.profissional.identidadeId) ?? null}
          aoFechar={() => setAberto(null)}
          aoMudar={() => setVersao((atual) => atual + 1)}
        />
      )}
    </section>
  );
}
