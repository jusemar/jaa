"use client";

import { TERMO_BUSCA_TAMANHO_MINIMO } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { Aviso, CampoTexto, Carregando } from "@/components/ui/primitivos";
import { listarContatos, pesquisarNoJaa } from "@/features/contatos/lib/api-contatos";
import { candidatosACliente, type ClienteDoAgendar } from "../lib/fluxo-agendar";

/**
 * O PROFISSIONAL escolhe quem vai agendar: os Contatos dele primeiro e, digitando, a busca do Jaaa (as
 * mesmas de sempre). Só pessoas com conta aparecem; o servidor confere de novo na confirmação.
 */
export function EscolherCliente({ euIdentidadeId, aoEscolher }: { euIdentidadeId: string; aoEscolher: (cliente: ClienteDoAgendar) => void }) {
  const [termo, setTermo] = useState("");
  const [lista, setLista] = useState<{ termo: string; clientes: ClienteDoAgendar[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const busca = termo.trim().length >= TERMO_BUSCA_TAMANHO_MINIMO ? termo.trim() : "";

  useEffect(() => {
    let ativo = true;
    // Uma pausa curta enquanto a pessoa digita; sem termo, os Contatos na hora.
    const temporizador = setTimeout(
      () => {
        void (async () => {
          if (!busca) {
            const resposta = await listarContatos();
            if (!ativo) return;
            if (!resposta.ok) return setErro(resposta.mensagem);
            setErro(null);
            setLista({ termo: "", clientes: candidatosACliente(resposta.dados.contatos.map((contato) => contato.identidade), euIdentidadeId) });
            return;
          }
          const resposta = await pesquisarNoJaa(busca);
          if (!ativo) return;
          if (!resposta.ok) return setErro(resposta.mensagem);
          setErro(null);
          setLista({ termo: busca, clientes: candidatosACliente([...resposta.dados.contatos, ...resposta.dados.externos].map((resultado) => resultado.identidade), euIdentidadeId) });
        })();
      },
      busca ? 300 : 0,
    );
    return () => {
      ativo = false;
      clearTimeout(temporizador);
    };
  }, [busca, euIdentidadeId]);

  return (
    <div data-escolher-cliente className="flex flex-col gap-3">
      <CampoTexto id="agendar-buscar-cliente" type="search" rotulo="Cliente" placeholder="Nome ou @usuario" autoComplete="off" value={termo} onChange={(evento) => setTermo(evento.target.value)} />
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!erro && (!lista || lista.termo !== busca) && <Carregando texto={busca ? "Procurando…" : "Carregando contatos…"} />}
      {!erro && lista && lista.termo === busca && lista.clientes.length === 0 && (
        <p className="rounded-jaa-compacto bg-superficie-suave p-3 text-sm text-conteudo">{busca ? "Ninguém encontrado. O cliente precisa ter conta no Jaaa." : "Seus contatos aparecem aqui. Procure pelo nome ou @usuario."}</p>
      )}
      {!erro && lista && lista.termo === busca && lista.clientes.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={busca ? "Resultados" : "Contatos"}>
          {lista.clientes.map((cliente) => (
            <li key={cliente.identidadeId}>
              <button
                type="button"
                data-cliente-agendar={cliente.nomeUsuario}
                onClick={() => aoEscolher(cliente)}
                className="flex w-full flex-col rounded-jaa-compacto border border-borda bg-superficie px-4 py-3 text-left hover:bg-realce"
              >
                <span className="font-bold text-conteudo">{cliente.nomeExibicao}</span>
                <span className="text-sm text-conteudo-suave">@{cliente.nomeUsuario}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
