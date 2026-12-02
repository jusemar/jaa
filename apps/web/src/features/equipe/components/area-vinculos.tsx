"use client";

import type { VinculoProfissional } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { Aviso, Carregando, Secao } from "@/components/ui/primitivos";
import { AreaFinanceiro } from "@/features/financeiro/components/area-financeiro";
import { listarVinculos } from "../lib/api-equipe";
import { DetalheVinculoTela } from "./detalhe-vinculo";
import { ListaVinculos } from "./lista-vinculos";
import { useAvisosDaEquipe } from "../hooks/use-avisos-da-equipe";

const LADO_PROFISSIONAL = { lado: "profissional" } as const;

/**
 * EMPRESAS em que a PESSOA atende (lado do profissional): convites, propostas, contrapropostas, vínculos
 * ativos com as condições em vigor e os finalizados. Os atendimentos marcados pelas empresas ficam na Agenda
 * dela, junto com os próprios — é uma agenda física só.
 */
export function AreaVinculos() {
  const [vinculos, setVinculos] = useState<VinculoProfissional[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [aba, setAba] = useState<"empresas" | "financeiro">("empresas");
  const [alvoDoPeriodo, setAlvoDoPeriodo] = useState<HTMLDivElement | null>(null);

  const buscar = useCallback(() => listarVinculos({ lado: "profissional" }), []);
  const adotar = useCallback(
    (resposta: Awaited<ReturnType<typeof buscar>>) => {
      if (resposta.ok) {
        setVinculos(resposta.dados.itens);
        setErro(null);
      } else setErro(resposta.mensagem);
    },
    [],
  );
  const carregar = useCallback(async () => adotar(await buscar()), [buscar, adotar]);
  // A empresa propôs, aceitou ou encerrou: a lista acompanha sem F5.
  useAvisosDaEquipe(() => void carregar());

  useEffect(() => {
    let ativo = true;
    void buscar().then((resposta) => {
      if (ativo) adotar(resposta);
    });
    return () => {
      ativo = false;
    };
  }, [buscar, adotar]);

  return (
    <Secao titulo="Empresas" descricao="Empresas em que você atende: convites, propostas e condições. Os atendimentos de todas ficam na sua Agenda.">
      {/* As abas e, no Financeiro, o período na mesma linha (no celular, logo abaixo). */}
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 sm:border-b sm:border-borda">
      <div role="tablist" aria-label="Empresas" className="flex w-full gap-1 border-b border-borda sm:w-auto sm:border-b-0">
        {(
          [
            ["empresas", "Empresas"],
            ["financeiro", "Financeiro"],
          ] as const
        ).map(([id, rotulo]) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={aba === id}
            data-aba-vinculos={id}
            onClick={() => {
              setAba(id);
              setAberto(null);
            }}
            className={`min-h-11 border-b-2 px-3 text-sm font-medium ${aba === id ? "border-marca text-conteudo" : "border-transparent text-conteudo-suave hover:text-conteudo"}`}
          >
            {rotulo}
          </button>
        ))}
      </div>
        {aba === "financeiro" && <div ref={setAlvoDoPeriodo} data-lugar-periodo className="w-full pb-1 sm:ml-auto sm:w-auto" />}
      </div>
      {aba === "financeiro" ? (
        <AreaFinanceiro lado={LADO_PROFISSIONAL} alvoDoPeriodo={alvoDoPeriodo} />
      ) : aberto ? (
        <DetalheVinculoTela lado={LADO_PROFISSIONAL} vinculoId={aberto} aoVoltar={() => setAberto(null)} aoMudar={() => void carregar()} />
      ) : (
        <>
          {erro && <Aviso tom="erro">{erro}</Aviso>}
          {!vinculos && !erro && <Carregando texto="Carregando empresas…" />}
          {vinculos && <ListaVinculos itens={vinculos} vazio={{ titulo: "Nenhuma empresa ainda", descricao: "Quando uma empresa convidar você para atender por ela, o convite aparece aqui." }} aoAbrir={setAberto} />}
        </>
      )}
    </Secao>
  );
}
