"use client";

import { LIMITES_PALAVRAS_CHAVE } from "@jaa/contratos";
import { useState } from "react";
import { IconeFechar, IconeMais } from "@/components/ui/icones";
import { Botao, Secao } from "@/components/ui/primitivos";
import { salvarPalavrasChave } from "../lib/api-perfil-profissional";
import { adicionarPalavra } from "../lib/oferta-profissional";
import type { PropsEtapa } from "./tipos";

/**
 * "PALAVRAS PELAS QUAIS PODEM ME ENCONTRAR": termos livres do perfil (até 10) para o que o catálogo
 * não prevê. Adicionar e remover salvam na hora a lista inteira — não há "Salvar" a esquecer.
 */
export function SecaoPalavrasChave({ perfil, aplicar, pendente }: PropsEtapa) {
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const palavras = perfil.palavrasChave;
  const cheia = palavras.length >= LIMITES_PALAVRAS_CHAVE.maximoPorPerfil;

  async function adicionar() {
    const resultado = adicionarPalavra(palavras, texto);
    if (!resultado.ok) {
      setErro(resultado.erro);
      return;
    }
    setErro(null);
    if (await aplicar(salvarPalavrasChave(resultado.palavras), { chave: "palavras-chave" })) setTexto("");
  }

  return (
    <Secao titulo="Palavras pelas quais podem me encontrar" descricao={`${palavras.length} de ${LIMITES_PALAVRAS_CHAVE.maximoPorPerfil}`}>
      <p className="text-sm text-conteudo-suave">O que você resolve e a lista de atividades não diz. Exemplo: chuveiro, tomada, ventilador de teto.</p>

      {palavras.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Suas palavras">
          {palavras.map((palavra, indice) => (
            <li key={palavra} className="inline-flex min-h-11 items-center gap-1 rounded-full border border-borda bg-superficie pl-3 text-sm text-conteudo sm:min-h-9">
              {palavra}
              <button
                type="button"
                aria-label={`Remover ${palavra}`}
                disabled={pendente !== null}
                onClick={() => void aplicar(salvarPalavrasChave(palavras.filter((_, outro) => outro !== indice)), { chave: "palavras-chave" })}
                className="grid h-11 w-9 place-items-center rounded-full text-conteudo-suave hover:text-perigo disabled:opacity-50 sm:h-9"
              >
                <IconeFechar className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {cheia ? (
        <p className="text-sm text-conteudo-suave">Você chegou ao máximo de {LIMITES_PALAVRAS_CHAVE.maximoPorPerfil} palavras. Remova uma para incluir outra.</p>
      ) : (
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(evento) => {
            evento.preventDefault();
            void adicionar();
          }}
        >
          <label htmlFor="nova-palavra-chave" className="text-sm font-medium text-conteudo">
            Nova palavra ou expressão
          </label>
          <div className="flex gap-2">
            <input
              id="nova-palavra-chave"
              value={texto}
              maxLength={LIMITES_PALAVRAS_CHAVE.tamanhoMaximo + 10}
              placeholder="Ex.: troca de disjuntor"
              aria-invalid={erro ? true : undefined}
              aria-describedby={erro ? "nova-palavra-chave-erro" : undefined}
              onChange={(evento) => {
                setTexto(evento.target.value);
                setErro(null);
              }}
              className="min-h-11 w-full min-w-0 rounded-jaa-compacto border border-borda bg-superficie px-3 text-base text-conteudo placeholder:text-conteudo-suave/60"
            />
            <Botao type="submit" aparencia="secundario" carregando={pendente === "palavras-chave"} textoCarregando="Salvando…" disabled={pendente !== null || texto.trim() === ""}>
              <IconeMais className="h-4 w-4" /> Adicionar
            </Botao>
          </div>
          {erro && (
            <p id="nova-palavra-chave-erro" role="alert" className="text-xs text-perigo">
              {erro}
            </p>
          )}
        </form>
      )}
    </Secao>
  );
}
