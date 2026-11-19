"use client";

import { TERMO_BUSCA_TAMANHO_MINIMO, type LocalBusca } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { useCapacidadesSessao } from "@/components/navegacao/capacidades-sessao";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { Folha } from "@/components/ui/folha";
import { IconeFechar } from "@/components/ui/icones";
import { Aviso, Botao } from "@/components/ui/primitivos";
import { carregarLocaisDaPesquisa } from "@/features/busca-profissionais/lib/locais-da-pesquisa";
import { arquivarEndereco, listarEnderecos } from "@/features/enderecos/lib/api-enderecos";
import { obterBase } from "@/features/entregas/lib/api-entregas";
import { verificarIdentidadeOperavel } from "@/features/identidades/lib/api-identidades";
import { buscarPerfilProfissional } from "@/features/profissional/lib/api-perfil-profissional";
import { obterIdentidadeAtuante } from "@/lib/identidade-atuante";
import { buscarLocais, buscarRegiaoDoPonto } from "../lib/api-busca";
import { paraLocalCadastrado, semOEndereco, type LocalCadastrado } from "../lib/locais-cadastrados";

/*
 * "BUSCANDO EM": onde a busca acontece, em uma linha, trocável a qualquer hora. Três caminhos sem exigir
 * mapa nem GPS: lugares já cadastrados (só com conta), cidade pelo nome (malha oficial local) e, se a pessoa
 * pedir, a localização do aparelho. O ponto é só parâmetro da consulta.
 */
export function useLocaisCadastrados(): { locais: LocalCadastrado[] | null; removerEndereco: (enderecoId: string) => Promise<string | null> } {
  const { visitante } = useCapacidadesSessao();
  const atuante = obterIdentidadeAtuante();
  const [locais, setLocais] = useState<LocalCadastrado[] | null>(null);
  useEffect(() => {
    // Visitante não tem lugares cadastrados: nem pergunta (o servidor pediria conta).
    if (visitante) return;
    let ativo = true;
    void carregarLocaisDaPesquisa(atuante, { listarEnderecos, buscarPerfilProfissional, verificarIdentidadeOperavel, obterBaseEmpresa: obterBase }).then((encontrados) => {
      if (ativo) setLocais(encontrados.map(paraLocalCadastrado));
    });
    return () => {
      ativo = false;
    };
  }, [atuante, visitante]);

  // Exclui (arquiva) um endereço da agenda pessoal. A lista só muda DEPOIS do 204 do servidor, que confere
  // que o endereço é da identidade da sessão; devolve a mensagem de erro, ou null quando deu certo.
  const removerEndereco = useCallback(async (enderecoId: string) => {
    const resposta = await arquivarEndereco(enderecoId);
    if (!resposta.ok) return resposta.status === 0 ? "Sem conexão. Tente de novo." : resposta.mensagem;
    setLocais((atuais) => (atuais ? semOEndereco(atuais, enderecoId) : atuais));
    return null;
  }, []);

  return { locais: visitante ? [] : locais, removerEndereco };
}

export function EscolherLocal({
  cadastrados,
  aoEscolher,
  aoFechar,
  aoRemoverEndereco,
}: {
  cadastrados: LocalCadastrado[];
  aoEscolher: (local: LocalBusca | null) => void;
  aoFechar: () => void;
  aoRemoverEndereco: (enderecoId: string) => Promise<string | null>;
}) {
  const [termo, setTermo] = useState("");
  const [removendo, setRemovendo] = useState<{ local: LocalCadastrado; ocupado: boolean; erro: string | null } | null>(null);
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

  async function confirmarRemocao() {
    if (!removendo?.local.enderecoId) return;
    setRemovendo({ ...removendo, ocupado: true, erro: null });
    const erro = await aoRemoverEndereco(removendo.local.enderecoId);
    setRemovendo(erro ? { ...removendo, ocupado: false, erro } : null);
  }

  const opcaoCadastrada = (local: LocalCadastrado) => (
    <li key={local.enderecoId ?? `${local.latitude},${local.longitude}`} className="flex items-center">
      <button type="button" data-opcao-local onClick={() => aoEscolher(local)} className="flex min-h-11 min-w-0 flex-1 items-center px-3 text-left text-sm text-conteudo hover:bg-superficie-suave focus-visible:bg-superficie-suave focus-visible:outline-2">
        {local.descricao}
      </button>
      {local.enderecoId && (
        <button
          type="button"
          data-remover-local={local.enderecoId}
          aria-label={`Excluir ${local.descricao}`}
          title="Excluir local"
          onClick={() => setRemovendo({ local, ocupado: false, erro: null })}
          className="grid h-11 w-11 shrink-0 place-items-center text-conteudo-suave hover:bg-superficie-suave hover:text-conteudo focus-visible:outline-2"
        >
          <IconeFechar className="h-4 w-4" />
        </button>
      )}
    </li>
  );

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
            <ul className="divide-y divide-borda overflow-hidden rounded-jaa-compacto border border-borda">{cadastrados.map(opcaoCadastrada)}</ul>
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
      {removendo && (
        <DialogoConfirmacao
          titulo="Excluir este local?"
          texto={`${removendo.local.descricao} sai dos seus endereços. Pedidos já feitos continuam com o endereço que foi usado neles.`}
          rotuloConfirmar="Excluir"
          perigosa
          ocupado={removendo.ocupado}
          erro={removendo.erro}
          aoConfirmar={() => void confirmarRemocao()}
          aoCancelar={() => setRemovendo(null)}
          dados={{ "data-confirmar-remover-local": true }}
        />
      )}
    </Folha>
  );
}
