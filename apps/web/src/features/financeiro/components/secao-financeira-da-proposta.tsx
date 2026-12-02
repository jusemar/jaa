"use client";

import { NOME_PERIODICIDADE_ACERTO, NOME_QUEM_CONCEDE_DESCONTO, NOME_TIPO_COMISSAO, PERIODICIDADES_ACERTO, QUEM_CONCEDE_DESCONTO, TIPOS_COMISSAO, type TipoComissao } from "@jaa/contratos";
import { CampoSelecao, CampoTexto, Interruptor } from "@/components/ui/primitivos";
import type { RascunhoProposta } from "@/features/equipe/lib/equipe";
import type { RascunhoFinanceiro, RascunhoRegra } from "../lib/financeiro";

/** Tipo da comissão + o valor dele, usado na regra padrão e nas exceções. */
function CamposDaRegra({ id, regra, aoMudar }: { id: string; regra: RascunhoRegra; aoMudar: (regra: RascunhoRegra) => void }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-36 flex-1">
        <CampoSelecao id={`${id}-tipo`} rotulo="Comissão da empresa" data-comissao-tipo={id} value={regra.tipo} onChange={(evento) => aoMudar({ ...regra, tipo: evento.target.value as TipoComissao })}>
          {TIPOS_COMISSAO.map((tipo) => (
            <option key={tipo} value={tipo}>
              {NOME_TIPO_COMISSAO[tipo]}
            </option>
          ))}
        </CampoSelecao>
      </div>
      {regra.tipo === "percentual" && (
        <div className="w-28">
          <CampoTexto id={`${id}-percentual`} rotulo="Percentual (%)" inputMode="decimal" placeholder="20" data-comissao-percentual={id} value={regra.percentual} onChange={(evento) => aoMudar({ ...regra, percentual: evento.target.value })} />
        </div>
      )}
      {regra.tipo === "fixo" && (
        <div className="w-28">
          <CampoTexto id={`${id}-fixo`} rotulo="Valor (R$)" inputMode="decimal" placeholder="30,00" data-comissao-fixo={id} value={regra.fixo} onChange={(evento) => aoMudar({ ...regra, fixo: evento.target.value })} />
        </div>
      )}
    </div>
  );
}

/**
 * O DINHEIRO da proposta: entra na MESMA negociação do vínculo. Só vale depois do aceite do outro lado e só para
 * atendimentos concluídos dali em diante. Em vínculo que nunca tratou disso, combinar é opcional.
 */
export function SecaoFinanceiraDaProposta({
  rascunho,
  nomeDoServico,
  aoMudar,
  aoMudarExcecao,
}: {
  rascunho: RascunhoProposta;
  nomeDoServico: (servicoId: string) => string;
  aoMudar: (financeiro: RascunhoFinanceiro) => void;
  aoMudarExcecao: (servicoId: string, excecao: RascunhoRegra | null) => void;
}) {
  const { financeiro, financeiroObrigatorio } = rascunho;
  const ligado = financeiroObrigatorio || financeiro.combinar;
  return (
    <section aria-labelledby="proposta-financeiro" data-secao-financeira className="flex flex-col gap-3">
      <h3 id="proposta-financeiro" className="text-sm font-bold text-conteudo">
        Comissão e recebimento
      </h3>
      <p className="text-xs text-conteudo-suave">O Jaaa só organiza o que foi combinado: nenhum valor passa por aqui. Vale depois do aceite, para os atendimentos concluídos a partir daí.</p>
      {!financeiroObrigatorio && <Interruptor id="combinar-financeiro" rotulo="Combinar agora" ligado={financeiro.combinar} aoMudar={(combinar) => aoMudar({ ...financeiro, combinar })} />}
      {ligado && (
        <>
          <CamposDaRegra id="comissao-padrao" regra={financeiro.regra} aoMudar={(regra) => aoMudar({ ...financeiro, regra })} />
          {/* Sem escolha: no atendimento pela empresa, quem recebe do cliente é a empresa (regra do servidor). */}
          <p data-recebedor-informativo className="rounded-jaa-compacto bg-superficie-suave px-3 py-2 text-sm text-conteudo">
            <span className="font-medium">Quem recebe do cliente: a empresa.</span> O profissional recebe a parte dele depois, conforme estas condições.
            {financeiro.recebedor === "profissional" && (
              <span className="mt-1 block text-xs text-conteudo-suave">Hoje vale a condição anterior (o profissional recebe do cliente). Se esta proposta for aceita, o recebimento passa para a empresa.</span>
            )}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <CampoSelecao id="periodicidade" rotulo="Referência de acerto" value={financeiro.periodicidade} onChange={(evento) => aoMudar({ ...financeiro, periodicidade: evento.target.value as RascunhoFinanceiro["periodicidade"] })}>
              {PERIODICIDADES_ACERTO.map((periodicidade) => (
                <option key={periodicidade} value={periodicidade}>
                  {NOME_PERIODICIDADE_ACERTO[periodicidade]}
                </option>
              ))}
            </CampoSelecao>
            <CampoSelecao id="desconto-quem" rotulo="Quem pode dar desconto" value={financeiro.descontoQuem} onChange={(evento) => aoMudar({ ...financeiro, descontoQuem: evento.target.value as RascunhoFinanceiro["descontoQuem"] })}>
              {QUEM_CONCEDE_DESCONTO.map((quem) => (
                <option key={quem} value={quem}>
                  {NOME_QUEM_CONCEDE_DESCONTO[quem]}
                </option>
              ))}
            </CampoSelecao>
            <CampoTexto id="desconto-limite" rotulo="Até quanto sem pedir aceite (%)" inputMode="decimal" data-desconto-limite value={financeiro.descontoLimite} onChange={(evento) => aoMudar({ ...financeiro, descontoLimite: evento.target.value })} />
          </div>
          {rascunho.ofertas.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-conteudo-suave">Comissão diferente por serviço</p>
              <ul className="flex flex-col divide-y divide-borda rounded-jaa-compacto border border-borda">
                {rascunho.ofertas.map((oferta) => (
                  <li key={oferta.servicoId} data-excecao-servico={oferta.servicoId} className="flex flex-col gap-2 p-3">
                    <label className="flex min-h-11 items-center gap-3 text-sm text-conteudo">
                      <input type="checkbox" checked={Boolean(oferta.excecao)} onChange={() => aoMudarExcecao(oferta.servicoId, oferta.excecao ? null : { tipo: "percentual", percentual: "", fixo: "" })} className="h-5 w-5 shrink-0 accent-marca" />
                      <span className="[overflow-wrap:anywhere]">{nomeDoServico(oferta.servicoId)}</span>
                    </label>
                    {oferta.excecao && <CamposDaRegra id={`excecao-${oferta.servicoId}`} regra={oferta.excecao} aoMudar={(regra) => aoMudarExcecao(oferta.servicoId, regra)} />}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
