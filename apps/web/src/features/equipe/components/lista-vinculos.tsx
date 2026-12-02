"use client";

import type { VinculoProfissional } from "@jaa/contratos";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { Cartao, EstadoVazio, Selo } from "@/components/ui/primitivos";
import { TITULO_GRUPO, grupoDoVinculo, outraParteDoVinculo, resumoDasCondicoes, situacaoDoVinculo, type GrupoVinculo } from "../lib/equipe";

/** Os vínculos em três grupos — em negociação, ativos e finalizados — com de quem é a vez em destaque. */
export function ListaVinculos({ itens, vazio, aoAbrir }: { itens: readonly VinculoProfissional[]; vazio: { titulo: string; descricao: string }; aoAbrir: (vinculoId: string) => void }) {
  if (itens.length === 0) return <EstadoVazio titulo={vazio.titulo} descricao={vazio.descricao} />;
  const grupos = (["negociacao", "ativos", "finalizados"] as GrupoVinculo[]).map((grupo) => ({ grupo, itens: itens.filter((vinculo) => grupoDoVinculo(vinculo) === grupo) })).filter((grupo) => grupo.itens.length > 0);
  return (
    <div className="flex flex-col gap-5">
      {grupos.map(({ grupo, itens: doGrupo }) => (
        <section key={grupo} aria-labelledby={`grupo-${grupo}`} className="flex flex-col gap-2">
          <h3 id={`grupo-${grupo}`} className="text-xs font-semibold uppercase tracking-wide text-conteudo-suave">
            {TITULO_GRUPO[grupo]} ({doGrupo.length})
          </h3>
          <ul className="grid gap-2 lg:grid-cols-2">
            {doGrupo.map((vinculo) => {
              const outro = outraParteDoVinculo(vinculo);
              const situacao = situacaoDoVinculo(vinculo);
              const condicoes = vinculo.pendente ?? vinculo.vigente;
              return (
                <li key={vinculo.id}>
                  <button type="button" data-vinculo={vinculo.id} onClick={() => aoAbrir(vinculo.id)} className="block w-full text-left">
                    <Cartao className="flex items-start justify-between gap-3 p-4 hover:bg-realce">
                      {/* A foto que quem vê pode ver (decidida no servidor); sem foto, as iniciais. */}
                      <AvatarIdentidade identidade={{ identidadeId: outro.identidadeId, nomeExibicao: outro.nomeExibicao, tipo: vinculo.lado === "empresa" ? "pessoal" : "empresarial" }} fotoUrl={outro.fotoUrl ?? null} />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="font-bold text-conteudo [overflow-wrap:anywhere]">{outro.nomeExibicao}</span>
                        <span className="text-sm text-conteudo-suave">@{outro.nomeUsuario}</span>
                        {condicoes && <span className="text-xs text-conteudo-suave">{resumoDasCondicoes(condicoes)}</span>}
                      </span>
                      <Selo tom={situacao.suaVez ? "atencao" : vinculo.status === "ativo" ? "marca" : "neutro"}>{situacao.texto}</Selo>
                    </Cartao>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
