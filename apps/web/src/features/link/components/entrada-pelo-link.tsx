"use client";

import type { CompraRapidaPublica, IdentidadePublica } from "@jaa/contratos";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Botao, Carregando } from "@/components/ui/primitivos";
import { FluxoAutenticacao } from "@/features/autenticacao/components/fluxo-autenticacao";
import { buscarAgendaPublica } from "@/features/agendar/lib/api-agendar";
import { buscarIdentidadePublica } from "@/features/perfil/lib/api-perfil";
import { AvisosDeAcao } from "@/components/ui/avisos";
import { PaginaDoVisitante } from "./pagina-do-visitante";
import { PaginaCompraRapida } from "@/features/compra-rapida/components/pagina-compra-rapida";
import { obterCompraRapidaPublica } from "@/features/compra-rapida/lib/api-compra-rapida";

/*
 * ENTRADA PELO LINK DO JAA (`/@usuario`).
 *
 * 1. Resolve o @usuario na consulta PÚBLICA (funciona sem sessão).
 * 2. Entrega ao fluxo de autenticação de sempre o DESTINO (a conversa com aquela identidade, com o
 *    cardápio se houver) e a página do visitante:
 *    - já autenticado → o app abre direto na conversa;
 *    - sem sessão → vira VISITANTE sozinho e recebe o MESMO app, já na conversa (ver FluxoAutenticacao);
 *    - se a sessão de visitante não abrir (limite por IP, servidor, rede) → aviso de falha com "Tentar
 *      novamente"; entrar com a conta continua sendo uma escolha, e ao concluir o app abre no mesmo destino.
 */
type Estado =
  | { fase: "carregando" }
  | { fase: "inexistente" }
  | { fase: "erro"; mensagem: string }
  | { fase: "pronta"; identidade: IdentidadePublica; temAgenda: boolean }
  // Empresa vendendo pela COMPRA RÁPIDA: o mesmo link abre direto a compra (QR Code do balcão ou digitado).
  | { fase: "compra-rapida"; dados: CompraRapidaPublica };

export function EntradaPeloLink({ nomeUsuario }: { nomeUsuario: string }) {
  const [estado, setEstado] = useState<Estado>({ fase: "carregando" });
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let ativo = true;
    void buscarIdentidadePublica(nomeUsuario).then(async (resposta) => {
      if (!ativo) return;
      // Pessoa com agenda pública (perfil ativo e serviço agendável): o link já abre o "Agendar".
      const temAgenda = resposta.ok && resposta.dados.tipo === "pessoal" ? await buscarAgendaPublica(resposta.dados.identidadeId).then((agenda) => agenda.ok && agenda.dados.servicos.length > 0) : false;
      // Só empresa com algo à venda pode ter Compra Rápida; fora dela (404), o link segue como sempre.
      const compraRapida = resposta.ok && resposta.dados.tipo === "empresarial" && resposta.dados.temCardapio ? await obterCompraRapidaPublica(resposta.dados.identidadeId) : null;
      if (!ativo) return;
      if (compraRapida?.ok) {
        setEstado({ fase: "compra-rapida", dados: compraRapida.dados });
        return;
      }
      if (resposta.ok) setEstado({ fase: "pronta", identidade: resposta.dados, temAgenda });
      else if (resposta.status === 404) setEstado({ fase: "inexistente" });
      else setEstado({ fase: "erro", mensagem: resposta.mensagem });
    });
    return () => {
      ativo = false;
    };
  }, [nomeUsuario, tentativa]);

  if (estado.fase === "compra-rapida") return <PaginaCompraRapida inicial={estado.dados} />;

  if (estado.fase === "pronta") {
    const { identidade, temAgenda } = estado;
    return (
      <FluxoAutenticacao
        // O destino usa o @usuario CANÔNICO devolvido pelo servidor, não o texto do endereço.
        destino={{
          nomeUsuario: identidade.nomeUsuario,
          nomeExibicao: identidade.nomeExibicao,
          abrirCardapio: identidade.temCardapio,
          ...(temAgenda ? { abrirAgenda: { identidadeId: identidade.identidadeId, nomeExibicao: identidade.nomeExibicao, nomeUsuario: identidade.nomeUsuario } } : {}),
        }}
        moldura={({ entrada, focarEntrada }) => (
          <>
            <PaginaDoVisitante identidade={identidade} entrada={entrada} aoPedirEntrada={focarEntrada} />
            {/* O visitante também precisa dos avisos: é por eles que o cardápio explica "fechada agora". */}
            <AvisosDeAcao />
          </>
        )}
      />
    );
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-fundo px-4 py-10">
      <section aria-label="Link do Jaaa" className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
        <h1 className="text-3xl font-bold text-marca">Jaaa</h1>
        {estado.fase === "carregando" && <Carregando />}
        {estado.fase === "inexistente" && (
          <>
            <p data-link-inexistente className="text-sm text-conteudo-suave">
              Não encontramos <span className="font-bold text-conteudo">@{nomeUsuario}</span> no Jaaa. Confira o endereço com quem enviou o link.
            </p>
            <Link href="/" className="text-sm font-medium text-marca underline">
              Ir para o Jaaa
            </Link>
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
