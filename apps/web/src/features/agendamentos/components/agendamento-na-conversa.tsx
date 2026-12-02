"use client";

import { detalhesDoCardAgendamento, modeloCardAgendamento, type LinhaDetalheCard, type ResumoAgendamentoNaConversa, type TomCardAgendamento } from "@jaa/contratos";
import { useId, useState, type ReactNode } from "react";
import { IconeCalendario, IconeCheck, IconeFechar, IconeInformacao, IconeRelogio, IconeSetaBaixo } from "@/components/ui/icones";
import { obterAgendamento } from "../lib/api-agendamentos";
import { FolhaAgendamento } from "./area-agendamentos";

/*
 * CARD INTELIGENTE DE AGENDAMENTO na conversa: o compromisso inteiro à vista (situação, serviço, data, hora,
 * duração e valor) e "Mais detalhes", que EXPANDE no próprio card — sem navegar. O modelo de apresentação é
 * compartilhado com o app (`modeloCardAgendamento`, `detalhesDoCardAgendamento` em @jaa/contratos).
 *
 * O resumo vem da mensagem e é sempre o estado ATUAL (o servidor republica o mesmo card quando o agendamento muda:
 * nada é duplicado nem reescrito). Os detalhes vêm da rota do próprio agendamento, que já respeita o lado de quem
 * vê; expandir só LÊ — não muda o agendamento nem cria registro algum. "Abrir agendamento" abre ESTE agendamento
 * (pelo id real), nunca um histórico genérico.
 */

type Papel = "cliente" | "profissional" | "empresa";

// Só tokens do Design System: seleção oficial (selecionado-fundo/marca-forte), neutro e aviso.
const TOM: Record<TomCardAgendamento, { bolha: string; titulo: string }> = {
  confirmado: { bolha: "bg-selecionado-fundo text-marca-forte", titulo: "text-conteudo" },
  andamento: { bolha: "bg-selecionado-fundo text-marca-forte", titulo: "text-conteudo" },
  concluido: { bolha: "bg-selecionado-fundo text-marca-forte", titulo: "text-conteudo" },
  cancelado: { bolha: "bg-superficie-suave text-conteudo-suave", titulo: "text-conteudo-suave" },
  falta: { bolha: "bg-aviso/10 text-aviso", titulo: "text-aviso" },
};

function IconeDoTom({ tom }: { tom: TomCardAgendamento }) {
  if (tom === "concluido") return <IconeCheck className="h-4 w-4" />;
  if (tom === "cancelado") return <IconeFechar className="h-4 w-4" />;
  if (tom === "falta") return <IconeInformacao className="h-4 w-4" />;
  if (tom === "andamento") return <IconeRelogio className="h-4 w-4" />;
  return <IconeCalendario className="h-4 w-4" />;
}

type Detalhes = { estado: "fechado" } | { estado: "carregando" } | { estado: "erro"; mensagem: string } | { estado: "aberto"; linhas: LinhaDetalheCard[] };

export function AgendamentoNaConversaApresentacao({
  resumo,
  contraparte,
  rodape,
  detalhes,
  aoAlternarDetalhes,
  aoAbrir,
}: {
  resumo: ResumoAgendamentoNaConversa;
  // A outra parte da conversa (a empresa para o cliente, o cliente para a empresa/profissional).
  contraparte: string;
  rodape?: ReactNode;
  detalhes: Detalhes;
  aoAlternarDetalhes: () => void;
  aoAbrir: () => void;
}) {
  const modelo = modeloCardAgendamento(resumo);
  const tom = TOM[modelo.tom];
  const idDetalhes = useId();
  const expandido = detalhes.estado !== "fechado";
  return (
    <section data-card-agendamento={resumo.id} data-status={resumo.status} aria-label={`${modelo.titulo}: ${modelo.servico}`} className="flex w-full flex-col overflow-hidden rounded-jaa border border-borda bg-superficie shadow-balao">
      <header className="flex items-center gap-2.5 border-b border-borda px-3.5 py-2.5">
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${tom.bolha}`} aria-hidden="true">
          <IconeDoTom tom={modelo.tom} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span data-titulo-card className={`text-sm font-semibold [overflow-wrap:anywhere] ${tom.titulo}`}>{modelo.titulo}</span>
          <span className="truncate text-xs text-conteudo-suave">{contraparte}</span>
        </span>
        {modelo.tom === "confirmado" && <IconeCheck aria-hidden className="h-4 w-4 shrink-0 text-marca-forte" />}
      </header>

      <div className="flex flex-col gap-3 px-3.5 py-3">
        <p className="text-base font-semibold text-conteudo [overflow-wrap:anywhere]">{modelo.servico}</p>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div className="flex min-w-0 items-start gap-2">
            <IconeCalendario aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-conteudo-suave" />
            <span className="flex min-w-0 flex-col">
              <dt className="sr-only">Data</dt>
              <dd data-quando className={`font-semibold tabular-nums ${modelo.riscado ? "text-conteudo-suave line-through" : "text-conteudo"}`}>
                {modelo.data}
              </dd>
              <dd className="text-xs text-conteudo-suave">{modelo.diaDaSemana}</dd>
            </span>
          </div>
          <div className="flex min-w-0 items-start gap-2">
            <IconeRelogio aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-conteudo-suave" />
            <span className="flex min-w-0 flex-col">
              <dt className="sr-only">Horário e duração</dt>
              <dd className={`font-semibold tabular-nums ${modelo.riscado ? "text-conteudo-suave line-through" : "text-conteudo"}`}>{modelo.hora}</dd>
              <dd className="text-xs text-conteudo-suave">{modelo.duracao}</dd>
            </span>
          </div>
        </dl>
        <div className="flex flex-col gap-0.5 border-t border-borda pt-2.5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-conteudo-suave">{modelo.valor.rotulo}</span>
            <span data-valor-card className="whitespace-nowrap font-semibold tabular-nums text-conteudo">
              {modelo.valor.valor}
            </span>
          </div>
          {modelo.valor.detalhe && <span className="text-xs text-conteudo-suave">{modelo.valor.detalhe}</span>}
        </div>

        {detalhes.estado !== "fechado" && (
          <div id={idDetalhes} data-detalhes-card className="flex flex-col gap-2 rounded-jaa-compacto bg-superficie-suave px-3 py-2.5 text-sm">
            {detalhes.estado === "carregando" && <p className="text-conteudo-suave">Carregando detalhes…</p>}
            {detalhes.estado === "erro" && <p className="text-perigo">{detalhes.mensagem}</p>}
            {detalhes.estado === "aberto" && (
              <>
                {detalhes.linhas.length > 0 ? (
                  <dl className="flex flex-col gap-1.5">
                    {detalhes.linhas.map((linha) => (
                      <div key={linha.rotulo} className="flex items-baseline justify-between gap-3">
                        <dt className="shrink-0 text-conteudo-suave">{linha.rotulo}</dt>
                        <dd className="min-w-0 text-right text-conteudo [overflow-wrap:anywhere]">{linha.valor}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-conteudo-suave">Sem outras informações.</p>
                )}
                <button type="button" data-abrir-agendamento onClick={aoAbrir} className="self-start text-xs font-semibold text-marca-forte hover:underline">
                  Abrir agendamento
                </button>
              </>
            )}
          </div>
        )}

        <button
          type="button"
          data-mais-detalhes
          aria-expanded={expandido}
          aria-controls={expandido ? idDetalhes : undefined}
          onClick={aoAlternarDetalhes}
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-jaa-compacto border border-borda text-sm font-medium text-conteudo hover:bg-realce sm:min-h-9"
        >
          {expandido ? "Menos detalhes" : "Mais detalhes"}
          <IconeSetaBaixo aria-hidden className={`h-4 w-4 transition-transform ${expandido ? "rotate-180" : ""}`} />
        </button>
        {rodape && <div className="-mt-1 flex justify-end">{rodape}</div>}
      </div>
    </section>
  );
}

/** O card com os detalhes expansíveis (lidos sob demanda) e o agendamento completo a um toque. */
export function AgendamentoNaConversa({ resumo, papel, contraparte, rodape }: { resumo: ResumoAgendamentoNaConversa; papel: Papel; contraparte: string; rodape?: ReactNode }) {
  const [detalhes, setDetalhes] = useState<Detalhes>({ estado: "fechado" });
  const [aberto, setAberto] = useState(false);

  async function alternar() {
    if (detalhes.estado !== "fechado") return setDetalhes({ estado: "fechado" });
    setDetalhes({ estado: "carregando" });
    const resposta = await obterAgendamento(papel, resumo.id);
    setDetalhes(resposta.ok ? { estado: "aberto", linhas: detalhesDoCardAgendamento(resposta.dados.agendamento, papel, contraparte) } : { estado: "erro", mensagem: resposta.mensagem });
  }

  return (
    <>
      <AgendamentoNaConversaApresentacao resumo={resumo} contraparte={contraparte} rodape={rodape} detalhes={detalhes} aoAlternarDetalhes={() => void alternar()} aoAbrir={() => setAberto(true)} />
      {aberto && <FolhaAgendamento papel={papel} agendamentoId={resumo.id} aoFechar={() => setAberto(false)} aoMudar={() => undefined} />}
    </>
  );
}
