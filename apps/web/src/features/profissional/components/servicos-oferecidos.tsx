"use client";

import { LIMITES_SERVICOS_OFERECIDOS, UNIDADES_DURACAO, type ServicoOferecido } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { IconeLapis, IconeMais, IconeSetaBaixo } from "@/components/ui/icones";
import { Botao, BotaoIcone, CampoSelecao, CampoTexto, CampoTextoLongo, Interruptor } from "@/components/ui/primitivos";
import {
  RASCUNHO_SERVICO_VAZIO,
  interpretarRascunhoServico,
  moverServico,
  precoArrumado,
  precoEDuracao,
  rascunhoAlterado,
  rascunhoDoServico,
  resumoDuracaoDigitada,
  type ErrosRascunhoServico,
  type RascunhoServico,
} from "../lib/oferta-profissional";
import type { AplicarMutacao, AtividadeOperavel, OperacoesAtividade } from "./tipos";

/**
 * SERVIÇOS OFERECIDOS de UMA atividade ("Corte — R$ 40,00 — 1 h"), na aba Serviços da atividade.
 * Um cartão por serviço (ordem, ativo, editar); "Editar" abre o formulário no lugar do cartão e "Novo
 * serviço" abre um vazio no topo. Um formulário aberto por vez, e alteração não salva segura o
 * "Voltar" da atividade. A prévia mostra o que o cliente vê no Agendar. Os mesmos no Perfil Profissional
 * e na Agenda: `operacoes` diz por qual porta gravar.
 */
export function ServicosOferecidos<R>({
  atividade,
  aplicar,
  operacoes,
  pendente,
  aoMudarPendencia,
}: {
  atividade: AtividadeOperavel;
  aplicar: AplicarMutacao<R>;
  operacoes: OperacoesAtividade<R>;
  pendente: string | null;
  aoMudarPendencia: (pendente: boolean) => void;
}) {
  // "novo" = formulário de criação; id = edição daquele serviço; null = só a lista.
  const [abertoEscolhido, setAberto] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState<RascunhoServico>(RASCUNHO_SERVICO_VAZIO);
  const servicos = atividade.servicosOferecidos;
  // Derivado: serviço excluído (ou que sumiu na releitura) fecha o formulário sozinho.
  const aberto = abertoEscolhido === "novo" || servicos.some((servico) => servico.id === abertoEscolhido) ? abertoEscolhido : null;
  const emEdicao = servicos.find((servico) => servico.id === aberto) ?? null;
  const alterado = aberto !== null && rascunhoAlterado(rascunho, emEdicao);
  const noLimite = servicos.length >= LIMITES_SERVICOS_OFERECIDOS.maximoPorAtividade;

  useEffect(() => aoMudarPendencia(alterado), [alterado, aoMudarPendencia]);

  function abrir(servico: ServicoOferecido | null) {
    setRascunho(servico ? rascunhoDoServico(servico) : RASCUNHO_SERVICO_VAZIO);
    setAberto(servico ? servico.id : "novo");
  }

  async function mover(indice: number, passo: 1 | -1) {
    const ids = moverServico(
      servicos.map((servico) => servico.id),
      indice,
      passo,
    );
    if (ids) await aplicar(operacoes.ordenarServicos(atividade.id, ids), { chave: `ordem-${atividade.id}` });
  }

  const formulario = (servico: ServicoOferecido | null) => (
    <FormularioServico
      atividadeId={atividade.id}
      servico={servico}
      rascunho={rascunho}
      aoMudar={setRascunho}
      aplicar={aplicar}
      operacoes={operacoes}
      pendente={pendente}
      aoFechar={() => setAberto(null)}
    />
  );

  const ativos = servicos.filter((servico) => servico.ativo);

  return (
    <section className="flex flex-col gap-3" aria-labelledby={`servicos-${atividade.id}-titulo`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h4 id={`servicos-${atividade.id}-titulo`} className="font-semibold text-conteudo">
            Serviços oferecidos
          </h4>
          <p className="text-sm text-conteudo-suave">O que você faz nesta atividade, com preço e duração. O cliente vê esta lista, nesta ordem.</p>
        </div>
        {aberto === null && !noLimite && (
          <Botao data-novo-servico className="shrink-0" disabled={pendente !== null} onClick={() => abrir(null)}>
            <IconeMais className="h-4 w-4" /> <span className="hidden sm:inline">Novo serviço</span>
            <span className="sm:hidden">Novo</span>
          </Botao>
        )}
      </div>

      {aberto === "novo" && <div className="rounded-jaa border border-marca bg-superficie p-4">{formulario(null)}</div>}

      {servicos.length === 0 && aberto !== "novo" && (
        <div className="flex flex-col items-center gap-1 rounded-jaa border border-dashed border-borda px-4 py-6 text-center">
          <p className="text-sm font-bold text-conteudo">Nenhum serviço ainda</p>
          <p className="text-sm text-conteudo-suave">Cadastre o que você vende nesta atividade: nome, preço e duração. Exemplo: Corte — R$ 40,00 — 1 h.</p>
        </div>
      )}

      {servicos.length > 0 && (
        <ul className="flex flex-col gap-2">
          {servicos.map((servico, indice) => (
            <li key={servico.id} data-servico-oferecido={servico.id} className={`rounded-jaa border p-3 sm:p-4 ${aberto === servico.id ? "border-marca bg-superficie" : servico.ativo ? "border-borda bg-superficie" : "border-borda bg-superficie-suave"}`}>
              {aberto === servico.id ? (
                formulario(servico)
              ) : (
                <div className="flex items-center gap-2 sm:gap-3">
                  <div className="flex flex-col">
                    <BotaoIcone aria-label={`Subir ${servico.nome}`} disabled={indice === 0 || pendente !== null || aberto !== null} onClick={() => void mover(indice, -1)}>
                      <IconeSetaBaixo className="h-4 w-4 rotate-180" />
                    </BotaoIcone>
                    <BotaoIcone aria-label={`Descer ${servico.nome}`} disabled={indice === servicos.length - 1 || pendente !== null || aberto !== null} onClick={() => void mover(indice, 1)}>
                      <IconeSetaBaixo className="h-4 w-4" />
                    </BotaoIcone>
                  </div>
                  <button type="button" className="flex min-w-0 flex-1 flex-col gap-0.5 text-left" disabled={aberto !== null} onClick={() => abrir(servico)}>
                    <span className={`font-semibold ${servico.ativo ? "text-conteudo" : "text-conteudo-suave"}`}>
                      {servico.nome} {!servico.ativo && <span className="text-xs font-normal">· desativado</span>}
                    </span>
                    {servico.descricao && <span className="truncate text-sm text-conteudo-suave">{servico.descricao}</span>}
                    <span className="text-sm text-conteudo">{precoEDuracao(servico)}</span>
                  </button>
                  <Interruptor
                    id={`servico-${servico.id}-ativo-lista`}
                    rotulo={`${servico.nome} ativo`}
                    somenteControle
                    ligado={servico.ativo}
                    disabled={pendente !== null || aberto !== null}
                    aoMudar={(ativo) => void aplicar(operacoes.editarServico(atividade.id, servico.id, { ativo }), { sucesso: ativo ? `${servico.nome} ativado` : `${servico.nome} desativado`, chave: `servico-${servico.id}-ativo` })}
                  />
                  {/* Só ícone: no celular o texto do serviço precisa do espaço. */}
                  <BotaoIcone aparencia="secundario" aria-label={`Editar ${servico.nome}`} title="Editar" disabled={aberto !== null} onClick={() => abrir(servico)}>
                    <IconeLapis className="h-4 w-4" />
                  </BotaoIcone>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {aberto === null && noLimite && <p className="text-sm text-conteudo-suave">Máximo de {LIMITES_SERVICOS_OFERECIDOS.maximoPorAtividade} serviços nesta atividade.</p>}

      {/* Prévia com os dados de verdade: o que aparece ao tocar em "Agendar" na conversa. */}
      {servicos.length > 0 && (
        <details data-previa-servicos className="rounded-jaa bg-conversa-fundo p-4">
          <summary className="cursor-pointer text-sm font-medium text-conteudo">Prévia: o que o cliente vê ao tocar em Agendar</summary>
          <div className="mt-3 flex max-w-sm flex-col gap-2 rounded-jaa bg-superficie p-3 shadow-cartao">
            {ativos.map((servico) => (
              <div key={servico.id} className="flex justify-between gap-2 border-b border-borda pb-2 text-sm last:border-0 last:pb-0">
                <span className="text-conteudo">{servico.nome}</span>
                <span className="shrink-0 text-conteudo-suave">{precoEDuracao(servico)}</span>
              </div>
            ))}
            {ativos.length === 0 && <p className="text-sm text-conteudo-suave">Nenhum serviço ativo.</p>}
            {!atividade.permiteAgendamento && <p className="text-xs text-aviso">Agendamento desligado nesta atividade: o cliente não vê estes serviços no Agendar.</p>}
          </div>
        </details>
      )}
    </section>
  );
}

function FormularioServico<R>({
  atividadeId,
  servico,
  rascunho,
  aoMudar,
  aplicar,
  operacoes,
  pendente,
  aoFechar,
}: {
  atividadeId: string;
  servico: ServicoOferecido | null;
  rascunho: RascunhoServico;
  aoMudar: (rascunho: RascunhoServico) => void;
  aplicar: AplicarMutacao<R>;
  operacoes: OperacoesAtividade<R>;
  pendente: string | null;
  aoFechar: () => void;
}) {
  // Erros só depois de tentar salvar: ninguém leva bronca por um campo que ainda nem preencheu.
  const [erros, setErros] = useState<ErrosRascunhoServico>({});
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false);
  const prefixo = `servico-${servico?.id ?? `novo-${atividadeId}`}`;
  const chaveSalvar = `${prefixo}-salvar`;
  const campo = (nome: keyof RascunhoServico) => (evento: { target: { value: string } }) => aoMudar({ ...rascunho, [nome]: evento.target.value });

  async function salvar() {
    const lido = interpretarRascunhoServico(rascunho);
    setErros(lido.ok ? {} : lido.erros);
    if (!lido.ok) return;
    const requisicao = servico ? operacoes.editarServico(atividadeId, servico.id, lido.entrada) : operacoes.adicionarServico(atividadeId, lido.entrada);
    if (await aplicar(requisicao, { sucesso: servico ? "Serviço salvo" : "Serviço adicionado", chave: chaveSalvar })) aoFechar();
  }

  return (
    <form
      className="flex flex-col gap-3"
      aria-label={servico ? `Editar ${servico.nome}` : "Novo serviço"}
      onSubmit={(evento) => {
        evento.preventDefault();
        void salvar();
      }}
    >
      <CampoTexto id={`${prefixo}-nome`} rotulo="Nome do serviço" placeholder="Ex.: Corte" maxLength={60} value={rascunho.nome} onChange={campo("nome")} erro={erros.nome ?? null} />
      <div className="grid gap-3 sm:grid-cols-2">
        <CampoTexto
          id={`${prefixo}-preco`}
          rotulo="Preço (R$)"
          placeholder="Ex.: 40,00"
          inputMode="decimal"
          value={rascunho.preco}
          onChange={campo("preco")}
          // Ao sair do campo, "40" vira "40,00": escrito como dinheiro, sem máscara durante a digitação.
          onBlur={() => aoMudar({ ...rascunho, preco: precoArrumado(rascunho.preco) })}
          erro={erros.preco ?? null}
        />
        {/* Duração = quantidade + unidade ("6" Horas); a API recebe minutos. Só números inteiros. */}
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-2">
          <CampoTexto
            id={`${prefixo}-duracao`}
            rotulo="Duração"
            inputMode="numeric"
            maxLength={3}
            value={rascunho.duracao}
            onChange={(evento) => aoMudar({ ...rascunho, duracao: evento.target.value.replace(/\D/g, "") })}
            erro={erros.duracao ?? null}
            {...(resumoDuracaoDigitada(rascunho) ? { dica: resumoDuracaoDigitada(rascunho) ?? "" } : {})}
          />
          <CampoSelecao id={`${prefixo}-unidade`} rotulo="Unidade" value={rascunho.unidadeDuracao} onChange={(evento) => aoMudar({ ...rascunho, unidadeDuracao: UNIDADES_DURACAO.find((unidade) => unidade === evento.target.value) ?? "minutos" })}>
            <option value="minutos">Minutos</option>
            <option value="horas">Horas</option>
          </CampoSelecao>
        </div>
      </div>
      <CampoTextoLongo id={`${prefixo}-descricao`} rotulo="Descrição (opcional)" maxLength={300} value={rascunho.descricao} onChange={campo("descricao")} erro={erros.descricao ?? null} />

      {servico && (
        <Interruptor
          id={`${prefixo}-ativo`}
          rotulo="Serviço disponível"
          descricao="Desativado, fica guardado e some do que você oferece."
          ligado={servico.ativo}
          disabled={pendente !== null}
          aoMudar={(ativo) => void aplicar(operacoes.editarServico(atividadeId, servico.id, { ativo }), { sucesso: ativo ? "Serviço ativado" : "Serviço desativado", chave: `${prefixo}-ativo` })}
        />
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        {servico ? (
          confirmandoExclusao ? (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Excluir ${servico.nome}`}>
              <span className="text-sm text-conteudo">Excluir {servico.nome}?</span>
              <Botao
                aparencia="perigo"
                carregando={pendente === `${prefixo}-excluir`}
                textoCarregando="Excluindo…"
                disabled={pendente !== null}
                onClick={() => void aplicar(operacoes.excluirServico(atividadeId, servico.id), { sucesso: "Serviço excluído", chave: `${prefixo}-excluir` })}
              >
                Excluir
              </Botao>
              <Botao aparencia="discreto" onClick={() => setConfirmandoExclusao(false)}>
                Cancelar
              </Botao>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmandoExclusao(true)} className="min-h-11 self-start text-sm text-conteudo-suave underline-offset-2 hover:text-perigo hover:underline sm:min-h-9 sm:self-auto">
              Excluir serviço
            </button>
          )
        ) : (
          <span />
        )}
        <div className="flex flex-wrap gap-2">
          <Botao aparencia="discreto" disabled={pendente === chaveSalvar} onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao type="submit" carregando={pendente === chaveSalvar} disabled={pendente !== null}>
            {servico ? "Salvar" : "Adicionar"}
          </Botao>
        </div>
      </div>
    </form>
  );
}
