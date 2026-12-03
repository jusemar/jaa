"use client";

import type { CompraRapidaPublica } from "@jaa/contratos";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Botao, Carregando } from "@/components/ui/primitivos";
import { caminhoDoLink } from "@/features/link/lib/link-do-jaa";
import { buscarIdentidadePublica } from "@/features/perfil/lib/api-perfil";
import { obterCompraRapidaPublica } from "../lib/api-compra-rapida";
import { PaginaCompraRapida } from "./pagina-compra-rapida";

/*
 * ENTRADA DO BALCÃO (`/@usuario/balcao`): o endereço PRÓPRIO da Compra Rápida. Resolve o @usuario na
 * consulta pública e pede a oferta da compra rápida; sem ela (recurso desligado, sem chave Pix, sem
 * produto) a página diz que a compra rápida não está disponível e aponta para o link de sempre —
 * que nunca muda por causa da compra rápida.
 */
type Estado =
  | { fase: "carregando" }
  | { fase: "inexistente" }
  | { fase: "indisponivel"; nome: string }
  | { fase: "erro"; mensagem: string }
  | { fase: "pronta"; dados: CompraRapidaPublica };

export function EntradaDoBalcao({ nomeUsuario, autoatendimento }: { nomeUsuario: string; autoatendimento: boolean }) {
  const [estado, setEstado] = useState<Estado>({ fase: "carregando" });
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let ativo = true;
    void (async () => {
      const identidade = await buscarIdentidadePublica(nomeUsuario);
      if (!ativo) return;
      if (!identidade.ok) {
        setEstado(identidade.status === 404 ? { fase: "inexistente" } : { fase: "erro", mensagem: identidade.mensagem });
        return;
      }
      if (identidade.dados.tipo !== "empresarial") {
        setEstado({ fase: "indisponivel", nome: identidade.dados.nomeExibicao });
        return;
      }
      const oferta = await obterCompraRapidaPublica(identidade.dados.identidadeId);
      if (!ativo) return;
      if (oferta.ok) setEstado({ fase: "pronta", dados: oferta.dados });
      else if (oferta.status === 404) setEstado({ fase: "indisponivel", nome: identidade.dados.nomeExibicao });
      else setEstado({ fase: "erro", mensagem: oferta.mensagem });
    })();
    return () => {
      ativo = false;
    };
  }, [nomeUsuario, tentativa]);

  if (estado.fase === "pronta") return <PaginaCompraRapida inicial={estado.dados} autoatendimento={autoatendimento} />;

  return (
    <main className="tema-balcao flex min-h-dvh items-center justify-center px-4 py-10">
      <section aria-label="Compra rápida" className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
        <p className="text-3xl font-bold text-marca">Jaaa</p>
        {estado.fase === "carregando" && <Carregando />}
        {estado.fase === "inexistente" && (
          <p data-balcao-inexistente className="text-sm text-conteudo-suave">
            Não encontramos <span className="font-bold text-conteudo">@{nomeUsuario}</span> no Jaaa. Confira o endereço.
          </p>
        )}
        {estado.fase === "indisponivel" && (
          <>
            <p data-balcao-indisponivel className="text-sm text-conteudo-suave">
              A compra rápida de <span className="font-bold text-conteudo">{estado.nome}</span> não está disponível agora.
            </p>
            {!autoatendimento && (
              <Link href={caminhoDoLink(nomeUsuario)} className="text-sm font-medium text-marca underline">
                Ver a página de {estado.nome}
              </Link>
            )}
          </>
        )}
        {estado.fase === "erro" && (
          <>
            <p role="alert" className="text-sm text-perigo">
              {estado.mensagem}
            </p>
            <Botao
              onClick={() => {
                setEstado({ fase: "carregando" });
                setTentativa((atual) => atual + 1);
              }}
            >
              Tentar novamente
            </Botao>
          </>
        )}
      </section>
    </main>
  );
}
