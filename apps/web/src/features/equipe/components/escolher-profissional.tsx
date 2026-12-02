"use client";

import type { IdentidadeVisivel, VinculoProfissional } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { Botao, CampoTexto } from "@/components/ui/primitivos";
import { pesquisarNoJaa } from "@/features/contatos/lib/api-contatos";
import { buscarIdentidadePublica } from "@/features/perfil/lib/api-perfil";
import { candidatosAoConvite, ROTULO_SITUACAO_NA_EQUIPE, situacaoNaEquipe, TERMO_MINIMO_CONVITE } from "../lib/convite";

/**
 * QUEM CONVIDAR: pesquisa pelo nome ou @usuario enquanto se digita (a mesma pesquisa das conversas, com
 * espera de 300 ms), com foto, nome e @usuario. Só pessoas; quem já tem vínculo em aberto aparece marcado e
 * abre o vínculo existente em vez de convidar de novo. Digitar o @usuario exato e "Continuar" também vale:
 * a identidade é conferida (pessoa existente) antes de seguir.
 */
export function EscolherProfissional({
  euIdentidadeId,
  vinculos,
  aoEscolher,
  aoAbrirVinculo,
}: {
  euIdentidadeId: string;
  vinculos: readonly VinculoProfissional[] | null;
  aoEscolher: (pessoa: IdentidadeVisivel) => void;
  aoAbrirVinculo: (vinculoId: string) => void;
}) {
  const [termo, setTermo] = useState("");
  const [resultado, setResultado] = useState<{ termo: string; pessoas: IdentidadeVisivel[] | null; erro: string | null } | null>(null);
  const [conferindo, setConferindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const limpo = termo.trim();
  const valido = limpo.replace(/^@/, "").length >= TERMO_MINIMO_CONVITE;

  useEffect(() => {
    if (!valido) return undefined;
    const espera = setTimeout(() => {
      void pesquisarNoJaa(limpo).then((resposta) =>
        setResultado(resposta.ok ? { termo: limpo, pessoas: candidatosAoConvite(resposta.dados, euIdentidadeId), erro: null } : { termo: limpo, pessoas: null, erro: resposta.mensagem }),
      );
    }, 300);
    return () => clearTimeout(espera);
  }, [limpo, valido, euIdentidadeId]);

  const atual = resultado && resultado.termo === limpo ? resultado : null;
  const buscando = valido && !atual;

  async function continuarPeloUsuario() {
    const usuario = limpo.replace(/^@/, "").toLowerCase();
    if (usuario.length < 3) return;
    setErro(null);
    setConferindo(true);
    const resposta = await buscarIdentidadePublica(usuario);
    setConferindo(false);
    if (!resposta.ok || resposta.dados.tipo !== "pessoal") {
      setErro("Nenhuma pessoa com este @usuario. Confira ou escolha alguém da lista.");
      return;
    }
    const { identidadeId, nomeExibicao, nomeUsuario, fotoUrl } = resposta.dados;
    escolher({ identidadeId, tipo: "pessoal", nomeExibicao, nomeUsuario, fotoUrl });
  }

  function escolher(pessoa: IdentidadeVisivel) {
    const situacao = situacaoNaEquipe(vinculos, pessoa.identidadeId);
    if (situacao.tipo !== "livre") {
      aoAbrirVinculo(situacao.vinculoId);
      return;
    }
    aoEscolher(pessoa);
  }

  return (
    <div data-escolher-profissional className="flex flex-col gap-2">
      <form
        onSubmit={(evento) => {
          evento.preventDefault();
          void continuarPeloUsuario();
        }}
        className="flex flex-wrap items-end gap-2"
      >
        <div className="min-w-48 flex-1">
          <CampoTexto id="convite-busca" type="search" rotulo="Quem você quer convidar?" placeholder="Nome ou @usuario" autoComplete="off" value={termo} onChange={(evento) => setTermo(evento.target.value)} />
        </div>
        <Botao type="submit" aparencia="secundario" disabled={limpo.replace(/^@/, "").length < 3} carregando={conferindo} textoCarregando="Conferindo…" data-continuar-convite>
          Continuar
        </Botao>
      </form>
      {!valido && <p className="text-xs text-conteudo-suave">Digite ao menos {TERMO_MINIMO_CONVITE} letras do nome ou do @usuario.</p>}
      {buscando && <p data-buscando-profissional className="text-xs text-conteudo-suave">Procurando…</p>}
      {atual?.erro && <p role="alert" className="text-sm text-perigo">{atual.erro}</p>}
      {atual?.pessoas && atual.pessoas.length === 0 && <p data-sem-sugestoes className="text-sm text-conteudo-suave">Ninguém encontrado com “{limpo}”. Confira o nome ou peça o @usuario da pessoa.</p>}
      {atual?.pessoas && atual.pessoas.length > 0 && (
        <ul aria-label="Sugestões de profissionais" className="flex flex-col divide-y divide-borda overflow-hidden rounded-jaa-compacto border border-borda">
          {atual.pessoas.map((pessoa) => {
            const situacao = situacaoNaEquipe(vinculos, pessoa.identidadeId);
            return (
              <li key={pessoa.identidadeId}>
                <button type="button" data-sugestao-profissional={pessoa.nomeUsuario} onClick={() => escolher(pessoa)} className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left hover:bg-superficie-suave">
                  <AvatarIdentidade identidade={pessoa} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium text-conteudo">{pessoa.nomeExibicao}</span>
                    <span className="truncate text-xs text-conteudo-suave">@{pessoa.nomeUsuario}</span>
                  </span>
                  {situacao.tipo !== "livre" && <span className="shrink-0 rounded bg-marca-suave px-1.5 py-0.5 text-xs text-marca-suave-conteudo">{ROTULO_SITUACAO_NA_EQUIPE[situacao.tipo]} · abrir</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {erro && <p role="alert" className="text-sm text-perigo">{erro}</p>}
    </div>
  );
}
