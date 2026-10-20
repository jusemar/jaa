"use client";

import type { PerfilProfissionalDoDono } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { useCapacidadesSessao } from "@/components/navegacao/capacidades-sessao";
import { Botao, Cartao, Secao, Selo } from "@/components/ui/primitivos";
import { buscarPerfilProfissional } from "../lib/api-perfil-profissional";
import { ROTULO_SITUACAO, textoPendencias } from "../lib/apresentacao-perfil-profissional";

/**
 * A CAPACIDADE Perfil Profissional dentro do Perfil pessoal: só descoberta e acesso. A gestão completa
 * (atividades, onde atende, como encontram) é a área Profissional — aqui nunca se repete.
 *
 * - sem perfil: o que é e "Ativar perfil profissional" (o fluxo real de criação, na área Profissional);
 * - incompleto: o que falta, dito pelo servidor, e "Continuar configuração";
 * - ativo ou pausado: um resumo e "Abrir Perfil Profissional".
 * Visitante vê a mesma entrada (para conhecer o recurso); ativar pede "Criar conta / Entrar".
 */
export function EntradaPerfilProfissional({ aoAbrir }: { aoAbrir: () => void }) {
  const { visitante, exigirConta } = useCapacidadesSessao();
  // undefined = carregando (ou falhou: a entrada continua útil para abrir e tentar de novo lá dentro).
  const [perfil, setPerfil] = useState<PerfilProfissionalDoDono | null | undefined>(undefined);

  useEffect(() => {
    if (visitante) return;
    let ativo = true;
    void buscarPerfilProfissional().then((resposta) => ativo && resposta.ok && setPerfil(resposta.dados.perfil));
    return () => {
      ativo = false;
    };
  }, [visitante]);

  const abrir = visitante ? () => exigirConta("Para oferecer seus serviços, você precisa de uma conta no Jaaa.") : aoAbrir;
  const pendencias = perfil ? textoPendencias(perfil.pendencias) : null;

  return (
    <Secao titulo="Perfil Profissional">
      <Cartao data-entrada-perfil-profissional={perfil ? perfil.situacao : "sem-perfil"} className="flex flex-col gap-3 p-4">
        {perfil ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-conteudo">{perfil.atividades.map((atividade) => atividade.nome).join(", ") || "Sem atividades"}</span>
              <Selo tom={perfil.situacao === "ativo" ? "marca" : perfil.situacao === "incompleto" ? "atencao" : "neutro"}>{ROTULO_SITUACAO[perfil.situacao]}</Selo>
            </div>
            {perfil.situacao === "incompleto" ? (
              <p className="text-sm text-conteudo-suave">
                A configuração ainda não está completa. {pendencias && <span className="text-aviso">{pendencias}</span>}
              </p>
            ) : (
              <p className="text-sm text-conteudo-suave">
                {perfil.situacao === "ativo" ? "Clientes já podem encontrar você no Jaaa." : "Seu perfil está pausado: ninguém encontra você até reativar."}
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-conteudo-suave">Ofereça seus serviços e permita que outras pessoas encontrem você no Jaaa.</p>
        )}
        <div>
          {perfil === undefined && !visitante ? (
            <Botao aparencia="secundario" onClick={abrir}>
              Abrir Perfil Profissional
            </Botao>
          ) : perfil ? (
            <Botao aparencia={perfil.situacao === "incompleto" ? "principal" : "secundario"} onClick={abrir}>
              {perfil.situacao === "incompleto" ? "Continuar configuração" : "Abrir Perfil Profissional"}
            </Botao>
          ) : (
            <Botao data-ativar-perfil-profissional onClick={abrir}>
              Ativar perfil profissional
            </Botao>
          )}
        </div>
      </Cartao>
    </Secao>
  );
}
