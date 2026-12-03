"use client";

import { useEffect, useState } from "react";
import { QrCode } from "@/components/qr-code";
import { avisar } from "@/components/ui/avisos";
import { IconeCopiar } from "@/components/ui/icones";
import { Botao, Cartao } from "@/components/ui/primitivos";
import { linkDoBalcao } from "@/features/link/lib/link-do-jaa";
import { svgDoQr } from "@/lib/qr-code";

/*
 * QR CODE DO BALCÃO (permanente): aponta para o endereço PRÓPRIO da compra rápida (`/@usuario/balcao`);
 * o link de sempre da empresa (`/@usuario`) continua com a conversa e o cardápio. Não é o QR Code Pix —
 * esse é gerado para cada pedido, com o valor dele. Mostra também o endereço do AUTOATENDIMENTO (tablet).
 * Nada é gravado: o QR é desenhado aqui a partir do link, e o arquivo baixado é feito no navegador.
 */
export function QrCodeDoEstabelecimento({ nome, nomeUsuario }: { nome: string; nomeUsuario: string }) {
  // A origem é a do próprio site (local, produção): o link impresso abre onde a empresa administra.
  const [links, setLinks] = useState<{ balcao: string; autoatendimento: string } | null>(null);
  useEffect(() => {
    void Promise.resolve().then(() =>
      setLinks({ balcao: linkDoBalcao(window.location.origin, nomeUsuario), autoatendimento: linkDoBalcao(window.location.origin, nomeUsuario, { autoatendimento: true }) }),
    );
  }, [nomeUsuario]);
  if (!links) return null;
  const link = links.balcao;

  const nomeDoArquivo = `qr-code-${nomeUsuario}`;

  function baixar(conteudo: Blob, extensao: string) {
    const url = URL.createObjectURL(conteudo);
    const ancora = document.createElement("a");
    ancora.href = url;
    ancora.download = `${nomeDoArquivo}.${extensao}`;
    ancora.click();
    URL.revokeObjectURL(url);
  }

  // PNG grande (1.200 px) para imprimir nítido; o SVG serve para gráfica e qualquer tamanho.
  function baixarPng(svg: string) {
    const imagem = new Image();
    imagem.onload = () => {
      const lado = 1200;
      const tela = document.createElement("canvas");
      tela.width = lado;
      tela.height = lado;
      const contexto = tela.getContext("2d");
      if (!contexto) return;
      contexto.imageSmoothingEnabled = false;
      contexto.drawImage(imagem, 0, 0, lado, lado);
      tela.toBlob((png) => {
        if (png) baixar(png, "png");
      }, "image/png");
    };
    imagem.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  async function copiarLink(endereco: string) {
    try {
      await navigator.clipboard.writeText(endereco);
      avisar.sucesso("Link copiado");
    } catch {
      avisar.erro("Não foi possível copiar. Selecione o link e copie.");
    }
  }

  return (
    <Cartao className="flex flex-col items-center gap-4 p-4 sm:flex-row sm:items-start">
      <QrCode conteudo={link} rotulo={`QR Code do link de ${nome}`} className="w-48 shrink-0 border border-borda" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="text-sm leading-relaxed text-conteudo-suave">
          Imprima e deixe no balcão: o cliente aponta a câmera, escolhe, paga com Pix e informa o número do pedido. É um endereço só da compra rápida: o link de sempre da empresa não muda.
        </p>
        <p data-link-do-balcao className="break-all rounded-jaa-compacto bg-superficie-suave px-2 py-1.5 font-mono text-xs text-conteudo">
          {link}
        </p>
        <div className="flex flex-wrap gap-2">
          <Botao aparencia="secundario" data-copiar-link-balcao onClick={() => void copiarLink(link)}>
            <IconeCopiar className="h-4 w-4" />
            Copiar link
          </Botao>
          <Botao aparencia="secundario" data-baixar-qr-png onClick={() => baixarPng(svgDoQr(link))}>
            Baixar PNG
          </Botao>
          <Botao aparencia="secundario" data-baixar-qr-svg onClick={() => baixar(new Blob([svgDoQr(link)], { type: "image/svg+xml" }), "svg")}>
            Baixar SVG
          </Botao>
        </div>
        <div className="flex flex-col gap-1.5 border-t border-borda pt-3">
          <p className="text-sm font-medium text-conteudo">Tablet de autoatendimento</p>
          <p className="text-xs leading-relaxed text-conteudo-suave">Abra este endereço no tablet da loja: tela cheia, resumo do pedido sempre à vista e um atendimento novo para cada cliente.</p>
          <p data-link-autoatendimento className="break-all rounded-jaa-compacto bg-superficie-suave px-2 py-1.5 font-mono text-xs text-conteudo">
            {links.autoatendimento}
          </p>
          <div>
            <Botao aparencia="secundario" data-copiar-link-autoatendimento onClick={() => void copiarLink(links.autoatendimento)}>
              <IconeCopiar className="h-4 w-4" />
              Copiar endereço do tablet
            </Botao>
          </div>
        </div>
      </div>
    </Cartao>
  );
}
