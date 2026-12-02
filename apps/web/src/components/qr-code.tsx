"use client";

import { useMemo } from "react";
import { caminhoSvgDoQr, ladoDoQr, matrizDoQr } from "@/lib/qr-code";

/**
 * QR Code em SVG, sempre preto no branco (leitores de QR não confiam em cores invertidas, então o
 * quadro fica branco também no tema escuro). `rotulo` descreve para leitor de tela o que o código abre.
 */
export function QrCode({ conteudo, rotulo, className = "" }: { conteudo: string; rotulo: string; className?: string }) {
  const { caminho, lado } = useMemo(() => {
    const matriz = matrizDoQr(conteudo);
    return { caminho: caminhoSvgDoQr(matriz), lado: ladoDoQr(matriz) };
  }, [conteudo]);
  return (
    <svg role="img" aria-label={rotulo} viewBox={`0 0 ${lado} ${lado}`} shapeRendering="crispEdges" className={`block rounded-jaa-compacto bg-white ${className}`}>
      <rect width={lado} height={lado} fill="#fff" />
      <path d={caminho} fill="#000" />
    </svg>
  );
}
