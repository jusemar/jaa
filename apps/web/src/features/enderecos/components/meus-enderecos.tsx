"use client";

import { formatarCep, formatarEnderecoResumido, rotuloEndereco, type Coordenadas, type EnderecoCliente } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { Aviso, Botao, Cartao, Carregando, EstadoVazio, Secao, Selo } from "@/components/ui/primitivos";
import {
  arquivarEndereco,
  atualizarEndereco,
  confirmarLocalizacao,
  criarEndereco,
  definirEnderecoPrincipal,
  listarEnderecos,
  obterSugestaoLocalizacao,
} from "../lib/api-enderecos";
import { TEXTO_EXCLUIR_ENDERECO, TEXTO_SITUACAO_PONTO, ordenarParaExibir, precisaConfirmarNoMapa, situacaoDoPonto } from "../lib/meus-enderecos";
import { ConfirmarPontoEntrega } from "./confirmar-ponto-entrega";
import { FormularioEndereco, type DadosFormularioEndereco } from "./formulario-endereco";

/*
 * PERFIL PESSOAL → MEUS ENDEREÇOS: a mesma agenda de endereços do carrinho e da busca (`/enderecos`),
 * agora gerenciada fora do pedido. Sem empresa, o mapa não valida cobertura — isso continua obrigatório
 * no checkout. O ponto só muda por confirmação explícita no mapa; o texto nunca é corrigido pelo mapa.
 * Só existe para a identidade PESSOAL (bases de empresa e de profissional têm telas próprias).
 */

type Etapa =
  | { modo: "lista" }
  | { modo: "novo" }
  | { modo: "editar"; endereco: EnderecoCliente }
  | { modo: "mapa"; endereco: EnderecoCliente; sugestao: Coordenadas | null; pontoSalvo?: boolean };

export function MeusEnderecos() {
  const [enderecos, setEnderecos] = useState<EnderecoCliente[] | null>(null);
  const [etapa, setEtapa] = useState<Etapa>({ modo: "lista" });
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [tornandoPrincipal, setTornandoPrincipal] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState<{ endereco: EnderecoCliente; ocupado: boolean; erro: string | null } | null>(null);

  const recarregar = useCallback(async () => {
    const resultado = await listarEnderecos();
    if (resultado.ok) {
      setEnderecos(resultado.dados.enderecos);
      setErro(null);
    } else {
      setErro(resultado.mensagem);
      setEnderecos((atuais) => atuais ?? []);
    }
  }, []);

  useEffect(() => {
    let ativo = true;
    void listarEnderecos().then((resultado) => {
      if (!ativo) return;
      if (resultado.ok) setEnderecos(resultado.dados.enderecos);
      else {
        setErro(resultado.mensagem);
        setEnderecos([]);
      }
    });
    return () => {
      ativo = false;
    };
  }, []);

  // Abre o mapa no ponto já confirmado ou, sem ele, no palpite da geocodificação (que não confirma nada).
  async function abrirMapa(endereco: EnderecoCliente) {
    setErro(null);
    if (endereco.latitude !== null && endereco.longitude !== null) {
      setEtapa({ modo: "mapa", endereco, sugestao: { latitude: endereco.latitude, longitude: endereco.longitude }, pontoSalvo: true });
      return;
    }
    const palpite = await obterSugestaoLocalizacao(endereco.id);
    setEtapa({ modo: "mapa", endereco, sugestao: palpite.ok ? palpite.dados.coordenadas : null });
  }

  async function salvarTexto(dados: DadosFormularioEndereco) {
    setErro(null);
    setEnviando(true);
    try {
      const resultado = etapa.modo === "editar" ? await atualizarEndereco(etapa.endereco.id, dados) : await criarEndereco(dados);
      if (!resultado.ok) {
        setErro(resultado.mensagem);
        return;
      }
      await recarregar();
      if (precisaConfirmarNoMapa(resultado.dados)) await abrirMapa(resultado.dados);
      else setEtapa({ modo: "lista" });
    } finally {
      setEnviando(false);
    }
  }

  async function confirmarPonto(coordenadas: Coordenadas) {
    if (etapa.modo !== "mapa") return;
    setErro(null);
    setEnviando(true);
    try {
      const resultado = await confirmarLocalizacao(etapa.endereco.id, coordenadas);
      if (!resultado.ok) {
        setErro(resultado.mensagem);
        return;
      }
      await recarregar();
      setEtapa({ modo: "lista" });
    } finally {
      setEnviando(false);
    }
  }

  async function tornarPrincipal(endereco: EnderecoCliente) {
    setErro(null);
    setTornandoPrincipal(endereco.id);
    const resultado = await definirEnderecoPrincipal(endereco.id);
    setTornandoPrincipal(null);
    if (!resultado.ok) {
      setErro(resultado.mensagem);
      return;
    }
    await recarregar();
  }

  async function confirmarExclusao() {
    if (!excluindo) return;
    setExcluindo({ ...excluindo, ocupado: true, erro: null });
    const resultado = await arquivarEndereco(excluindo.endereco.id);
    if (!resultado.ok) {
      setExcluindo({ ...excluindo, ocupado: false, erro: resultado.status === 0 ? "Sem conexão. Tente de novo." : resultado.mensagem });
      return;
    }
    setExcluindo(null);
    await recarregar();
  }

  if (etapa.modo === "mapa") {
    return (
      <Secao titulo="Meus endereços" descricao="Leve o marcador até a porta. O endereço digitado não muda.">
        <ConfirmarPontoEntrega
          empresaIdentidadeId={null}
          endereco={etapa.endereco}
          chaveMapa={etapa.endereco.id}
          sugestao={etapa.sugestao}
          conferirAoAbrir={etapa.pontoSalvo === true}
          enviando={enviando}
          erro={erro}
          aoConfirmar={(coordenadas) => void confirmarPonto(coordenadas)}
          aoCancelar={() => {
            setErro(null);
            setEtapa({ modo: "lista" });
          }}
        />
      </Secao>
    );
  }

  if (etapa.modo === "novo" || etapa.modo === "editar") {
    return (
      <Secao titulo={etapa.modo === "novo" ? "Novo endereço" : "Editar endereço"} descricao="Mudar rua, número, bairro, CEP ou complemento pede para confirmar o ponto no mapa de novo.">
        <Cartao className="p-4">
          <FormularioEndereco
            {...(etapa.modo === "editar" ? { endereco: etapa.endereco } : {})}
            enviando={enviando}
            aoSalvar={(dados) => void salvarTexto(dados)}
            aoCancelar={() => {
              setErro(null);
              setEtapa({ modo: "lista" });
            }}
          />
          {erro && (
            <p role="alert" className="mt-3 text-sm text-perigo">
              {erro}
            </p>
          )}
        </Cartao>
      </Secao>
    );
  }

  return (
    <Secao
      titulo="Meus endereços"
      descricao="Casa, trabalho e outros lugares onde você recebe pedidos. O principal é sugerido primeiro no carrinho e na busca."
      acoes={
        <Botao data-novo-endereco-perfil onClick={() => setEtapa({ modo: "novo" })}>
          Adicionar endereço
        </Botao>
      }
    >
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {enderecos === null ? (
        <Carregando texto="Carregando seus endereços…" />
      ) : enderecos.length === 0 ? (
        <EstadoVazio
          titulo="Nenhum endereço salvo"
          descricao="Cadastre um endereço para pedir sem preencher tudo de novo e para buscar perto dele."
          acao={<Botao onClick={() => setEtapa({ modo: "novo" })}>Adicionar endereço</Botao>}
        />
      ) : (
        <ul aria-label="Meus endereços" className="flex flex-col gap-3">
          {ordenarParaExibir(enderecos).map((endereco) => {
            const situacao = situacaoDoPonto(endereco);
            return (
              <li key={endereco.id} data-meu-endereco={endereco.id} data-principal={endereco.principal}>
                <Cartao className="flex flex-col gap-3 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{endereco.apelido ?? rotuloEndereco(endereco)}</p>
                    {endereco.principal && <Selo tom="marca">Principal</Selo>}
                    <Selo tom={situacao === "confirmado" ? "neutro" : "atencao"}>{TEXTO_SITUACAO_PONTO[situacao]}</Selo>
                  </div>
                  <div className="flex flex-col text-sm text-conteudo-suave [overflow-wrap:anywhere]">
                    <span>{formatarEnderecoResumido(endereco)}</span>
                    <span>
                      {endereco.bairro}, {endereco.cidade}/{endereco.uf} · CEP {formatarCep(endereco.cep)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Botao aparencia={situacao === "pendente" ? "principal" : "secundario"} onClick={() => void abrirMapa(endereco)}>
                      {situacao === "pendente" ? "Confirmar no mapa" : "Ajustar no mapa"}
                    </Botao>
                    <Botao aparencia="secundario" onClick={() => setEtapa({ modo: "editar", endereco })}>
                      Editar
                    </Botao>
                    {!endereco.principal && (
                      <Botao aparencia="secundario" data-tornar-principal={endereco.id} carregando={tornandoPrincipal === endereco.id} textoCarregando="Salvando…" onClick={() => void tornarPrincipal(endereco)}>
                        Tornar principal
                      </Botao>
                    )}
                    <Botao aparencia="discreto" data-excluir-endereco={endereco.id} onClick={() => setExcluindo({ endereco, ocupado: false, erro: null })}>
                      Excluir
                    </Botao>
                  </div>
                </Cartao>
              </li>
            );
          })}
        </ul>
      )}
      {excluindo && (
        <DialogoConfirmacao
          titulo={`Excluir "${rotuloEndereco(excluindo.endereco)}"?`}
          texto={TEXTO_EXCLUIR_ENDERECO}
          rotuloConfirmar="Excluir"
          perigosa
          ocupado={excluindo.ocupado}
          erro={excluindo.erro}
          aoConfirmar={() => void confirmarExclusao()}
          aoCancelar={() => setExcluindo(null)}
          dados={{ "data-confirmar-excluir-endereco": true }}
        />
      )}
    </Secao>
  );
}
