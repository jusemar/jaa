"use client";

import { RASCUNHO_ATIVIDADE_NAO_ENCONTRADA, type AtividadeSugerida, type ServicoCatalogo } from "@jaa/contratos";
import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { IconeMais } from "@/components/ui/icones";
import { Botao } from "@/components/ui/primitivos";
import { falarComSuporte } from "@/features/suporte/lib/suporte";
import { pesquisarAtividades } from "../lib/api-perfil-profissional";
import {
  ESPERA_PESQUISA_ATIVIDADE_MS,
  TEXTO_ATIVIDADE_NAO_ENCONTRADA,
  detalheDaSugestao,
  devePesquisarAtividade,
  mensagemPesquisaAtividade,
  sugestoesEscolhiveis,
  type SituacaoPesquisaAtividade,
} from "../lib/pesquisa-atividade";

/**
 * ESCOLHER A ATIVIDADE pesquisando (mesma regra do app): digita-se e a API devolve até 5 do catálogo
 * oficial do Jaaa. Setas navegam, Enter escolhe, Esc cancela. Faltou a atividade, o Suporte abre com o
 * rascunho pronto — nada é enviado sozinho.
 */
export function PesquisaAtividade({
  catalogo,
  pendente,
  aoEscolher,
  aoCancelar,
}: {
  catalogo: ReadonlyMap<string, ServicoCatalogo>;
  pendente: string | null;
  aoEscolher: (servico: ServicoCatalogo) => void;
  aoCancelar: () => void;
}) {
  const id = useId();
  const idLista = `${id}-lista`;
  const [texto, setTexto] = useState("");
  const [sugestoes, setSugestoes] = useState<AtividadeSugerida[]>([]);
  const [situacao, setSituacao] = useState<SituacaoPesquisaAtividade>("ocioso");
  const [destaque, setDestaque] = useState(0);

  useEffect(() => {
    if (!devePesquisarAtividade(texto)) return;
    let ativo = true;
    const temporizador = setTimeout(() => {
      setSituacao("buscando");
      void pesquisarAtividades(texto.trim()).then((resposta) => {
        if (!ativo) return;
        setSugestoes(resposta.ok ? resposta.dados : []);
        setDestaque(0);
        setSituacao(resposta.ok ? "pronto" : "erro");
      });
    }, ESPERA_PESQUISA_ATIVIDADE_MS);
    return () => {
      ativo = false;
      clearTimeout(temporizador);
    };
  }, [texto]);

  // Com menos de 2 letras não há sugestão (nem a de uma pesquisa anterior).
  const visiveis = devePesquisarAtividade(texto) ? sugestoesEscolhiveis(sugestoes, catalogo) : [];
  const mensagem = mensagemPesquisaAtividade(texto, situacao, visiveis.length);
  const ativo = visiveis[Math.min(destaque, visiveis.length - 1)];

  function teclar(evento: KeyboardEvent<HTMLInputElement>) {
    if ((evento.key === "ArrowDown" || evento.key === "ArrowUp") && visiveis.length > 0) {
      evento.preventDefault();
      const passo = evento.key === "ArrowDown" ? 1 : -1;
      setDestaque((atual) => (atual + passo + visiveis.length) % visiveis.length);
    } else if (evento.key === "Enter" && ativo && pendente === null) {
      evento.preventDefault();
      aoEscolher(ativo.servico);
    } else if (evento.key === "Escape") {
      aoCancelar();
    }
  }

  return (
    <div data-pesquisa-atividade className="flex flex-col gap-3 rounded-jaa-compacto border border-borda bg-superficie-suave p-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-sm font-medium text-conteudo">
          Qual é a sua atividade?
        </label>
        <input
          id={id}
          type="search"
          role="combobox"
          aria-expanded={visiveis.length > 0}
          aria-controls={idLista}
          aria-autocomplete="list"
          aria-activedescendant={ativo ? `${idLista}-${ativo.sugestao.id}` : undefined}
          autoComplete="off"
          autoFocus
          maxLength={80}
          placeholder="Pesquisar atividade"
          value={texto}
          onChange={(evento) => setTexto(evento.target.value)}
          onKeyDown={teclar}
          className="min-h-11 w-full rounded-jaa-compacto border border-borda bg-superficie px-3 text-base text-conteudo"
        />
        {mensagem && (
          <p role="status" className="text-xs text-conteudo-suave">
            {mensagem}
          </p>
        )}
      </div>

      {visiveis.length > 0 && (
        <ul id={idLista} role="listbox" aria-label="Atividades encontradas" className="overflow-hidden rounded-jaa-compacto border border-borda bg-superficie">
          {visiveis.map(({ sugestao, servico }) => {
            const adicionando = pendente === `adicionar-${servico.id}`;
            return (
              <li
                key={sugestao.id}
                id={`${idLista}-${sugestao.id}`}
                role="option"
                aria-selected={sugestao.id === ativo?.sugestao.id}
                aria-disabled={pendente !== null}
                // mousedown (e não click): escolhe antes de o campo perder o foco.
                onMouseDown={(evento) => {
                  evento.preventDefault();
                  if (pendente === null) aoEscolher(servico);
                }}
                className={`flex min-h-11 cursor-pointer items-center gap-3 border-t border-borda px-3 py-2 first:border-t-0 aria-disabled:cursor-default aria-disabled:opacity-60 ${sugestao.id === ativo?.sugestao.id ? "bg-marca-suave" : ""}`}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-medium text-conteudo">{sugestao.nome}</span>
                  <span className="text-xs text-conteudo-suave">{adicionando ? "Adicionando…" : detalheDaSugestao(sugestao)}</span>
                </span>
                <IconeMais className="h-4 w-4 shrink-0 text-marca" />
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Botao aparencia="discreto" disabled={pendente !== null} onClick={aoCancelar}>
          Cancelar
        </Botao>
        {/* O catálogo é do Jaaa (não é campo livre): faltou a atividade, o Suporte ajuda. */}
        <button
          type="button"
          data-atividade-nao-encontrada
          onClick={() => falarComSuporte(RASCUNHO_ATIVIDADE_NAO_ENCONTRADA)}
          className="min-h-11 text-left text-sm text-conteudo-suave underline-offset-2 hover:text-marca hover:underline"
        >
          {TEXTO_ATIVIDADE_NAO_ENCONTRADA}
        </button>
      </div>
    </div>
  );
}
