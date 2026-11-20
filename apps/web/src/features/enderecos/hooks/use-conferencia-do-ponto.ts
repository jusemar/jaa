"use client";

import { avisoDoPonto, mesmoPonto, passoAoConfirmar, type AvisoLocalizacao, type ConferenciaFeita, type Coordenadas, type EnderecoCliente } from "@jaa/contratos";
import { useEffect, useRef, useState } from "react";
import { conferirPontoDoEndereco } from "../lib/api-enderecos";

/*
 * CONFERÊNCIA DO PONTO no mapa (Web e app, a mesma regra de `@jaa/contratos`): ao tocar em confirmar, pergunta
 * ao servidor se o marcador está onde o endereço digitado diz. Com aviso, ele aparece e o PRÓXIMO toque salva
 * assim mesmo (ou a pessoa arrasta o marcador, e o ponto novo é conferido de novo). Sem aviso, ou se a consulta
 * falhar, salva direto: a conferência nunca impede salvar, nunca move o ponto e nunca corrige o texto.
 * `conferirAoAbrir`: o mapa abriu sobre um ponto JÁ salvo — confere logo, para o aviso aparecer antes de mexer.
 */
type EnderecoConferido = Pick<EnderecoCliente, "cep" | "logradouro" | "numero" | "bairro" | "cidade" | "uf">;

export function useConferenciaDoPonto({ endereco, ponto, conferirAoAbrir = false }: { endereco: EnderecoConferido; ponto: Coordenadas | null; conferirAoAbrir?: boolean }) {
  const [conferencia, setConferencia] = useState<ConferenciaFeita | null>(null);
  const [conferindo, setConferindo] = useState(false);
  const campos = { cep: endereco.cep, logradouro: endereco.logradouro, numero: endereco.numero, bairro: endereco.bairro, cidade: endereco.cidade, uf: endereco.uf };
  // O ponto ATUAL, para não salvar um ponto que a pessoa já mudou enquanto a conferência respondia.
  const pontoAtual = useRef(ponto);
  useEffect(() => {
    pontoAtual.current = ponto;
  }, [ponto]);

  const inicial = useRef(conferirAoAbrir ? ponto : null);
  useEffect(() => {
    const alvo = inicial.current;
    if (!alvo) return undefined;
    let ativo = true;
    void conferirPontoDoEndereco({ endereco: campos, coordenadas: alvo }).then((resposta) => {
      // A referência só se esvazia quando a resposta vale: montar → desmontar → montar (modo estrito) refaz.
      if (!ativo) return;
      inicial.current = null;
      if (resposta.ok) setConferencia({ ponto: alvo, aviso: resposta.dados.aviso });
    });
    return () => {
      ativo = false;
    };
    // Só ao abrir: o ponto salvo é o da abertura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function confirmar(alvo: Coordenadas, aoConfirmar: (coordenadas: Coordenadas) => void) {
    if (passoAoConfirmar(conferencia, alvo) === "confirmar") {
      aoConfirmar(alvo);
      return;
    }
    setConferindo(true);
    const resposta = await conferirPontoDoEndereco({ endereco: campos, coordenadas: alvo });
    setConferindo(false);
    const aviso: AvisoLocalizacao | null = resposta.ok ? resposta.dados.aviso : null;
    setConferencia({ ponto: alvo, aviso });
    const mudou = !pontoAtual.current || !mesmoPonto(pontoAtual.current, alvo);
    if (!aviso && !mudou) aoConfirmar(alvo);
  }

  return { aviso: avisoDoPonto(conferencia, ponto), conferindo, confirmar };
}
