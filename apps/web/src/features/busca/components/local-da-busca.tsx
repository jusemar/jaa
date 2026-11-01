"use client";

import { TERMO_BUSCA_TAMANHO_MINIMO, type LocalBusca } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { useCapacidadesSessao } from "@/components/navegacao/capacidades-sessao";
import { Folha } from "@/components/ui/folha";
import { Aviso, Botao } from "@/components/ui/primitivos";
import { carregarLocaisDaPesquisa } from "@/features/busca-profissionais/lib/locais-da-pesquisa";
import { listarEnderecos } from "@/features/enderecos/lib/api-enderecos";
import { obterBase } from "@/features/entregas/lib/api-entregas";
import { verificarIdentidadeOperavel } from "@/features/identidades/lib/api-identidades";
import { buscarPerfilProfissional } from "@/features/profissional/lib/api-perfil-profissional";
import { obterIdentidadeAtuante } from "@/lib/identidade-atuante";
import { buscarLocais, buscarRegiaoDoPonto } from "../lib/api-busca";

/*
 * "BUSCANDO EM": onde a busca acontece, em uma linha, trocável a qualquer hora. Três caminhos sem exigir
 * mapa nem GPS: lugares já cadastrados (só com conta), cidade pelo nome (malha oficial local) e, se a pessoa
 * pedir, a localização do aparelho. O ponto é só parâmetro da consulta.
 */
export function useLocaisCadastrados(): { locais: LocalBusca[] | null } {
  const { visitante } = useCapacidadesSessao();
  const atuante = obterIdentidadeAtuante();
  const [locais, setLocais] = useState<LocalBusca[] | null>(null);
  useEffect(() => {
    // Visitante não tem lugares cadastrados: nem pergunta (o servidor pediria conta).
    if (visitante) return;
    let ativo = true;
    void carregarLocaisDaPesquisa(atuante, { listarEnderecos, buscarPerfilProfissional, verificarIdentidadeOperavel, obterBaseEmpresa: obterBase }).then((encontrados) => {
      if (ativo) setLocais(encontrados.map((local) => ({ descricao: local.descricao, latitude: local.coordenadas.latitude, longitude: local.coordenadas.longitude })));
    });
    return () => {
      ativo = false;
    };
  }, [atuante, visitante]);
  return { locais: visitante ? [] : locais };
}

export function EscolherLocal({ cadastrados, aoEscolher, aoFechar }: { cadastrados: LocalBusca[]; aoEscolher: (local: LocalBusca | null) => void; aoFechar: () => void }) {
  const [termo, setTermo] = useState("");
  const [cidades, setCidades] = useState<LocalBusca[] | null>(null);
  const [gps, setGps] = useState<"ocioso" | "obtendo" | "erro">("ocioso");

  useEffect(() => {
    const limpo = termo.trim();
    if (limpo.length < TERMO_BUSCA_TAMANHO_MINIMO) return undefined;
    let ativo = true;
    const espera = setTimeout(() => {
      void buscarLocais(limpo).then((resposta) => {
        if (ativo) setCidades(resposta.ok ? resposta.dados.locais : []);
      });
    }, 300);
    return () => {
      ativo = false;
      clearTimeout(espera);
    };
  }, [termo]);

  function usarLocalizacao() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGps("erro");
      return;
    }
    setGps("obtendo");
    navigator.geolocation.getCurrentPosition(
      (posicao) => {
        const { latitude, longitude } = posicao.coords;
        void buscarRegiaoDoPonto(latitude, longitude).then((regiao) => {
          setGps("ocioso");
          aoEscolher({ descricao: (regiao.ok ? regiao.dados.descricao : null) ?? "Minha localização", latitude, longitude });
        });
      },
      () => setGps("erro"),
      { timeout: 15_000, maximumAge: 60_000 },
    );
  }

  const opcao = (local: LocalBusca) => (
    <li key={`${local.latitude},${local.longitude}`}>
      <button type="button" data-opcao-local onClick={() => aoEscolher(local)} className="flex min-h-11 w-full items-center px-3 text-left text-sm text-conteudo hover:bg-superficie-suave focus-visible:bg-superficie-suave focus-visible:outline-2">
        {local.descricao}
      </button>
    </li>
  );

  return (
    <Folha rotulo="Onde buscar" titulo="Onde buscar" aoFechar={aoFechar}>
      <div className="flex flex-col gap-4 p-4">
        <label className="flex flex-col gap-1 text-sm font-medium text-conteudo">
          Cidade
          <input
            type="search"
            value={termo}
            onChange={(evento) => setTermo(evento.target.value)}
            placeholder="Digite o nome da cidade"
            autoComplete="off"
            className="min-h-11 rounded-jaa-compacto border border-borda bg-superficie px-3 text-sm font-normal text-conteudo"
          />
        </label>
        {cidades && termo.trim().length >= TERMO_BUSCA_TAMANHO_MINIMO && (
          cidades.length > 0 ? <ul className="divide-y divide-borda overflow-hidden rounded-jaa-compacto border border-borda">{cidades.map(opcao)}</ul> : <p className="text-sm text-conteudo-suave">Nenhuma cidade encontrada. Tente usar sua localização.</p>
        )}
        {cadastrados.length > 0 && (
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium text-conteudo">Seus locais</p>
            <ul className="divide-y divide-borda overflow-hidden rounded-jaa-compacto border border-borda">{cadastrados.map(opcao)}</ul>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Botao aparencia="secundario" carregando={gps === "obtendo"} textoCarregando="Localizando…" onClick={usarLocalizacao}>
            Usar minha localização
          </Botao>
          <Botao aparencia="discreto" onClick={() => aoEscolher(null)}>
            Buscar sem local
          </Botao>
        </div>
        {gps === "erro" && <Aviso tom="atencao">Não conseguimos sua localização. Escolha uma cidade.</Aviso>}
      </div>
    </Folha>
  );
}
