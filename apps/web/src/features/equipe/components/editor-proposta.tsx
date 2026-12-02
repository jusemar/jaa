"use client";

import { DESCRICAO_MODELO_VINCULO, NOME_MODELO_VINCULO, type ModeloVinculo, type ProporCondicoesEntrada, type ServicoParaProposta } from "@jaa/contratos";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IconeLixeira, IconeMais } from "@/components/ui/icones";
import { Aviso, Botao, CampoTextoLongo } from "@/components/ui/primitivos";
import { SecaoFinanceiraDaProposta } from "@/features/financeiro/components/secao-financeira-da-proposta";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import {
  NOME_DIA_CURTO,
  adicionarPeriodo,
  alternarDia,
  alternarOferta,
  condicoesDoRascunho,
  mudarOferta,
  mudarPeriodo,
  removerPeriodo,
  servicosDoModelo,
  trocarModelo,
  type RascunhoProposta,
} from "../lib/equipe";

const CAMPO = "h-11 rounded-jaa-compacto border border-borda bg-superficie px-2 text-sm text-conteudo";

/**
 * As CONDIÇÕES de uma proposta, em três blocos curtos: o modelo (quem define), os serviços com preço e
 * duração NESTE vínculo, e a grade semanal do vínculo. Mesma tela para convidar, contrapropor e propor
 * nova condição, dos dois lados — o servidor só aceita o que o lado pode propor (`modelosPermitidos`).
 */
export function EditorProposta({
  servicos,
  modelosPermitidos,
  inicial,
  textoEnviar,
  enviando,
  erro,
  antes,
  aoEnviar,
  aoCancelar,
  aoGerenciarServicos,
  focarHorarios = false,
}: {
  servicos: readonly ServicoParaProposta[];
  modelosPermitidos: readonly ModeloVinculo[];
  inicial: RascunhoProposta;
  textoEnviar: string;
  enviando: boolean;
  erro: string | null;
  // Campos antes das condições (o @usuario do convite).
  antes?: ReactNode;
  aoEnviar: (condicoes: Omit<ProporCondicoesEntrada, "emRespostaA">) => void;
  aoCancelar: () => void;
  // Aberto por "Propor novos horários": rola até a grade e a destaca.
  focarHorarios?: boolean;
  // Abre o cadastro de serviços DA EMPRESA (o mesmo da Agenda) sem sair da proposta.
  aoGerenciarServicos?: (() => void) | undefined;
}) {
  const [rascunho, setRascunho] = useState(inicial);
  const [erroLocal, setErroLocal] = useState<string | null>(null);
  const secaoHorarios = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focarHorarios) secaoHorarios.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [focarHorarios]);
  const visiveis = servicosDoModelo(servicos, rascunho.modelo);
  const grupos = (["empresa", "profissional"] as const).map((origem) => ({ origem, itens: visiveis.filter((servico) => servico.origem === origem) })).filter((grupo) => grupo.itens.length > 0);

  function enviar() {
    const resultado = condicoesDoRascunho(rascunho);
    if (!resultado.ok) {
      setErroLocal(resultado.erro);
      return;
    }
    setErroLocal(null);
    aoEnviar(resultado.condicoes);
  }

  return (
    <div data-editor-proposta className="flex flex-col gap-5">
      {antes}
      <section aria-labelledby="proposta-modelo" className="flex flex-col gap-2">
        <h3 id="proposta-modelo" className="text-sm font-bold text-conteudo">
          Quem define serviços, preços e horários
        </h3>
        <div role="radiogroup" aria-labelledby="proposta-modelo" className="grid gap-2 sm:grid-cols-3">
          {modelosPermitidos.map((modelo) => {
            const escolhido = rascunho.modelo === modelo;
            return (
              <button
                key={modelo}
                type="button"
                role="radio"
                aria-checked={escolhido}
                data-modelo={modelo}
                onClick={() => setRascunho((atual) => trocarModelo(atual, modelo, servicos))}
                className={`flex min-h-11 flex-col items-start gap-0.5 rounded-jaa-compacto border px-3 py-2 text-left text-sm ${escolhido ? "border-marca bg-marca-suave text-marca-suave-conteudo" : "border-borda bg-superficie text-conteudo hover:border-marca"}`}
              >
                <span className="font-semibold">{NOME_MODELO_VINCULO[modelo]}</span>
                <span className="text-xs text-conteudo-suave">{DESCRICAO_MODELO_VINCULO[modelo]}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="proposta-servicos" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="proposta-servicos" className="text-sm font-bold text-conteudo">
            Serviços neste vínculo
          </h3>
          {aoGerenciarServicos && (
            <Botao type="button" aparencia="secundario" data-gerenciar-servicos className="!min-h-9" onClick={aoGerenciarServicos}>
              {grupos.length === 0 ? "Cadastrar serviço" : "Serviços da empresa"}
            </Botao>
          )}
        </div>
        <p className="text-xs text-conteudo-suave">
          Marque os serviços deste profissional. O preço e a duração aqui valem só para este vínculo; o preço padrão da empresa e vínculos já aceitos não mudam.
        </p>
        {grupos.length === 0 && (
          <p data-sem-servicos className="text-sm text-conteudo-suave">
            {aoGerenciarServicos ? "Ainda não há serviços neste modelo. Toque em “Cadastrar serviço” — o convite continua aqui." : "Nenhum serviço disponível neste modelo. Cadastre serviços na Agenda para usá-los aqui."}
          </p>
        )}
        {grupos.map((grupo) => (
          <div key={grupo.origem} className="flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-conteudo-suave">{grupo.origem === "empresa" ? "Da empresa" : "Do profissional"}</p>
            <ul className="flex flex-col divide-y divide-borda rounded-jaa-compacto border border-borda">
              {grupo.itens.map((servico) => {
                const oferta = rascunho.ofertas.find((item) => item.servicoId === servico.id);
                return (
                  <li key={servico.id} data-servico-proposta={servico.id} className="flex flex-col gap-2 p-3">
                    <label className="flex min-h-11 items-center gap-3">
                      <input type="checkbox" checked={Boolean(oferta)} onChange={() => setRascunho((atual) => alternarOferta(atual, servico))} className="h-5 w-5 shrink-0 accent-marca" />
                      <span className="flex min-w-0 flex-col">
                        <span className="font-medium text-conteudo [overflow-wrap:anywhere]">{servico.nome}</span>
                        <span className="text-xs text-conteudo-suave">
                          {servico.atividade} · preço padrão {formatarPrecoCentavos(servico.precoCentavos)} · {servico.duracaoMinutos} min
                        </span>
                      </span>
                    </label>
                    {oferta && (
                      <div className="flex flex-wrap items-end gap-3 pl-8">
                        <label className="flex flex-col gap-1 text-xs text-conteudo-suave">
                          Preço neste vínculo (R$)
                          <input
                            inputMode="decimal"
                            value={oferta.preco}
                            data-preco-oferta
                            onChange={(evento) => setRascunho((atual) => mudarOferta(atual, servico.id, { preco: evento.target.value }))}
                            className={`${CAMPO} w-28`}
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-conteudo-suave">
                          Duração neste vínculo (min)
                          <input
                            type="number"
                            min={5}
                            max={720}
                            step={5}
                            value={oferta.duracaoMinutos}
                            onChange={(evento) => setRascunho((atual) => mudarOferta(atual, servico.id, { duracaoMinutos: Number(evento.target.value) }))}
                            className={`${CAMPO} w-24`}
                          />
                        </label>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>

      <section ref={secaoHorarios} aria-labelledby="proposta-grade" className={`flex flex-col gap-2 ${focarHorarios ? "rounded-jaa ring-2 ring-marca/40 ring-offset-4 ring-offset-superficie" : ""}`}>
        <h3 id="proposta-grade" className="text-sm font-bold text-conteudo">
          Horários neste vínculo
        </h3>
        <p className="text-xs text-conteudo-suave">Quando o profissional atende pela empresa. Um horário ocupado em qualquer lugar nunca é oferecido.</p>
        <div className="grid grid-cols-7 gap-1" role="group" aria-label="Dias da semana">
          {[1, 2, 3, 4, 5, 6, 7].map((dia) => {
            const ligado = rascunho.periodos.some((periodo) => periodo.diaSemana === dia);
            return (
              <button
                key={dia}
                type="button"
                aria-pressed={ligado}
                data-dia-grade={dia}
                onClick={() => setRascunho((atual) => ({ ...atual, periodos: alternarDia(atual.periodos, dia) }))}
                className={`min-h-11 rounded-jaa-compacto border text-xs font-semibold ${ligado ? "border-marca bg-marca text-marca-conteudo" : "border-borda bg-superficie text-conteudo-suave"}`}
              >
                {NOME_DIA_CURTO[dia]}
              </button>
            );
          })}
        </div>
        <ul className="flex flex-col gap-2">
          {[1, 2, 3, 4, 5, 6, 7]
            .filter((dia) => rascunho.periodos.some((periodo) => periodo.diaSemana === dia))
            .map((dia) => (
              <li key={dia} className="flex flex-wrap items-center gap-2 rounded-jaa-compacto bg-superficie-suave p-2">
                <span className="w-10 text-sm font-semibold text-conteudo">{NOME_DIA_CURTO[dia]}</span>
                {rascunho.periodos.map((periodo, indice) =>
                  periodo.diaSemana !== dia ? null : (
                    <span key={indice} className="flex items-center gap-1">
                      <input type="time" aria-label={`Início ${NOME_DIA_CURTO[dia]}`} value={periodo.inicio} onChange={(evento) => setRascunho((atual) => ({ ...atual, periodos: mudarPeriodo(atual.periodos, indice, "inicio", evento.target.value) }))} className={CAMPO} />
                      <span className="text-conteudo-suave">–</span>
                      <input type="time" aria-label={`Fim ${NOME_DIA_CURTO[dia]}`} value={periodo.fim === "24:00" ? "23:59" : periodo.fim} onChange={(evento) => setRascunho((atual) => ({ ...atual, periodos: mudarPeriodo(atual.periodos, indice, "fim", evento.target.value) }))} className={CAMPO} />
                      <button type="button" aria-label="Remover horário" onClick={() => setRascunho((atual) => ({ ...atual, periodos: removerPeriodo(atual.periodos, indice) }))} className="flex h-11 w-11 items-center justify-center rounded-jaa-compacto text-conteudo-suave hover:bg-realce">
                        <IconeLixeira className="h-4 w-4" />
                      </button>
                    </span>
                  ),
                )}
                <button type="button" onClick={() => setRascunho((atual) => ({ ...atual, periodos: adicionarPeriodo(atual.periodos, dia) }))} className="flex min-h-11 items-center gap-1 rounded-jaa-compacto px-2 text-xs font-medium text-marca hover:bg-realce">
                  <IconeMais className="h-4 w-4" /> Horário
                </button>
              </li>
            ))}
        </ul>
      </section>

      <SecaoFinanceiraDaProposta
        rascunho={rascunho}
        nomeDoServico={(servicoId) => servicos.find((servico) => servico.id === servicoId)?.nome ?? ""}
        aoMudar={(financeiro) => setRascunho((atual) => ({ ...atual, financeiro }))}
        aoMudarExcecao={(servicoId, excecao) => setRascunho((atual) => mudarOferta(atual, servicoId, { excecao }))}
      />

      <CampoTextoLongo id="proposta-mensagem" rotulo="Mensagem (opcional)" value={rascunho.mensagem} maxLength={500} onChange={(evento) => setRascunho((atual) => ({ ...atual, mensagem: evento.target.value }))} />

      {(erroLocal ?? erro) && <Aviso tom="erro">{erroLocal ?? erro}</Aviso>}
      <div className="flex flex-wrap justify-end gap-2">
        <Botao aparencia="secundario" onClick={aoCancelar}>
          Cancelar
        </Botao>
        <Botao data-enviar-proposta carregando={enviando} textoCarregando="Enviando…" onClick={enviar}>
          {textoEnviar}
        </Botao>
      </div>
    </div>
  );
}
