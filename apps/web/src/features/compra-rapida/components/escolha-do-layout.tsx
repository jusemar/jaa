"use client";

import { LAYOUTS_COMPRA_RAPIDA, type LayoutCompraRapida } from "@jaa/contratos";
import { useEffect, useId, useState } from "react";
import { avisar } from "@/components/ui/avisos";
import { Aviso, Carregando } from "@/components/ui/primitivos";
import { definirLayoutCompraRapida, obterAparenciaCompraRapida } from "../lib/api-aparencia-compra-rapida";

/*
 * LAYOUT DOS PRODUTOS na Compra Rápida e no Autoatendimento (Configurações → Aparência). Duas opções com um
 * desenho do resultado; tocar já grava (sem "Salvar"), e o cliente vê na próxima vez que abrir a página.
 * Radios nativos por baixo: setas do teclado e leitor de tela funcionam sem nada a mais.
 */
const OPCOES: Record<LayoutCompraRapida, { nome: string; detalhe: string }> = {
  lista: { nome: "Lista", detalhe: "Cartões largos, foto ao lado" },
  grade: { nome: "Grade", detalhe: "Duas colunas, foto em cima" },
};

export function EscolhaDoLayout({ empresaId, nomeUsuario }: { empresaId: string; nomeUsuario: string }) {
  const [layout, setLayout] = useState<LayoutCompraRapida | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const nomeDoGrupo = useId();

  useEffect(() => {
    let ativo = true;
    void obterAparenciaCompraRapida(empresaId).then((resultado) => {
      if (!ativo) return;
      if (resultado.ok) setLayout(resultado.dados.layout);
      else setErro(resultado.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [empresaId]);

  async function escolher(novo: LayoutCompraRapida) {
    if (novo === layout || salvando) return;
    const anterior = layout;
    setLayout(novo);
    setSalvando(true);
    const resultado = await definirLayoutCompraRapida(empresaId, novo);
    setSalvando(false);
    if (!resultado.ok) {
      setLayout(anterior);
      return avisar.erro(resultado.status === 0 ? "Sem conexão. Tente de novo." : resultado.mensagem);
    }
    setLayout(resultado.dados.layout);
    avisar.sucesso(`Layout: ${OPCOES[resultado.dados.layout].nome.toLowerCase()}`);
  }

  if (!layout) return erro ? <Aviso tom="erro">{erro}</Aviso> : <Carregando />;

  return (
    <div data-escolha-layout={layout} className="flex flex-col gap-2">
      <div role="radiogroup" aria-label="Layout dos produtos" className="grid grid-cols-2 gap-3 sm:max-w-md">
        {LAYOUTS_COMPRA_RAPIDA.map((opcao) => {
          const escolhida = opcao === layout;
          return (
            <label
              key={opcao}
              data-opcao-layout={opcao}
              className={`relative flex cursor-pointer flex-col gap-2 rounded-jaa border-2 bg-superficie p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-marca ${
                escolhida ? "border-marca" : "border-borda hover:border-marca/50"
              }`}
            >
              <input type="radio" name={nomeDoGrupo} value={opcao} checked={escolhida} disabled={salvando} onChange={() => void escolher(opcao)} className="sr-only" />
              <Desenho layout={opcao} />
              <span className="flex flex-col leading-tight">
                <span className="text-sm font-semibold text-conteudo">{OPCOES[opcao].nome}</span>
                <span className="text-xs text-conteudo-suave">{OPCOES[opcao].detalhe}</span>
              </span>
              {escolhida && (
                <span aria-hidden className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full bg-marca-forte text-[11px] font-bold text-marca-conteudo">
                  ✓
                </span>
              )}
            </label>
          );
        })}
      </div>
      <a href={`/@${encodeURIComponent(nomeUsuario)}/balcao`} target="_blank" rel="noreferrer" className="self-start text-sm font-medium text-marca underline-offset-2 hover:underline">
        Ver como o cliente vê
      </a>
    </div>
  );
}

// Miniatura do resultado: blocos cinza, sem texto (o nome da opção está logo abaixo).
function Desenho({ layout }: { layout: LayoutCompraRapida }) {
  const foto = "rounded-[3px] bg-marca/25";
  const linha = "h-1.5 rounded-full bg-conteudo-suave/30";
  if (layout === "lista") {
    return (
      <span aria-hidden className="flex h-20 flex-col justify-center gap-1.5 rounded-jaa-compacto bg-superficie-suave p-2">
        {[0, 1, 2].map((indice) => (
          <span key={indice} className="flex items-center gap-1.5 rounded-[4px] bg-superficie p-1">
            <span className={`h-4 w-5 shrink-0 ${foto}`} />
            <span className="flex flex-1 flex-col gap-1">
              <span className={`${linha} w-3/4`} />
              <span className={`${linha} w-1/3`} />
            </span>
          </span>
        ))}
      </span>
    );
  }
  return (
    <span aria-hidden className="grid h-20 grid-cols-2 gap-1.5 rounded-jaa-compacto bg-superficie-suave p-2">
      {[0, 1].map((indice) => (
        <span key={indice} className="flex flex-col gap-1 rounded-[4px] bg-superficie p-1">
          <span className={`flex-1 ${foto}`} />
          <span className={`${linha} w-3/4`} />
          <span className={`${linha} w-1/2`} />
        </span>
      ))}
    </span>
  );
}
